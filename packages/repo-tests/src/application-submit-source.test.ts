// R1-16: the application number has 1 format function (applicationNumberOf of @prb/application,
// lead decision L3), and only the store of the application in apps/api writes the number and
// calls the sequence. The files of the preview in the portal put no HTML text into the page.
import { describe, expect, it } from 'vitest';
import { code, productSources, sourcesOf, text } from './sources.js';

const STORE = 'apps/api/src/application/application.store.ts';
const SERVICE = 'apps/api/src/application/application-submit.service.ts';

describe('the format of the application number', () => {
  it('TC-R1-16-08 the format is in 1 function only', () => {
    const files = productSources();
    expect(files).toContain(STORE);
    // application_no in code: the store (the write), the table types of @prb/db, the payload of
    // the summary copy (a read), the field names of the PDF template, labels and model of
    // @prb/documents (R1-17, no format), the read of the members of a hold (R1-68), the read of the
    // summary rows of a candidate (R1-23) and the helpdesk reads (R1-25). The 2 files of
    // apps/api/src/helpdesk have the search kind 'application_no' (a name of the request body, not
    // the column). R1-76: the model and the template of the legacy PDF have the field name (no
    // format). R1-114: the message search has the same search kind.
    // R1-92: the read of the applications for the re-check.
    expect(files.filter((file) => /\bapplication_no\b/.test(code(file)))).toEqual([
      STORE,
      'apps/api/src/drive-publish/drive-applications.ts',
      'apps/api/src/helpdesk/helpdesk.service.ts',
      'apps/api/src/helpdesk/search-input.ts',
      'apps/api/src/messages/messages.service.ts',
      'packages/db/src/schema.ts',
      'packages/documents/src/jobs/rows.ts',
      'packages/documents/src/labels.ts',
      'packages/documents/src/legacy/model.ts',
      'packages/documents/src/library/application-pdf-legacy.ts',
      'packages/documents/src/library/application-pdf-standard.ts',
      'packages/documents/src/model.ts',
      'packages/documents/src/template/fields.ts',
      'packages/holds/src/store.ts',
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
