// R1-15: the source rules of the uploads. No product file removes a storage object (Q5); no log
// call of the item has a key, a link, a checksum or an error object (L10); the S3 keys come only
// from the settings (design §16); the test tools (sharp, @prb/files/test-support) and the test
// hook of the file store (FileStoreHolder.use, P8) are not in a product file; the entry ./pure of
// @prb/files has no node: import, and the portal uses only that entry.
import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { builtinModules } from 'node:module';
import { dirname, join, posix } from 'node:path';
import { describe, expect, it } from 'vitest';
import { repoRoot } from './paths.js';

// The folders that a walk does not open (build output and installed packages).
const SKIP = new Set(['node_modules', 'dist', '.next', '.turbo', 'coverage', 'reports']);

// Each .ts and .tsx file under a folder of the repository, relative to the repository root.
function sourcesOf(dir: string): string[] {
  const found: string[] = [];
  const walk = (relative: string): void => {
    for (const entry of readdirSync(join(repoRoot, relative), { withFileTypes: true })) {
      const path = posix.join(relative, entry.name);
      if (entry.isDirectory()) {
        if (!SKIP.has(entry.name)) walk(path);
      } else if (entry.isFile() && /\.(?:ts|tsx|mts|cts)$/.test(entry.name)) {
        found.push(path);
      }
    }
  };
  if (existsSync(join(repoRoot, dir))) walk(dir);
  return found.sort();
}

function text(file: string): string {
  return readFileSync(join(repoRoot, file), 'utf8');
}

// The src folder of each app (apps/*/src).
function appSources(): string[] {
  return readdirSync(join(repoRoot, 'apps'), { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .flatMap((entry) => sourcesOf(`apps/${entry.name}/src`));
}

// A test file, a test folder, test support or the configuration of a test runner.
function isTestFile(file: string): boolean {
  return (
    /(^|\/)(?:test|tests|e2e|test-support|__tests__)\//.test(file) ||
    /\.(?:test|spec)\.[cm]?tsx?$/.test(file) ||
    /(^|\/)(?:vitest|playwright)[^/]*\.config\.[cm]?ts$/.test(file)
  );
}

// The packages that only tests use.
const TEST_PACKAGES = ['packages/testing/', 'packages/test-world/', 'packages/repo-tests/'];

// Each product source of apps/ and packages/.
function productSources(): string[] {
  return [...sourcesOf('apps'), ...sourcesOf('packages')].filter(
    (file) => !isTestFile(file) && !TEST_PACKAGES.some((prefix) => file.startsWith(prefix)),
  );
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

// The relative imports of a file, as files of the repository (the .js of an import is a .ts file).
function localImports(file: string): string[] {
  return importsOf(text(file))
    .filter((specifier) => specifier.startsWith('.'))
    .map((specifier) => posix.join(dirname(file), specifier).replace(/\.js$/, '.ts'));
}

// The text of each log call of a source: from `logger.<level>(` to its closing bracket.
function logCallsOf(source: string): string[] {
  const calls: string[] = [];
  const start = /\blogger\s*\.\s*(?:fatal|error|warn|info|debug|trace)\s*\(/g;
  for (const match of source.matchAll(start)) {
    let depth = 0;
    let index = match.index + match[0].length - 1;
    for (; index < source.length; index += 1) {
      const char = source[index];
      if (char === '(') depth += 1;
      if (char === ')') depth -= 1;
      if (depth === 0) break;
    }
    calls.push(source.slice(match.index, index + 1));
  }
  return calls;
}

describe('the sources of the uploads', () => {
  it('TC-R1-15-31 (source) only the store removes an object, and only a draft document', () => {
    const files = [
      ...appSources(),
      ...sourcesOf('apps/portal/app'),
      ...sourcesOf('apps/portal/components'),
      ...sourcesOf('apps/portal/lib'),
      ...sourcesOf('packages/files/src').filter((file) => !file.includes('/test-support/')),
    ].filter((file) => !isTestFile(file));
    expect(files).toContain('packages/files/src/store.ts');
    expect(files).toContain('apps/api/src/application/application-files.service.ts');
    expect(files).toContain('apps/worker/src/processors/file-print.processor.ts');
    expect(files).toContain('apps/portal/components/apply/upload/useUpload.ts');
    for (const file of files) {
      const source = text(file);
      expect(source, file).not.toContain('DeleteBucket');
      if (file !== 'packages/files/src/store.ts') {
        expect(source, file).not.toContain('DeleteObject');
      }
    }
    // R1-153: 1 command in 1 function, behind the pattern of a draft document.
    const store = text('packages/files/src/store.ts');
    expect(store.match(/new Delete\w+Command/g)).toEqual(['new DeleteObjectCommand']);
    expect(store).toMatch(
      /async removeDraftDocument\(key\) \{\s*if \(!DRAFT_DOCUMENT_KEY\.test\(key\)\) throw/,
    );
  });

  it('TC-R1-15-17 (source) the log calls of the item have no key field', () => {
    const files = [
      'apps/api/src/application/application-files.service.ts',
      'apps/api/src/application/application-edit-files.service.ts',
      'apps/api/src/application/earlier-documents.service.ts',
      'apps/api/src/application/file-upload.ts',
      ...sourcesOf('packages/files/src/jobs'),
      'apps/worker/src/processors/file-print.processor.ts',
    ];
    expect(files).toContain('packages/files/src/jobs/print-job.ts');
    const calls = files.flatMap((file) => logCallsOf(text(file)).map((call) => ({ file, call })));
    // The calls of the link, the confirm, the print copy and the sweep are there.
    expect(calls.length).toBeGreaterThanOrEqual(10);
    for (const event of ['file_link_issued', 'print_job_not_queued', 'print_copy_failed']) {
      expect(
        calls.some(({ call }) => call.includes(event)),
        event,
      ).toBe(true);
    }
    const words = /\b(?:objectKey|object_key|printKey|print_key|url|sha256)\b|\berr\s*:/i;
    for (const { file, call } of calls) expect(call, file).not.toMatch(words);
  });

  it('TC-R1-173-19 (source) only the helpdesk waits for the scan; each caller of presignGet is known', () => {
    const callers = (call: string) =>
      productSources().filter((file) => new RegExp(`${call}\\(`).test(text(file)));
    // No step of a candidate and no job waits for the virus scan.
    expect(callers('\\.\\s*scanOf')).toEqual(['apps/api/src/helpdesk/helpdesk.service.ts']);
    // A new caller fails here until a person decides who opens the file. Staff open a file of a
    // candidate only after a clean scan.
    const api = 'apps/api/src';
    expect(callers('\\.\\s*presignGet')).toEqual([
      `${api}/application/application-draft-pdf.service.ts`, // the candidate: a PDF of our worker
      `${api}/application/application-files.service.ts`, // the candidate: their own file
      `${api}/application/application-pdf.service.ts`, // the candidate: a PDF of our worker
      `${api}/application/earlier-documents.service.ts`, // the candidate: their own file
      `${api}/drives/public-drives.service.ts`, // the public: the official PDF
      `${api}/helpdesk/helpdesk.service.ts`, // staff, a file of a candidate: with the scan
      `${api}/official-pdf/official-pdf.service.ts`, // staff: the official PDF
    ]);
    // The same for the bytes of an object: 2 steps of a candidate and the 3 jobs of the worker.
    expect(callers('\\bstore\\.read')).toEqual([
      `${api}/application/earlier-documents.service.ts`,
      `${api}/application/file-upload.ts`,
      'packages/documents/src/jobs/draft-job.ts',
      'packages/documents/src/jobs/pdf-job.ts',
      'packages/files/src/jobs/print-job.ts',
    ]);
  });

  it('TC-R1-15-43 (source) the S3 keys come only from the settings', () => {
    const tracked = execFileSync(
      'git',
      ['ls-files', '--cached', '--others', '--exclude-standard'],
      {
        cwd: repoRoot,
        encoding: 'utf8',
      },
    )
      .split('\n')
      .filter((file) => file !== '' && existsSync(join(repoRoot, file)));
    // The plans and the specs quote the names; they are not code.
    const allowed = (file: string): boolean =>
      file === 'packages/files/src/config.ts' ||
      file === '.env.example' ||
      file === 'README.md' ||
      file.startsWith('docs/') ||
      file.startsWith('.superpowers/') ||
      isTestFile(file);
    const found: string[] = [];
    for (const file of tracked) {
      const source = readFileSync(join(repoRoot, file), 'latin1');
      if (/FILES_S3_ACCESS_KEY_ID|FILES_S3_SECRET_ACCESS_KEY/.test(source)) found.push(file);
    }
    expect(found).toContain('packages/files/src/config.ts');
    expect(found).toContain('.env.example');
    expect(found.filter((file) => !allowed(file))).toEqual([]);
  });

  it('TC-R1-15-43 (source) no product file imports sharp or @prb/files/test-support (P14)', () => {
    const files = productSources();
    expect(files).toContain('packages/files/src/store.ts');
    expect(files).not.toContain('packages/files/src/test-support/index.ts');
    for (const file of files) {
      for (const specifier of importsOf(text(file))) {
        expect(specifier, file).not.toBe('sharp');
        expect(specifier, file).not.toMatch(/^@prb\/files\/test-support(?:\/|$)/);
      }
    }
    // sharp is a development dependency of @prb/files only.
    const manifests = [...readdirSync(join(repoRoot, 'apps')).map((name) => `apps/${name}`)]
      .concat(readdirSync(join(repoRoot, 'packages')).map((name) => `packages/${name}`))
      .map((dir) => `${dir}/package.json`)
      .filter((file) => existsSync(join(repoRoot, file)));
    for (const file of manifests) {
      const manifest = JSON.parse(text(file)) as Record<string, Record<string, string> | undefined>;
      expect(Object.keys(manifest.dependencies ?? {}), file).not.toContain('sharp');
      if (file !== 'packages/files/package.json') {
        expect(Object.keys(manifest.devDependencies ?? {}), file).not.toContain('sharp');
      }
    }
  });

  it('TC-R1-15-43 (source) no file of apps/*/src calls FileStoreHolder.use (P8)', () => {
    const holder = 'apps/api/src/application/file-store.provider.ts';
    // The holder has the test hook use(...).
    expect(text(holder)).toMatch(/^\s*use\(value: HeldFileStore\): void \{/m);
    const files = appSources();
    expect(files).toContain(holder);
    for (const file of files) {
      const source = text(file);
      // A file that names the holder or its token: no .use( call.
      if (/\bFileStoreHolder\b|\bFILE_STORE\b/.test(source)) {
        expect(source, file).not.toMatch(/\.\s*use\s*\(/);
      }
      expect(source, file).not.toMatch(/\bFILE_STORE\b[^;]*\)\s*\.\s*use\s*\(/);
    }
  });

  it('TC-R1-15-43 (source) packages/files/src/pure.ts and its imports have no node: import', () => {
    const reached = new Set<string>();
    const queue = ['packages/files/src/pure.ts'];
    while (queue.length > 0) {
      const file = queue.pop() ?? '';
      if (reached.has(file)) continue;
      reached.add(file);
      queue.push(...localImports(file));
    }
    expect(reached.size).toBeGreaterThan(3);
    for (const file of reached) {
      for (const specifier of importsOf(text(file))) {
        expect(specifier.startsWith('node:'), `${file}: ${specifier}`).toBe(false);
        expect(builtinModules, `${file}: ${specifier}`).not.toContain(specifier.split('/')[0]);
      }
    }
  });

  it('TC-R1-15-43 (source) apps/portal imports only @prb/files/pure from @prb/files', () => {
    const files = sourcesOf('apps/portal').filter((file) => !isTestFile(file));
    expect(files).toContain('apps/portal/proxy.ts');
    for (const file of files) {
      for (const specifier of importsOf(text(file))) {
        if (specifier === '@prb/files' || specifier.startsWith('@prb/files/')) {
          expect(specifier, file).toBe('@prb/files/pure');
        }
      }
    }
    const manifest = JSON.parse(text('apps/portal/package.json')) as {
      dependencies?: Record<string, string>;
    };
    expect(Object.keys(manifest.dependencies ?? {})).toContain('@prb/files');
  });
});
