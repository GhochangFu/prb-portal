// R1-17: the repository holds no PDF, no test of the item is skipped, and only the files of the
// plan have the SQL of the 3 tables of the item.
import { execFileSync } from 'node:child_process';
import { describe, expect, it } from 'vitest';
import { repoRoot } from './paths.js';
import { code, productSources, sourcesOf, text } from './sources.js';

// The files of the repository (the index of git), relative to the repository root.
function trackedFiles(): string[] {
  return execFileSync('git', ['ls-files'], { cwd: repoRoot, encoding: 'utf8' })
    .split('\n')
    .filter((file) => file !== '');
}

// The folders and names of the test files of the plan.
const ITEM_TESTS = [
  /^packages\/documents\/test\/.+\.ts$/,
  /^apps\/worker\/test\/documents[^/]*\.ts$/,
  /^apps\/api\/test\/pdf-[^/]*\.ts$/,
  /^apps\/portal\/e2e\/(?:.+\/)?pdf[^/]*\.ts$/,
  /^apps\/portal\/e2e\/pdf\/[^/]+\.ts$/,
];

// The test files of the item: the files of the plan and each other .ts file (not under docs/)
// that names a case of the item.
function itemTestFiles(): string[] {
  return trackedFiles().filter(
    (file) =>
      file.endsWith('.ts') &&
      !file.startsWith('docs/') &&
      (ITEM_TESTS.some((pattern) => pattern.test(file)) || text(file).includes('TC-R1-17-')),
  );
}

// The calls that skip or focus a test. The texts are made from parts, so that this file does not
// match itself.
const SKIP_CALLS = ['.skip', '.only', 'it.todo', 'test.fixme', 'test.skip'].map(
  (name) => `${name}(`,
);

// A line with a PDF file name in a test of the item names a download or a file of the test output.
const PDF_NAME_USES =
  /suggestedFilename|filename=|fileName|outputPath|tmpdir|events\('application\.pdf'\)/;

describe('the PDF files of R1-17', () => {
  it('TC-R1-17-59 the repository holds no PDF file', () => {
    const files = trackedFiles();
    expect(files.filter((file) => file.endsWith('.pdf') && !file.startsWith('docs/'))).toEqual([]);
    expect(text('.gitignore').split('\n')).toContain('*.pdf');
    expect(text('.gitignore').split('\n')).toContain('!docs/**/*.pdf');
    const snapshots = files.filter((file) =>
      file.startsWith('apps/portal/e2e/pdf/render.spec.ts-snapshots/'),
    );
    expect(snapshots.filter((file) => !file.endsWith('.png'))).toEqual([]);
    // The test files of the plan (the files that make or read a PDF).
    const tests = files.filter((file) => ITEM_TESTS.some((pattern) => pattern.test(file)));
    expect(tests).toContain('apps/portal/e2e/pdf/render.spec.ts');
    for (const file of tests) {
      const lines = code(file).split('\n');
      for (const line of lines.filter((entry) => /\.pdf['"`]/.test(entry))) {
        expect(line, file).toMatch(PDF_NAME_USES);
      }
      for (const line of lines.filter((entry) => /writeFile/.test(entry))) {
        expect(line, file).not.toMatch(/\.pdf\b/);
      }
    }
  });
});

describe('the tests of R1-17', () => {
  it('TC-R1-17-63 no test of the item is skipped', () => {
    const files = itemTestFiles();
    const named = new Set<string>();
    for (const file of files) {
      const source = text(file);
      for (const call of SKIP_CALLS) expect(source.includes(call), `${file} ${call}`).toBe(false);
      for (const match of source.matchAll(/['"`]TC-R1-17-(\d\d)\b/g)) named.add(match[1] ?? '');
    }
    const ids = [
      ...Array.from({ length: 65 }, (_, index) => String(index + 1).padStart(2, '0')),
      '90',
    ];
    expect(ids.filter((id) => !named.has(id))).toEqual([]);
  });

  it('TC-R1-17-63 the SQL of the item is in the files of the plan', () => {
    // The audit object type of a row (objectType: 'application_document') is a name, not SQL.
    const files = productSources().filter((file) =>
      /\b(?:application_(?:document|message)|document_todo)\b/.test(
        code(file).replace(/objectType:\s*'[^']*'/g, ''),
      ),
    );
    // The API reads the document rows through readCurrentDocument of @prb/documents (F15).
    expect(files).toEqual(['packages/db/src/schema.ts', 'packages/documents/src/jobs/rows.ts']);
  });
});

describe('the entry of @prb/documents in the API', () => {
  it('TC-R1-17-63 the API imports @prb/documents only through ./read, which loads no browser (item gate run 3, G4)', () => {
    const imports = sourcesOf('apps/api/src').flatMap((file) =>
      [...code(file).matchAll(/from\s+'(@prb\/documents[^']*)'/g)].map(
        (match) => `${file.replace(/^\//, '')} ${match[1] ?? ''}`,
      ),
    );
    expect(imports).toEqual([
      'apps/api/src/application/application-pdf.service.ts @prb/documents/read',
    ]);
    const exports = (
      JSON.parse(text('packages/documents/package.json')) as {
        exports: Record<string, { types: string; default: string }>;
      }
    ).exports;
    expect(exports['./read']).toEqual({
      types: './dist/read.d.ts',
      default: './dist/read.js',
    });
    // The entry ./read loads only the rows of the jobs: no renderer, no playwright-core.
    const read = code('packages/documents/src/read.ts');
    expect([...read.matchAll(/from\s+'([^']+)'/g)].map((match) => match[1])).toEqual([
      './jobs/rows.js',
    ]);
    const rows = code('packages/documents/src/jobs/rows.ts');
    expect([...rows.matchAll(/from\s+'([^']+)'/g)].map((match) => match[1]).sort()).toEqual([
      '@prb/application',
      'kysely',
      'zod',
    ]);
    const api = JSON.parse(text('apps/api/package.json')) as {
      dependencies?: Record<string, string>;
      devDependencies?: Record<string, string>;
    };
    expect(Object.keys({ ...api.dependencies, ...api.devDependencies })).not.toContain(
      'playwright-core',
    );
  });
});
