// R1-23: the sources of "My applications". The next action is a pure function (no import, no
// database, no clock); the reader of @prb/summary is 1 fixed statement with parameters and no lock;
// the route of apps/api has no SQL of its own, reads no drive database and logs no account ID
// (design 6.4, 16; owner log rule).
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { repoRoot } from './paths.js';

// Each source file under a folder of the repository, relative to the repository root.
function sourcesOf(dir: string): string[] {
  return readdirSync(join(repoRoot, dir), { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile() && entry.name.endsWith('.ts'))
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

const DRIVE_CODES = ['kp_si_2023', 'kp_cons_2024', 'wbp_si_2024', 'wbp_cons_2024'];

describe('the sources of My applications', () => {
  it('TC-R1-23-10 the next-action module has no database and no clock; the reader builds no SQL text; the route reads no drive database', () => {
    const nextAction = 'packages/summary/src/next-action.ts';
    expect(importsOf(text(nextAction))).toStrictEqual(['@prb/application/form']);
    for (const word of ['new Date(', 'Date.now(', 'process.', 'sql']) {
      expect(text(nextAction), word).not.toContain(word);
    }

    const response = 'packages/summary/src/applications-response.ts';
    expect(importsOf(text(response)).sort()).toStrictEqual(['./next-action.js', 'zod']);

    const reader = 'packages/summary/src/applications-read.ts';
    const readerText = text(reader);
    expect(importsOf(readerText)).toStrictEqual(['kysely']);
    for (const word of ['sql.raw', 'sql.lit', 'sql.ref', 'sql.id', 'for update', 'for share']) {
      expect(readerText, word).not.toContain(word);
    }
    expect(readerText).toContain('s.candidate_id = ${candidateId}');
    expect(readerText).toContain('not s.deleted');
    expect(readerText).toContain('collate "C"');
    expect(readerText.match(/sql</g)).toHaveLength(1);

    const route = sourcesOf('apps/api/src/applications');
    expect(route).toContain('apps/api/src/applications/applications.service.ts');
    for (const file of route) {
      const source = text(file);
      for (const specifier of importsOf(source)) {
        expect(['kysely', 'pg', '@prb/db/connections'], `${file}: ${specifier}`).not.toContain(
          specifier,
        );
        expect(specifier, file).not.toContain('drive-connections');
      }
      for (const word of [
        'sql`',
        'sql.raw',
        'DRIVE_CONNECTIONS',
        'candidate_summary',
        'drive_database',
        'new Date(',
        'Date.now(',
        'accountId',
        ...DRIVE_CODES,
      ]) {
        expect(source, `${file}: ${word}`).not.toContain(word);
      }
    }

    // The route is in the candidate group only.
    const groups = text('apps/api/src/groups.ts');
    const candidateStart = groups.indexOf('candidate: [');
    const adminStart = groups.indexOf('admin: [');
    expect(candidateStart).toBeGreaterThan(-1);
    expect(adminStart).toBeGreaterThan(candidateStart);
    expect(groups.slice(candidateStart, adminStart)).toContain('ApplicationsModule');
    expect(groups.slice(adminStart)).not.toContain('ApplicationsModule');
  });
});
