// R1-12, owner decision 2: the Aadhaar key comes only from the environment, through the settings
// loader. No source reads a key from a file, a table or Redis.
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

describe('the source of the Aadhaar key', () => {
  it('TC-R1-12-01 a key comes only from the settings loader', () => {
    const files = [...sourcesOf('packages/profile/src'), ...sourcesOf('apps/api/src')];
    expect(files).toContain('packages/profile/src/aadhaar/key-ring.ts');
    expect(files).toContain('apps/api/src/config.ts');
    // Only the loader of the key ring and the settings of the API have the setting name.
    expect(files.filter((file) => text(file).includes('AADHAAR_ENC_KEYS'))).toEqual([
      'packages/profile/src/aadhaar/key-ring.ts',
      'apps/api/src/config.ts',
    ]);
    // The Aadhaar code reads no file, no table and no Redis.
    const aadhaar = files.filter((file) => file.startsWith('packages/profile/src/aadhaar/'));
    expect(aadhaar.length).toBeGreaterThan(0);
    for (const file of aadhaar) {
      const bad = importsOf(text(file)).filter((specifier) =>
        ['node:fs', 'fs', 'node:fs/promises', 'fs/promises', 'kysely', 'pg', 'ioredis'].includes(
          specifier,
        ),
      );
      expect(bad, file).toEqual([]);
    }
    // No source reads the setting directly from process.env.
    expect(
      files.filter((file) => /process\.env\s*(\.|\[\s*['"`])AADHAAR/.test(text(file))),
    ).toEqual([]);
  });
});
