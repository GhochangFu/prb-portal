// The console has no database and no Redis (planner decision P16 of R1-12, R1-24 Architecture):
// it reads the admin group only. This test guards the later tasks of R1-24.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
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
const ENV_FILES = ['lib/console-env.ts', 'app/display/route.ts', 'app/menu-size/route.ts'];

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

// The relative imports of a source text that bring a value: `import type` and `export type` are
// removed by the build, so they are not in the list.
const IMPORT =
  /(?:^|[\s;])(?:import|export)\s+(type\s+)?(?:[^'";]*?\s+from\s+)?'(\.{1,2}\/[^']+)'/g;

function resolveImport(from: string, specifier: string): string | undefined {
  const base = resolve(dirname(from), specifier.replace(/\.js$/, ''));
  return ['.ts', '.tsx', '/index.ts', '/index.tsx']
    .map((extension) => base + extension)
    .find((path) => existsSync(path));
}

// Each source file that the files of `roots` load in the browser bundle, with the roots.
function browserFiles(roots: readonly string[]): Set<string> {
  const seen = new Set<string>();
  const queue = [...roots];
  for (let path = queue.pop(); path !== undefined; path = queue.pop()) {
    if (seen.has(path)) continue;
    seen.add(path);
    for (const match of readFileSync(path, 'utf8').matchAll(IMPORT)) {
      if (match[1] !== undefined) continue;
      const target = resolveImport(path, match[2] ?? '');
      if (target !== undefined) queue.push(target);
    }
  }
  return seen;
}

describe('the server modules of the console', () => {
  it('TC-R1-29-74 (boundary) no browser code loads a .server module, also not through a lib file', () => {
    const roots = sourceFiles()
      .filter((file) => file.name.startsWith('components/') || /^'use client';/.test(file.text))
      .map((file) => join(appRoot, file.name));
    expect(roots).toContain(join(appRoot, 'components/drives/ActionForm.tsx'));
    const loaded = Array.from(browserFiles(roots), (path) => relative(appRoot, path));
    expect(loaded).toContain('lib/drive-view.ts');
    expect(loaded.filter((name) => /\.server\.tsx?$/.test(name))).toEqual([]);
  });
});

describe('the boundary of the duplicate pages', () => {
  it('TC-R1-26-05 the duplicate pages call only the admin group, through the server module', () => {
    const pkg = JSON.parse(readFileSync(join(appRoot, 'package.json'), 'utf8')) as {
      dependencies: Record<string, string>;
      devDependencies: Record<string, string>;
    };
    expect(Object.keys(pkg.dependencies)).not.toContain('@prb/duplicates');
    expect(Object.keys(pkg.devDependencies)).not.toContain('@prb/duplicates');
    for (const name of ['pg', 'kysely', 'ioredis', '@prb/db']) {
      expect(Object.keys(pkg.dependencies), name).not.toContain(name);
    }

    const files = sourceFiles();
    for (const file of files) {
      // The root entry of @prb/duplicates has the SQL store.
      expect(file.text.includes("from '@prb/duplicates'"), file.name).toBe(false);
    }
    expect(
      files.filter((file) => file.text.includes('/admin/v1/duplicates')).map((file) => file.name),
    ).toEqual(['lib/admin-api.server.ts']);

    // The client form of the pair page loads the functions of the pages, and no .server module.
    const roots = files
      .filter((file) => file.name.startsWith('components/') || /^'use client';/.test(file.text))
      .map((file) => file.name);
    expect(roots).toContain('components/duplicates/PairActionForm.tsx');
    const form = join(appRoot, 'components/duplicates/PairActionForm.tsx');
    const loaded = Array.from(browserFiles(roots.map((name) => join(appRoot, name))), (path) =>
      relative(appRoot, path),
    );
    expect(Array.from(browserFiles([form]), (path) => relative(appRoot, path))).toContain(
      'lib/duplicate-view.ts',
    );
    expect(loaded).toContain('lib/duplicate-view.ts');
    expect(loaded.filter((name) => /\.server\.tsx?$/.test(name))).toEqual([]);
  });
});
