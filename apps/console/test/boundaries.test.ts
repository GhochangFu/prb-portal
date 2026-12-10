// The console has no database and no Redis (planner decision P16 of R1-12, R1-24 Architecture):
// it reads the admin group only. This test guards the later tasks of R1-24.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const appRoot = fileURLToPath(new URL('../', import.meta.url));
const SOURCE_FOLDERS = ['app', 'components', 'lib'];
const SOURCE_FILES = ['proxy.ts', 'next.config.ts'];
const EXTENSIONS = ['.ts', '.tsx'];

// The files of the folder and its subfolders with a source extension.
function filesOf(folder: string): string[] {
  if (!existsSync(folder)) return [];
  return readdirSync(folder, { withFileTypes: true }).flatMap((entry) => {
    const path = join(folder, entry.name);
    if (entry.isDirectory()) return filesOf(path);
    return EXTENSIONS.some((extension) => entry.name.endsWith(extension)) ? [path] : [];
  });
}

// The source files of the console server and of the browser code (not the tests).
function sourceFiles(): { name: string; text: string }[] {
  const paths = [
    ...SOURCE_FOLDERS.flatMap((folder) => filesOf(join(appRoot, folder))),
    ...SOURCE_FILES.map((file) => join(appRoot, file)).filter((path) => existsSync(path)),
  ];
  return paths.map((path) => ({
    name: relative(appRoot, path).split('\\').join('/'),
    text: readFileSync(path, 'utf8'),
  }));
}

const FORBIDDEN = [
  'DATABASE_URL',
  'REDIS_URL',
  "from 'pg'",
  "from 'kysely'",
  "from 'ioredis'",
  "from '@prb/db'",
  // The root entry of @prb/staff has the store and the password hasher (D12).
  "from '@prb/staff'",
];
// The settings STAFF_* of the admin group (R1-07). The console has the names STAFF_COOKIE and
// STAFF_HEADER of its own: they are not settings.
const STAFF_SETTING = /\bSTAFF_(SESSION|TOTP|PENDING|LOGIN|FIRST)_[A-Z_]+/;
// The only files that read process.env.
const ENV_FILES = ['lib/console-env.ts', 'app/display/route.ts'];

describe('boundaries of the console', () => {
  it('TC-R1-24-02 (package) the console has no database and no Redis', () => {
    const pkg = JSON.parse(readFileSync(join(appRoot, 'package.json'), 'utf8')) as {
      dependencies: Record<string, string>;
    };
    const dependencies = Object.keys(pkg.dependencies);
    for (const name of ['pg', 'kysely', 'ioredis', '@prb/db']) {
      expect(dependencies, name).not.toContain(name);
    }

    const files = sourceFiles();
    expect(files.map((file) => file.name)).toContain('proxy.ts');
    for (const file of files) {
      for (const text of FORBIDDEN) {
        expect(file.text.includes(text), `${file.name} contains ${text}`).toBe(false);
      }
      expect(STAFF_SETTING.test(file.text), `${file.name} names a STAFF_ setting`).toBe(false);
      expect(file.text.includes('NEXT_PUBLIC_'), `${file.name} contains NEXT_PUBLIC_`).toBe(false);
      if (!ENV_FILES.includes(file.name)) {
        expect(file.text.includes('process.env'), `${file.name} reads process.env`).toBe(false);
      }
    }
  });
});
