// The modules that the command `record` and the recorder share (R1-108). No database.
import { readFileSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const SRC = fileURLToPath(new URL('../src/', import.meta.url));

/** The own modules of a file: static imports and exports (also of a type) and dynamic imports. */
const OWN_MODULE = /\b(?:from|import)\s*\(?\s*['"`](\.[^'"`]+)\.js['"`]/g;

/** The modules of the command; they can make a drive database. */
const COMMAND_FILES = ['record.ts', 'record-command.ts', 'run-cli.ts', 'cli.ts'];

/** The file and each own module that it reaches, with full paths. */
function reached(file: string, seen = new Set<string>()): Set<string> {
  if (!seen.has(file)) {
    seen.add(file);
    for (const match of readFileSync(file, 'utf8').matchAll(OWN_MODULE)) {
      reached(`${join(dirname(file), match[1] ?? '')}.ts`, seen);
    }
  }
  return seen;
}

describe('the modules of the record', () => {
  it('TC-R1-108-75 (modules) the 3 modules export the shared names', async () => {
    const version: Record<string, unknown> = await import('../src/record-version.js');
    const options: Record<string, unknown> = await import('../src/record-options.js');
    const prepare: Record<string, unknown> = await import('../src/prepare-record.js');
    expect(Object.keys(version).sort()).toEqual([
      'LOCK_KEY',
      'driveState',
      'insertVersion',
      'recordVersion',
    ]);
    expect(version.LOCK_KEY).toBe(7265);
    expect(Object.keys(options)).toEqual(['recordOptions']);
    expect(Object.keys(prepare)).toEqual(['prepareRecord']);
  });

  it('TC-R1-108-75 (modules) record.ts and record-command.ts give the same functions', async () => {
    const [record, command, options, prepare] = await Promise.all([
      import('../src/record.js'),
      import('../src/record-command.js'),
      import('../src/record-options.js'),
      import('../src/prepare-record.js'),
    ]);
    expect(Object.keys(record).sort()).toEqual([
      'prepareRecord',
      'recordDriveConfig',
      'recordPrepared',
    ]);
    expect(record.prepareRecord).toBe(prepare.prepareRecord);
    expect(command.recordOptions).toBe(options.recordOptions);
  });

  it.each(['record-version.ts', 'record-options.ts', 'prepare-record.ts'])(
    'TC-R1-108-75 (modules) %s never reaches the command or the code that makes a database',
    (name) => {
      const files = [...reached(join(SRC, name))];
      expect(
        files.map((file) => basename(file)).filter((file) => COMMAND_FILES.includes(file)),
      ).toEqual([]);
      for (const file of files) {
        expect(readFileSync(file, 'utf8'), file).not.toContain('createDriveDatabase');
      }
    },
  );

  it('TC-R1-108-75 (modules, self-check) the walk finds the modules of the command', () => {
    const names = [...reached(join(SRC, 'cli.ts'))].map((file) => basename(file));
    expect(names).toEqual(expect.arrayContaining(COMMAND_FILES));
  });
});
