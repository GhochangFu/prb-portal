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
    expect([...new Set(imports.map((item) => item.split(' ')[1]))].sort()).toEqual([
      '@prb/documents/draft',
      '@prb/documents/queue',
      '@prb/documents/read',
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
    // R1-153: the entry ./draft loads no renderer too.
    expect(exports['./draft']).toEqual({
      types: './dist/draft.d.ts',
      default: './dist/draft.js',
    });
    const draft = code('packages/documents/src/draft.ts');
    expect([...draft.matchAll(/from\s+'([^']+)'/g)].map((match) => match[1]).sort()).toEqual([
      './jobs/errors.js',
      'kysely',
    ]);
    // TC-R1-155-08: the entry ./queue has only the names and the options of the jobs.
    expect(exports['./queue']).toEqual({
      types: './dist/jobs/queue.d.ts',
      default: './dist/jobs/queue.js',
    });
    const queue = code('packages/documents/src/jobs/queue.ts');
    expect([...queue.matchAll(/from\s+'([^']+)'/g)].map((match) => match[1])).toEqual([
      './errors.js',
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

// R1-76: the test files of the item (the files of the plan, Task 11).
const LEGACY_TESTS = [
  /^packages\/documents\/test\/.+\.ts$/,
  /^packages\/drives\/test\/form-title-loader\.unit\.test\.ts$/,
  /^apps\/worker\/test\/documents-config\.test\.ts$/,
  /^apps\/api\/test\/pdf-download\.test\.ts$/,
  /^apps\/portal\/e2e\/pdf\/.+\.ts$/,
  // This file (TC-R1-76-16, -37 and -55).
  /^packages\/repo-tests\/src\/documents-source\.test\.ts$/,
];

// The start of a test name: it( or test( (with .each(...) or .concurrent), then a string.
const TEST_NAME = /\b(?:it|test)(?:\.each\([^)]*\)|\.concurrent)?\(\s*['"`]TC-R1-76-(\d\d)\b/g;

// The keys of a flat i18n file.
function i18nKeys(file: string): string[] {
  return Object.keys(JSON.parse(text(file)) as Record<string, string>).sort();
}

describe('the tests of R1-76', () => {
  it('TC-R1-76-55 the item adds no PDF file, no skipped test and each test case has a test', () => {
    const files = trackedFiles();
    expect(files.filter((file) => file.endsWith('.pdf') && !file.startsWith('docs/'))).toEqual([]);
    const tests = files.filter((file) => LEGACY_TESTS.some((pattern) => pattern.test(file)));
    expect(tests).toContain('apps/portal/e2e/pdf/legacy-render.spec.ts');
    expect(tests).toContain('packages/documents/test/legacy-pdf-job.test.ts');
    const named = new Set<string>();
    for (const file of tests) {
      const source = text(file);
      for (const call of SKIP_CALLS) expect(source.includes(call), `${file} ${call}`).toBe(false);
      for (const match of source.matchAll(TEST_NAME)) named.add(match[1] ?? '');
    }
    // TC-R1-76-54 (the encryption) moved to the follow-up item (plan edit E9).
    const ids = Array.from({ length: 55 }, (_, index) => String(index + 1).padStart(2, '0')).filter(
      (id) => id !== '54',
    );
    expect(ids.filter((id) => !named.has(id))).toEqual([]);
    expect(i18nKeys('packages/ui/i18n/bn.json')).toEqual(i18nKeys('packages/ui/i18n/en.json'));
  });
});

// A value given to the setting. "=" (env, compose, shell, Dockerfile): each value. ":" with a
// quoted text (TypeScript, JSON, YAML): the text. ":" with no quote: only in a YAML file (a ":"
// line in another file is a description, for example a comment of .env.example).
const KEY_NAME = 'APPLICATION_PDF_CHECKSUM_KEY';
const KEY_VALUES = [
  new RegExp(`${KEY_NAME}\\s*=\\s*['"]?([^\\s'"]*)`, 'g'),
  new RegExp(`${KEY_NAME}['"]?\\s*:\\s*['"\`]([^'"\`]*)['"\`]`, 'g'),
];
const YAML_KEY_VALUE = new RegExp(`${KEY_NAME}\\s*:\\s*([^\\s'"#]+)`, 'g');

/** Only `$name` or `${name}`, with no other text (`${name:-value}` is refused). */
const SHELL_VARIABLE = /^(?:\$[a-z_]+|\$\{[a-z_]+\})$/;

// The 2 test keys of the plan (K1, K2). The text is made from parts, so that this file does not
// match itself.
const TEST_KEY = new RegExp(['fake', 'application-pdf-checksum-key-000[12]'].join('-'));

// The plan and the test cases of the item quote the keys and the rule itself.
const ITEM_DOCS = [
  'docs/superpowers/plans/items/R1-76-legacy-pdf.md',
  'docs/superpowers/plans/items/R1-76-legacy-pdf.test-cases.md',
];

describe('the checksum key of R1-76 in the repository', () => {
  it('TC-R1-76-16 each value of APPLICATION_PDF_CHECKSUM_KEY in the repository starts with fake-', () => {
    const files = trackedFiles().filter(
      (file) => !ITEM_DOCS.includes(file) && !/\.(?:png|jpe?g|webp|woff2?|ttf|ico)$/.test(file),
    );
    const values: string[] = [];
    const testKeyFiles: string[] = [];
    for (const file of files) {
      const source = text(file);
      if (TEST_KEY.test(source)) testKeyFiles.push(file);
      if (!source.includes(KEY_NAME)) continue;
      const patterns = /\.ya?ml$/.test(file) ? [...KEY_VALUES, YAML_KEY_VALUE] : KEY_VALUES;
      for (const pattern of patterns) {
        for (const match of source.matchAll(pattern)) {
          const value = match[1] ?? '';
          // An empty value is "not set". A shell variable has no value in the repository:
          // infra/test-server/make-settings.sh makes the key on the server.
          if (value !== '' && !SHELL_VARIABLE.test(value))
            values.push(`${file} ${value.startsWith('fake-') ? 'fake-' : 'other'}`);
        }
      }
    }
    // .env.example has the example value as a comment.
    expect(values).toContain('.env.example fake-');
    expect(values.filter((entry) => !entry.endsWith(' fake-'))).toEqual([]);
    // K1 and K2 are only in the test support, a test folder or docs/.
    expect(
      testKeyFiles.filter(
        (file) =>
          !file.startsWith('packages/documents/src/test-support/') &&
          !/(?:^|\/)(?:test|e2e)\//.test(file) &&
          !file.startsWith('docs/'),
      ),
    ).toEqual([]);
    // README.md names the setting and the secret manager in 1 section, with no value.
    const sections = text('README.md').split(/\n(?=#{1,6} )/);
    const keySections = sections.filter((section) => section.includes(KEY_NAME));
    expect(keySections.length).toBeGreaterThan(0);
    expect(keySections.some((section) => section.includes('secret manager'))).toBe(true);
    for (const section of keySections) {
      expect(section).not.toMatch(new RegExp(`${KEY_NAME}\\s*[=:]\\s*\\S`));
    }
  });
});

// The objects of the log lines of the PDF job: the names that a logger call can have.
const LOG_PARTS = new Set(['...fields', '...line', 'event', 'reason', 'errorCode']);

describe('the log lines of R1-76', () => {
  it('TC-R1-76-37 the legacy code has no log line and no span', () => {
    const files = [
      ...sourcesOf('packages/documents/src/legacy').map((file) => file.replace(/^\//, '')),
      'packages/documents/src/library/application-pdf-legacy.ts',
    ];
    expect(files).toContain('packages/documents/src/legacy/marks.ts');
    for (const file of files) {
      const source = code(file);
      for (const word of ['logger', 'console.', '@prb/telemetry', '@opentelemetry']) {
        expect(source.includes(word), `${file} ${word}`).toBe(false);
      }
    }
    // Each logger call of the job has only the log fields of R1-17, never the checksum.
    const job = code('packages/documents/src/jobs/pdf-job.ts');
    const calls = [...job.matchAll(/deps\.logger\.\w+\(\s*\{([^}]*)\}/g)].map(
      (match) => match[1] ?? '',
    );
    expect(calls.length).toBeGreaterThan(0);
    for (const call of calls) {
      expect(call).not.toMatch(/checksum/i);
      const parts = call
        .split(',')
        .map((part) => part.trim().split(':')[0]?.trim() ?? '')
        .filter((part) => part !== '');
      expect(parts.filter((part) => !LOG_PARTS.has(part))).toEqual([]);
    }
    expect(job).not.toMatch(/@prb\/telemetry|@opentelemetry/);
  });
});

// R1-88: the test files of the item.
const LINES_TESTS = [
  /^packages\/documents\/test\/lines-[^/]+\.unit\.test\.ts$/,
  /^packages\/documents\/test\/legacy-lines-pdf-job\.test\.ts$/,
  /^packages\/drives\/test\/pdf-block-[^/]+\.unit\.test\.ts$/,
  /^apps\/portal\/e2e\/pdf\/legacy-lines-render\.spec\.ts$/,
  /^apps\/api\/test\/pdf-download\.test\.ts$/,
  // This file (TC-R1-88-31, -38 and -50).
  /^packages\/repo-tests\/src\/documents-source\.test\.ts$/,
];

// The start of a test name of R1-88 (as TEST_NAME of R1-76).
const LINES_TEST_NAME =
  /\b(?:it|test)(?:\.each\([^)]*\)|\.concurrent)?\(\s*['"`]TC-R1-88-(\d\d)\b/g;

describe('the tests of R1-88', () => {
  it('TC-R1-88-50 the item adds no PDF file, no skipped test and each test case has a test', () => {
    const files = trackedFiles();
    expect(files.filter((file) => file.endsWith('.pdf') && !file.startsWith('docs/'))).toEqual([]);
    const tests = files.filter((file) => LINES_TESTS.some((pattern) => pattern.test(file)));
    expect(tests).toContain('apps/portal/e2e/pdf/legacy-lines-render.spec.ts');
    expect(tests).toContain('packages/documents/test/legacy-lines-pdf-job.test.ts');
    expect(tests).toContain('packages/drives/test/pdf-block-loader.unit.test.ts');
    const named = new Set<string>();
    for (const file of tests) {
      const source = text(file);
      for (const call of SKIP_CALLS) expect(source.includes(call), `${file} ${call}`).toBe(false);
      for (const match of source.matchAll(LINES_TEST_NAME)) named.add(match[1] ?? '');
    }
    // TC-R1-88-51 (the text line of 200 code points) is a lead decision of 2026-12-21.
    const ids = Array.from({ length: 51 }, (_, index) => String(index + 1).padStart(2, '0'));
    expect(ids.filter((id) => !named.has(id))).toEqual([]);
    expect(i18nKeys('packages/ui/i18n/bn.json')).toEqual(i18nKeys('packages/ui/i18n/en.json'));
    // The EFR test candidates use only the test number range and the test mail domain.
    const seed = text('packages/documents/src/test-support/efr-seed.ts');
    const mobiles = [...seed.matchAll(/\b\d{10}\b/g)].map((match) => match[0]);
    expect(mobiles.length).toBeGreaterThan(0);
    for (const mobile of mobiles) expect(mobile).toMatch(/^98765000\d\d$/);
    const mails = [...seed.matchAll(/[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g)].map((match) => match[0]);
    expect(mails.length).toBeGreaterThan(0);
    for (const mail of mails) expect(mail.endsWith('@example.test'), mail).toBe(true);
  });

  it('TC-R1-88-38 the code of the lines has no log line and no span', () => {
    const files = [
      ...sourcesOf('packages/documents/src/legacy').map((file) => file.replace(/^\//, '')),
      'packages/documents/src/library/lines-block.ts',
      'packages/drives/src/pdf.ts',
    ];
    expect(files).toContain('packages/documents/src/legacy/lines.ts');
    for (const file of files) {
      const source = code(file);
      for (const word of ['logger', 'console.', '@prb/telemetry', '@opentelemetry']) {
        expect(source.includes(word), `${file} ${word}`).toBe(false);
      }
    }
    const job = code('packages/documents/src/jobs/pdf-job.ts');
    // The names of the arguments of each logger call (the texts in quotes are left out).
    const calls = [...job.matchAll(/deps\.logger\.\w+\(([^;]*)\)/g)].map((match) =>
      (match[1] ?? '').replace(/'[^']*'/g, "''"),
    );
    expect(calls.length).toBeGreaterThan(0);
    for (const call of calls) {
      // 1 literal pattern for each word (no RegExp from a value: Semgrep).
      for (const word of [/\bpdf\b/i, /\blines\b/i, /\blabel\b/i, /\bvalue\b/i]) {
        expect(word.test(call), `${call} ${String(word)}`).toBe(false);
      }
    }
  });

  it('TC-R1-88-31 the code has no drive code and no EFR field ID', () => {
    const files = [
      'packages/documents/src/chromium-renderer.ts',
      'packages/documents/src/html.ts',
      'packages/documents/src/jobs/pdf-job.ts',
      'packages/documents/src/legacy/model.ts',
      'packages/documents/src/legacy/lines.ts',
      'packages/documents/src/library/application-pdf-legacy.ts',
      'packages/drives/src/pdf.ts',
    ];
    for (const file of files) {
      const source = code(file);
      for (const pattern of [/\befr/i, /wbp_/, /kp_/, /agniveer/i, /ncc_/, /driving_/]) {
        expect(pattern.test(source), `${file} ${String(pattern)}`).toBe(false);
      }
    }
  });
});
