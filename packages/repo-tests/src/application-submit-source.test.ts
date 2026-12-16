// R1-16: the application number has 1 format function (applicationNumberOf of @prb/application,
// lead decision L3), and only the store of the application in apps/api writes the number and
// calls the sequence. The files of the preview in the portal put no HTML text into the page.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { codeLinesOf } from './code-lines.js';
import { repoRoot } from './paths.js';

// Each .ts and .tsx file under a folder of the repository, relative to the repository root.
function sourcesOf(dir: string): string[] {
  return readdirSync(join(repoRoot, dir), { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile() && /\.tsx?$/.test(entry.name))
    .map((entry) => join(entry.parentPath, entry.name).slice(repoRoot.length).split('\\').join('/'))
    .sort();
}

function text(file: string): string {
  return readFileSync(join(repoRoot, file), 'utf8');
}

function code(file: string): string {
  return codeLinesOf(text(file))
    .map((line) => line.text)
    .join('\n');
}

// The test-only packages (the worlds and the containers of the tests).
const TEST_PACKAGES = [
  'packages/test-world/src',
  'packages/testing/src',
  'packages/repo-tests/src',
];

// The non-test source files of apps/api/src and of each packages/*/src (not a test-only package).
function productSources(): string[] {
  const packages = readdirSync(join(repoRoot, 'packages'), { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => `packages/${entry.name}/src`)
    .filter((dir) => {
      if (TEST_PACKAGES.includes(dir)) return false;
      try {
        return readdirSync(join(repoRoot, dir)).length > 0;
      } catch {
        return false;
      }
    });
  return ['apps/api/src', ...packages]
    .flatMap(sourcesOf)
    .filter((file) => !/\.(test|spec)\.tsx?$/.test(file) && !file.includes('/test-support/'));
}

const STORE = 'apps/api/src/application/application.store.ts';
const SERVICE = 'apps/api/src/application/application-submit.service.ts';

describe('the format of the application number', () => {
  it('TC-R1-16-08 the format is in 1 function only', () => {
    const files = productSources();
    expect(files).toContain(STORE);
    // application_no in code: the store (the write), the table types of @prb/db, and the payload
    // of the summary copy (a read), the read of the summary rows of a candidate (R1-23) and the
    // helpdesk reads (R1-25). The 2 files of apps/api/src/helpdesk have the search kind
    // 'application_no' (a name of the request body, not the column).
    expect(files.filter((file) => /\bapplication_no\b/.test(code(file)))).toEqual([
      STORE,
      'apps/api/src/helpdesk/helpdesk.service.ts',
      'apps/api/src/helpdesk/search-input.ts',
      'packages/db/src/schema.ts',
      'packages/summary/src/applications-read.ts',
      'packages/summary/src/helpdesk-read.ts',
      'packages/summary/src/payload.ts',
      'packages/summary/src/tables.ts',
    ]);
    expect(
      files.filter((file) => /insertInto\(\s*['"](?:public\.)?application['"]/.test(code(file))),
    ).toEqual([STORE]);
    const service = code(SERVICE);
    expect(service).toMatch(/applicationNo = applicationNumberOf\(/);
    expect(service).not.toContain('padStart');
    expect(service).not.toContain('slice(');
    // sha256.ts pads the hex words of the checklist digest (OQ6); it makes no application number.
    const padders = sourcesOf('packages/application/src').filter(
      (file) => file !== 'packages/application/src/sha256.ts' && code(file).includes('padStart'),
    );
    expect(padders).toEqual(['packages/application/src/number.ts']);
    expect(text('packages/db/migrations/drive/0011_application_submit.sql')).not.toMatch(/lpad\(/i);
    const nextval = sourcesOf('apps/api/src/application').filter((file) =>
      code(file).includes('nextval'),
    );
    expect(nextval).toEqual([STORE]);
  });

  it('R1-16 L9 (owner decision 2026-12-15) the submit reads the R1-60 column declarations only', () => {
    // R1-60 owns the upload declarations: no second column and no second reader in R1-16.
    expect(sourcesOf('apps/api/src/application')).not.toContain(
      'apps/api/src/application/upload-declarations.ts',
    );
    for (const file of productSources()) {
      expect(code(file), file).not.toMatch(/upload_?declarations(?!_missing)/i);
    }
    expect(text('packages/db/migrations/drive/0011_application_submit.sql')).not.toMatch(
      /upload_declarations/,
    );
    expect(code('apps/api/src/application/application-submit.service.ts')).toContain(
      'storedDeclarationsOf(',
    );
  });

  it('TC-R1-16-59 no dangerouslySetInnerHTML in the files of the item', () => {
    for (const file of sourcesOf('apps/portal/components/apply')) {
      const source = text(file);
      expect(source, file).not.toContain('dangerouslySetInnerHTML');
      expect(source, file).not.toContain('innerHTML');
    }
  });
});
