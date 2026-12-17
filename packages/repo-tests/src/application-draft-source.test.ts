// R1-14: the sources of the application draft (the routes of apps/api, the page of the portal and
// the package @prb/application) have no drive code, no field ID of a drive file, no SQL text, no
// clock of their own and no table of another module. Rules are data (design §8.2); the browser
// entry of @prb/application has no Node module and no database (lead decision L3).
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join, posix } from 'node:path';
import { describe, expect, it } from 'vitest';
import { codeLinesOf } from './code-lines.js';
import { repoRoot } from './paths.js';

const DRIVE_CODES = ['kp_si_2023', 'kp_cons_2024', 'wbp_si_2024', 'wbp_cons_2024'] as const;
// R1-61 P21: the drives of 2024 also have a `v2` file with the legacy fields.
const V2_CODES = ['kp_cons_2024', 'wbp_si_2024', 'wbp_cons_2024'] as const;

const FOLDERS = [
  'apps/api/src/application',
  'apps/portal/components/apply',
  'apps/portal/app/drives/[code]',
  'apps/portal/app/bn/drives/[code]',
  'packages/application/src',
] as const;

// Each .ts and .tsx file under a folder of the repository, relative to the repository root.
function sourcesOf(dir: string): string[] {
  return readdirSync(join(repoRoot, dir), { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile() && /\.tsx?$/.test(entry.name))
    .map((entry) => join(entry.parentPath, entry.name).slice(repoRoot.length).split('\\').join('/'))
    .sort();
}

function text(file: string): string {
  return readFileSync(join(repoRoot, file), 'utf8');
}

// A static import or export with "from", a side-effect import, and import() of a fixed text.
const IMPORTS = [
  /^\s*(?:import|export)\s[\s\S]*?\sfrom\s+['"]([^'"]+)['"]/gm,
  /^\s*import\s+['"]([^'"]+)['"]/gm,
  /import\(\s*['"]([^'"]+)['"]\s*\)/g,
];

function importsOf(source: string): string[] {
  return IMPORTS.flatMap((pattern) => [...source.matchAll(pattern)].map((match) => match[1] ?? ''));
}

const FORBIDDEN = [
  ...DRIVE_CODES,
  'ExamID',
  'examId',
  'sql.raw',
  'EXEC',
  'service_months',
  'service_days',
  'candidate_account',
  'candidate_profile',
  'drive_database',
  'drive_config_version',
  'new Date()',
  'Date.now(',
];

// The field IDs of the 4 `v1` drive files and the 3 `v2` files (R1-61 P21). A field ID that is
// also a common word is checked as quoted text only.
const WORDS = new Set(['gender', 'category']);

function fieldIds(): string[] {
  const ids = new Set<string>();
  const files = [
    ...DRIVE_CODES.map((code) => `drives/${code}/v1.json`),
    ...V2_CODES.map((code) => `drives/${code}/v2.json`),
  ];
  for (const path of files) {
    const file = JSON.parse(text(path)) as {
      rules: { form: { fields: { id: string }[] } };
    };
    for (const field of file.rules.form.fields) ids.add(field.id);
  }
  return [...ids].sort();
}

function namesField(code: string, id: string): boolean {
  if (WORDS.has(id)) return code.includes(`'${id}'`) || code.includes(`"${id}"`);
  // The ID as a whole word (a field ID is 1 word of letters, digits and '_').
  const words: string[] = code.match(/\w+/g) ?? [];
  return words.includes(id);
}

// A Kysely builder call with the table application_draft.
const DRAFT_TABLE =
  /\b(?:selectFrom|insertInto|updateTable|deleteFrom|replaceInto|mergeInto)\(\s*['"](?:public\.)?application_draft['"]/;

// The relative imports of a file, as files of the repository (the .js of an import is a .ts file).
function localImports(file: string): string[] {
  return importsOf(text(file))
    .filter((specifier) => specifier.startsWith('.'))
    .map((specifier) => posix.join(dirname(file), specifier).replace(/\.js$/, '.ts'));
}

describe('the sources of the application draft', () => {
  const files = FOLDERS.flatMap(sourcesOf);
  const ids = fieldIds();

  it('TC-R1-14-54 the sources have no drive code, no field ID, no SQL text and no clock', () => {
    for (const folder of FOLDERS) {
      expect(
        files.some((file) => file.startsWith(`${folder}/`)),
        folder,
      ).toBe(true);
    }
    expect(files).toContain('apps/api/src/application/draft.store.ts');
    expect(ids).toContain('service_group');
    expect(ids).toContain('post_option');
    for (const file of files) {
      const source = text(file);
      for (const word of FORBIDDEN) expect(source, `${file}: ${word}`).not.toContain(word);
      const code = codeLinesOf(source)
        .map((line) => line.text)
        .join('\n');
      for (const id of ids) expect(namesField(code, id), `${file}: ${id}`).toBe(false);
      if (file !== 'apps/api/src/application/draft.store.ts') {
        expect(source, `${file}: application_draft`).not.toMatch(DRAFT_TABLE);
      }
    }
    expect(text('apps/api/src/application/draft.store.ts')).toMatch(DRAFT_TABLE);
  });

  it('R1-61 P21 the field IDs of the v2 files are in the list of TC-R1-14-54', () => {
    expect(ids).toContain('msp_area');
    expect(ids).toContain('criminal_case');
    expect(ids).toContain('nco_registration_no');
    expect(ids).toContain('govt_organisation');
  });

  it('TC-R1-14-54 @prb/application has no Node module and no database; its form entry imports only @prb/rules, @prb/drives and zod', () => {
    const app = files.filter((file) => file.startsWith('packages/application/src/'));
    for (const file of app) {
      for (const specifier of importsOf(text(file))) {
        expect(specifier.startsWith('node:'), `${file}: ${specifier}`).toBe(false);
        expect(['@prb/db', 'kysely', 'pg'], `${file}: ${specifier}`).not.toContain(
          specifier
            .split('/')
            .slice(0, specifier.startsWith('@') ? 2 : 1)
            .join('/'),
        );
      }
    }
    // The files that form.ts reaches through its relative imports.
    const reached = new Set<string>();
    const queue = ['packages/application/src/form.ts'];
    while (queue.length > 0) {
      const file = queue.pop() ?? '';
      if (reached.has(file)) continue;
      reached.add(file);
      queue.push(...localImports(file));
    }
    expect(reached.size).toBeGreaterThan(3);
    for (const file of reached) {
      const external = importsOf(text(file)).filter((specifier) => !specifier.startsWith('.'));
      for (const specifier of external) {
        expect(['@prb/rules', '@prb/drives', 'zod'], `${file}: ${specifier}`).toContain(specifier);
      }
    }
  });

  it('TC-R1-14-54 (gate) the draft module builds no SQL text and reads the account and the profile through their modules', () => {
    const api = files.filter((file) => file.startsWith('apps/api/src/application/'));
    expect(api.length).toBeGreaterThan(3);
    // A template string that starts with an SQL word and has no sql tag; an SQL text joined with +.
    const untagged = /(?<!\bsql(?:<[^>]*>)?)`\s*(?:select|insert|update|delete|with)\b/i;
    // Each pattern is for 1 code line; a + in quotes (the operator of eb('version', '+', 1)) is not
    // a join.
    const joined = [
      /['"`]\s*(?:select|insert|update|delete)\b[^'"`]*['"`]\s*\+/i,
      /(?:^|[^'"`])\+\s*['"`][^'"`]*\b(?:from|where|values|set|into)\b/i,
    ];
    for (const file of api) {
      const lines = codeLinesOf(text(file));
      const code = lines.map((line) => line.text).join('\n');
      expect(code, `${file}: untagged SQL template`).not.toMatch(untagged);
      for (const { line, text: lineText } of lines) {
        for (const pattern of joined) {
          expect(lineText, `${file}:${String(line)}: SQL joined with +`).not.toMatch(pattern);
        }
      }
    }

    // The account: sessionAccountOf of the account module, which reads it with findAccountById.
    const service = text('apps/api/src/application/application-draft.service.ts');
    expect(importsOf(service)).toContain('../account/request.js');
    expect(service).toMatch(/\bsessionAccountOf\(/);
    expect(text('apps/api/src/account/request.ts')).toMatch(/\bfindAccountById\(/);
    // The profile: profileInputOf of drives/profile-input.ts, which uses the exports of
    // @prb/profile (readProfileRow, buildProfileView).
    expect(importsOf(service)).toContain('../drives/profile-input.js');
    const input = text('apps/api/src/drives/profile-input.ts');
    expect(input).toMatch(/import\s*\{[^}]*\breadProfileRow\b[^}]*\}\s*from\s*'@prb\/profile'/);
    expect(input).toMatch(/import\s*\{[^}]*\bbuildProfileView\b[^}]*\}\s*from\s*'@prb\/profile'/);
    // No other file of the module reads an account or a profile itself.
    for (const file of api) {
      for (const specifier of importsOf(text(file))) {
        expect(specifier, `${file}: ${specifier}`).not.toBe('@prb/profile');
      }
      const source = text(file);
      expect(source, `${file}: findAccountById`).not.toMatch(/\bfindAccountById\(/);
      expect(source, `${file}: readProfileRow`).not.toMatch(/\breadProfileRow\(/);
    }
  });
});
