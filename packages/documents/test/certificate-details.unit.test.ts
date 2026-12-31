// R1-153 (owner decision of 2026-12-30): the documents and their details are printed as 1 table.
import { LEGACY_PAGES_WORST, WIDEST_LETTER, type PdfFacts } from '@prb/drives';
import { PLACE_MAX } from '@prb/application';
import { normalizeRecipient } from '@prb/notify';
import { LIMITS, OBC_COMMUNITIES } from '@prb/profile/rules';
import { describe, expect, it } from 'vitest';
import {
  LIBRARY,
  applicationHtmlOf,
  documentModelOf,
  findTemplate,
  legacyLinesDocumentModelOf,
  sourceDigestOf,
} from '../src/index.js';
import {
  D1,
  DOCS_SLOTS,
  D_MIN,
  documentsDriveEdit,
  largestOf,
} from '../src/test-support/documents-seed.js';
import { E1, FT_EFR, PDF_EFR, efrDrive, efrView } from '../src/test-support/efr-seed.js';
import { K1, type LegacyCandidate } from '../src/test-support/legacy-seed.js';
import { seedImages } from '../src/test-support/seed.js';

const edit = documentsDriveEdit();
const { facts } = efrDrive(edit);
const pdf = facts.pdf as PdfFacts;
const options = { formTitle: FT_EFR, checksumKey: K1, pdf };

function modelOf(candidate: LegacyCandidate, uploaded: readonly string[] = DOCS_SLOTS) {
  return legacyLinesDocumentModelOf(efrView(candidate, edit), { ...options, uploaded });
}

/** The rows of the table. */
function rowsOf(candidate: LegacyCandidate, uploaded?: readonly string[]) {
  return (modelOf(candidate, uploaded).documents_table ?? []).flatMap((item) => item.rows);
}

const D1_ROWS = [
  ['1', 'Madhyamik admit card or certificate', '-', '-', '-'],
  ['2', 'Madhyamik mark sheet', '-', '-', '-'],
  ['3', 'ST certificate', 'TEST/ST/0042', '09/02/2024', 'SDO, Testpur'],
  ['4', 'Driving licence', 'WB-TEST-0099', '-', '-'],
].map(([number, name, document_no, issue_date, authority]) => ({
  number,
  name,
  document_no,
  issue_date,
  authority,
}));

describe('TC-R1-153-23 the details are not answers of the form in the PDF', () => {
  it.each(['en', 'bn'] as const)('no section and no line has a detail (%s)', (language) => {
    const view = efrView(D1, edit);
    const standard = documentModelOf(view, language, { uploaded: DOCS_SLOTS });
    expect(JSON.stringify(standard.sections)).not.toContain('TEST/ST');
    expect(JSON.stringify(standard.sections)).not.toContain('WB-TEST-0099');
    expect(JSON.stringify(modelOf(D1).pdf_lines)).not.toContain('WB-TEST-0099');
  });
});

describe('TC-R1-153-100 the rows of the table', () => {
  it('1 row for each uploaded document that the answers need', () => {
    expect(rowsOf(D1, ['photo', 'signature', ...DOCS_SLOTS])).toEqual(D1_ROWS);
    expect(rowsOf(D_MIN)).toEqual(D1_ROWS.slice(0, 2));
  });

  it('a document with no file has no row, and the numbers run on', () => {
    const rows = rowsOf(D1, ['document.madhyamik', 'document.st']);
    expect(rows.map((row) => [row.number, row.name])).toEqual([
      ['1', 'Madhyamik admit card or certificate'],
      ['2', 'ST certificate'],
    ]);
  });

  it('no uploaded document: no table', () => {
    expect(modelOf(D1, []).documents_table).toBeUndefined();
  });

  it('TC-R1-153-110 the largest application has 1 table with its 11 rows', () => {
    const tables = modelOf(largestOf('BURDWAN SADAR SUBDIVISION ')).documents_table ?? [];
    expect(tables).toHaveLength(1);
    expect(tables[0]?.title).toBe('Documents submitted');
    expect(tables[0]?.rows.map((row) => row.number)).toEqual(
      Array.from({ length: 11 }, (_, index) => String(index + 1)),
    );
  });

  it('TC-R1-153-110 the table is directly before the declaration, and the education is on page 1', () => {
    const template = findTemplate('application_pdf', 'application_pdf_legacy', undefined, {
      lines: true,
      documents: true,
    });
    const html = template?.texts.en.html ?? '';
    const [page1 = '', page2 = ''] = html.split('<section class="page p2');
    expect(page1).toContain('class="edu"');
    expect(page1.indexOf('class="edu"')).toBeGreaterThan(page1.indexOf('class="abox"'));
    expect(page1).not.toContain('class="docs"');
    expect(page2).not.toContain('class="edu"');
    expect(page2.split('class="docs"')).toHaveLength(2);
    expect(page2).toMatch(
      /\{\{\/each\}\}\s*<\/table>\s*\{\{\/each\}\}\s*<p class="dh">Declaration :/,
    );
  });
});

describe('TC-R1-153-102 a drive version with no details', () => {
  const find = (code: string, lines: boolean, documents: boolean) =>
    findTemplate('application_pdf', code, LIBRARY, { lines, documents })?.version;

  it('keeps its template version; a version with details gets the new one', () => {
    expect(find('application_pdf_legacy', true, false)).toBe(9);
    expect(find('application_pdf_legacy', true, true)).toBe(10);
    expect(find('application_pdf_legacy', false, false)).toBe(8);
    expect(find('application_pdf_legacy', false, true)).toBeUndefined();
    expect(find('application_pdf_standard', false, false)).toBe(2);
    expect(find('application_pdf_standard', false, true)).toBe(3);
  });

  it('its model has no key of the table', () => {
    const model = legacyLinesDocumentModelOf(efrView(E1), {
      ...options,
      pdf: PDF_EFR as unknown as PdfFacts,
    });
    expect(Object.keys(model).filter((key) => key.startsWith('documents'))).toEqual([]);
    expect(documentModelOf(efrView(E1), 'en')).not.toHaveProperty('documents');
  });
});

describe('TC-R1-153-104 the longest texts of the drive check', () => {
  it('are the limits of their sources', () => {
    expect(LEGACY_PAGES_WORST).toMatchObject({
      husbandName: LIMITS.husbandName,
      line: LIMITS.line,
      postOffice: LIMITS.postOffice,
      policeStation: LIMITS.policeStationName,
      district: LIMITS.districtName,
      railwayStation: LIMITS.railwayStation,
      state: 'Dadra and Nagar Haveli and Daman and Diu'.length,
      grade: LIMITS.grade,
      religion: LIMITS.religionOther,
      place: PLACE_MAX,
      obcCommunity: Math.max(...OBC_COMMUNITIES.map((item) => item.name.length)) + 2,
    });
    // An address of the largest length is good, and 1 more letter is refused.
    const email = (length: number) => {
      const domain = `@${'d'.repeat(61)}.${'e'.repeat(61)}.${'f'.repeat(61)}.test`;
      return 'w'.repeat(length - domain.length) + domain;
    };
    expect(normalizeRecipient('email', email(LEGACY_PAGES_WORST.email))).toHaveLength(254);
    expect(() => normalizeRecipient('email', email(LEGACY_PAGES_WORST.email + 1))).toThrow();
  });

  it('an application of the widest letter keeps 2 pages, in small letters', () => {
    const model = modelOf(largestOf(WIDEST_LETTER));
    expect(['f2', 'f3', 'f4']).toContain(model.fit_page_1);
    expect(['f2', 'f3', 'f4']).toContain(model.fit_page_2);
  });
});

describe('TC-R1-153-105 the standard form', () => {
  const images = seedImages();
  const htmlOf = (language: 'en' | 'bn') => {
    const template = findTemplate('application_pdf', 'application_pdf_standard', LIBRARY, {
      documents: true,
    });
    if (template === undefined) throw new Error('no template');
    const model = documentModelOf(efrView(D1, edit), language, { uploaded: DOCS_SLOTS });
    return applicationHtmlOf({
      template,
      language,
      model,
      images: { photo: images.photo.print, signature: images.signature.print },
    });
  };

  it('has the same table in English', () => {
    const model = documentModelOf(efrView(D1, edit), 'en', { uploaded: DOCS_SLOTS });
    expect(model.documents?.[0]).toMatchObject({
      title: 'Documents submitted',
      head_authority: 'Issuing authority',
    });
    expect(model.documents?.[0]?.rows[2]).toEqual({
      number: '3',
      name: 'ST certificate',
      document_no: 'TEST/ST/0042',
      issue_date: '09/02/2024',
      authority: 'SDO, Testpur',
    });
    expect(htmlOf('en').split('TEST/ST/0042')).toHaveLength(2);
  });

  it('has the Bengali texts and digits', () => {
    const html = htmlOf('bn');
    expect(html).toContain('০৯/০২/২০২৪');
    expect(html).not.toContain('Documents submitted');
  });
});

describe('TC-R1-153-109 the draft PDF and the final PDF', () => {
  it('have the same table', () => {
    const view = efrView(D1, edit);
    const draft = legacyLinesDocumentModelOf(view, {
      ...options,
      checksumKey: '',
      uploaded: DOCS_SLOTS,
      draft: true,
    });
    const final = modelOf(D1);
    expect(draft.documents_table).toEqual(final.documents_table);
    expect(draft.fit_page_1).toBe(final.fit_page_1);
  });

  it('another file set gives another digest', () => {
    const digest = (uploaded: readonly string[]) =>
      sourceDigestOf({
        model: modelOf(D1, uploaded),
        images: { photo: 'a', signature: 'b' },
        template: { code: 'application_pdf_legacy', version: 10 },
        language: 'en',
      });
    expect(digest(DOCS_SLOTS)).not.toBe(digest(DOCS_SLOTS.slice(0, 2)));
  });
});
