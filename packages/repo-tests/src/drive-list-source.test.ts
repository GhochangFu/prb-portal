// R1-13: the sources of the drive list (the route of apps/api and the package @prb/eligibility)
// have no drive code, no SQL text and no age arithmetic of their own. Rules are data (design
// §8.2); the age comes only from @prb/rules (owner decision O4); only @prb/drive-config reads the
// drive tables (design §5.1).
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

const FORBIDDEN = [
  'kp_si_2023',
  'kp_cons_2024',
  'wbp_si_2024',
  'wbp_cons_2024',
  'ExamID',
  'examId',
  'sql.raw',
  'EXEC',
  'service_months',
  'service_days',
  'drive_database',
  'drive_config_version',
  'candidate_profile',
  'new Date(',
  'Date.now(',
  'getFullYear',
  'getMonth',
];

describe('the sources of the drive list', () => {
  it('TC-R1-13-31 the sources of the drive list have no drive code, no SQL text and no age arithmetic', () => {
    const api = sourcesOf('apps/api/src/drives');
    const eligibility = sourcesOf('packages/eligibility/src');
    expect(api).toContain('apps/api/src/drives/drive-list.service.ts');
    expect(eligibility.length).toBeGreaterThan(0);
    for (const file of [...api, ...eligibility]) {
      const source = text(file);
      for (const word of FORBIDDEN) expect(source, `${file}: ${word}`).not.toContain(word);
    }
    // The route has no SQL of its own.
    for (const file of api) {
      expect(importsOf(text(file)), file).not.toContain('kysely');
      expect(text(file), file).not.toContain('sql`');
    }
    // @prb/eligibility depends only on @prb/drives, @prb/profile (its rules entry), @prb/rules and
    // zod (the check of the answer at the portal, item gate), and imports no Node module.
    const manifest = JSON.parse(text('packages/eligibility/package.json')) as {
      dependencies?: Record<string, string>;
    };
    expect(Object.keys(manifest.dependencies ?? {}).sort()).toEqual([
      '@prb/drives',
      '@prb/profile',
      '@prb/rules',
      'zod',
    ]);
    for (const file of eligibility) {
      const imports = importsOf(text(file));
      expect(
        imports.filter(
          (specifier) => specifier === '@prb/profile' || specifier.startsWith('node:'),
        ),
        file,
      ).toEqual([]);
    }
  });
});
