// The build order of the repo tests (TC-R1-06-127). A repo test can load a source file of an app
// with import() (for example the settings loaders of apps/api and apps/otp). That source file
// imports workspace packages from their dist folder. turbo builds a package before the tests of
// @prb/repo-tests only when @prb/repo-tests lists it (^build), so each such package must be a
// dependency of @prb/repo-tests. Else a run with a limit of parallel tasks can start the tests
// before the build (CI on c42b47d: "Failed to resolve entry for package @prb/bot-check").
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { repoRoot } from './paths.js';

const SRC = join(repoRoot, 'packages/repo-tests/src');

// import() of a template text that starts with repoRoot, also with a comment before the text.
const SOURCE_IMPORT = /import\(\s*(?:\/\*[\s\S]*?\*\/\s*)?`\$\{repoRoot\}([^`$]+)`\s*\)/g;
// A static import or export with "from", a side-effect import, and import() of a fixed text.
const FROM = /^\s*(import|export)\s+(type\s+)?[\s\S]*?\sfrom\s+['"]([^'"]+)['"]/gm;
const SIDE_EFFECT = /^\s*import\s+['"]([^'"]+)['"]/gm;
const DYNAMIC = /import\(\s*['"]([^'"]+)['"]\s*\)/g;

// The source files that the test files of src load with import(), relative to the repository.
function loadedSources(): string[] {
  const out = new Set<string>();
  for (const entry of readdirSync(SRC)) {
    if (!entry.endsWith('.test.ts')) continue;
    const text = readFileSync(join(SRC, entry), 'utf8');
    for (const match of text.matchAll(SOURCE_IMPORT)) {
      if (match[1] !== undefined) out.add(match[1]);
    }
  }
  return [...out].sort();
}

// The specifiers that a source file imports at run time. An "import type" or "export type"
// statement is gone after the compile: it needs no build.
function runtimeSpecifiers(text: string): string[] {
  const out: string[] = [];
  for (const match of text.matchAll(FROM)) {
    if (match[2] === undefined && match[3] !== undefined) out.push(match[3]);
  }
  for (const match of text.matchAll(SIDE_EFFECT)) if (match[1] !== undefined) out.push(match[1]);
  for (const match of text.matchAll(DYNAMIC)) if (match[1] !== undefined) out.push(match[1]);
  return out;
}

// The file of a relative specifier: x.js is the source file x.ts.
function relativeFile(from: string, specifier: string): string | undefined {
  const base = resolve(dirname(from), specifier);
  for (const candidate of [
    base.replace(/\.js$/, '.ts'),
    base,
    `${base}.ts`,
    join(base, 'index.ts'),
  ]) {
    if (existsSync(candidate) && candidate.endsWith('.ts')) return candidate;
  }
  return undefined;
}

// The @prb/* packages that the files import at run time, also through their relative imports
// (transitively, inside the same src folder).
function workspacePackages(files: readonly string[]): string[] {
  const packages = new Set<string>();
  const seen = new Set<string>();
  const todo = [...files];
  while (todo.length > 0) {
    const file = todo.pop();
    if (file === undefined || seen.has(file)) continue;
    seen.add(file);
    for (const specifier of runtimeSpecifiers(readFileSync(file, 'utf8'))) {
      if (specifier.startsWith('@prb/')) {
        packages.add(specifier.split('/').slice(0, 2).join('/'));
      } else if (specifier.startsWith('.')) {
        const next = relativeFile(file, specifier);
        if (next !== undefined) todo.push(next);
      }
    }
  }
  return [...packages].sort();
}

describe('the build order of the repo tests', () => {
  it('TC-R1-06-127 each package that a loaded app source imports is a dependency of @prb/repo-tests', () => {
    const sources = loadedSources();
    expect(sources).toEqual(
      expect.arrayContaining(['apps/api/src/config.ts', 'apps/otp/src/config.ts']),
    );
    const needed = workspacePackages(sources.map((source) => join(repoRoot, source)));
    expect(needed).toContain('@prb/bot-check');
    const pkg = JSON.parse(
      readFileSync(join(repoRoot, 'packages/repo-tests/package.json'), 'utf8'),
    ) as {
      dependencies?: Record<string, string>;
      devDependencies?: Record<string, string>;
    };
    const listed = { ...pkg.dependencies, ...pkg.devDependencies };
    const missing = needed.filter((name) => listed[name] !== 'workspace:*');
    expect(missing, 'missing in packages/repo-tests/package.json').toEqual([]);
  });
});
