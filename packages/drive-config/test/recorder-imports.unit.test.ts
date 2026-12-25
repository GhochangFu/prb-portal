// The modules that the recorder loads (R1-108): never the code of the command, and no database code
// in the worker thread that reads the texts.
import { readFileSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const SRC = fileURLToPath(new URL('../src/', import.meta.url));

/** The module name of each import and export that stays in `dist`: `import type` is not there. */
const MODULE =
  /\b(?:import|export)\s+(?!type\b)[^'"`;]*?\bfrom\s*['"]([^'"]+)['"]|\bimport\s*\(?\s*['"`]([^'"`]+)['"`]/g;

interface Reached {
  /** The own files, with full paths. */
  files: Set<string>;
  /** The names of the packages. */
  packages: Set<string>;
}

function walk(file: string, reached: Reached): Reached {
  if (!reached.files.has(file)) {
    reached.files.add(file);
    for (const match of readFileSync(file, 'utf8').matchAll(MODULE)) {
      const name = match[1] ?? match[2] ?? '';
      if (name.startsWith('.')) {
        walk(join(dirname(file), name.replace(/\.js$/, '.ts')), reached);
      } else {
        reached.packages.add(name);
      }
    }
  }
  return reached;
}

const reachedFrom = (name: string): Reached =>
  walk(join(SRC, name), { files: new Set(), packages: new Set() });

describe('the modules of the recorder', () => {
  it('TC-R1-108-75 (imports) the recorder never loads the command', () => {
    const { files } = reachedFrom('recorder-entry.ts');
    const names = [...files].map((file) => basename(file));
    expect(names).toEqual(expect.arrayContaining(['run.ts', 'store.ts', 'record-version.ts']));
    for (const name of ['record.ts', 'cli.ts', 'run-cli.ts', 'record-command.ts', 'index.ts']) {
      expect(names).not.toContain(name);
    }
    for (const file of [...files, join(SRC, 'recorder/check-worker.ts')]) {
      expect(readFileSync(file, 'utf8'), file).not.toContain('createDriveDatabase');
    }
  });

  it('TC-R1-108-75 (imports, worker) the worker thread has no database code', () => {
    const { files, packages } = reachedFrom('recorder/check-worker.ts');
    const names = [...files].map((file) => basename(file));
    expect(names).toEqual(expect.arrayContaining(['check.ts', 'prepare-record.ts', 'results.ts']));
    expect(names).not.toContain('record-version.ts');
    // An exact list: a package of it can load no database code (TC-R1-10-07 for @prb/drives).
    expect([...packages].sort()).toEqual(['@prb/drives', 'node:worker_threads']);
  });

  it('TC-R1-108-75 (imports, self-check) the walk finds the command and the database code', () => {
    const { files, packages } = reachedFrom('cli.ts');
    expect([...files].map((file) => basename(file))).toContain('record.ts');
    expect([...packages]).toEqual(expect.arrayContaining(['@prb/db', 'kysely']));
  });
});
