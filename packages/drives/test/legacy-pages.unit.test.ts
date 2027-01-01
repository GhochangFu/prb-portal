// R1-153: the drive check of the legacy application PDF with the table "Documents submitted".
import { describe, expect, it } from 'vitest';
import {
  CAPITAL_TEXT,
  WIDEST_LETTER,
  legacyPagesFitOf,
  legacyPagesWorstText,
  printsDocuments,
  rowsOfRuns,
  textWidthOf,
  type LegacyPagesText,
} from '../src/index.js';
import { loadDriveConfigText } from '../src/loader.js';
import { documentsDriveEdit } from './support/documents-table.js';
import type { JsonObject } from './support/edit.js';
import { efrConfig, errorsOf } from './support/pdf-block.js';

const OVERFLOW = [{ path: 'pdf', code: 'legacy_layout_overflow', params: {} }];

function configOf(
  change?: (config: JsonObject) => void,
  limits?: { number: number; authority: number },
) {
  return efrConfig((config) => {
    documentsDriveEdit(limits)(config);
    change?.(config);
  });
}

function load(config: JsonObject, layoutCheck = true) {
  return loadDriveConfigText(JSON.stringify(config), { layoutCheck });
}

function loaded(config: JsonObject) {
  const result = load(config);
  if (!result.ok) throw new Error(JSON.stringify(result.errors));
  const { facts, rules } = result;
  if (facts.pdf === undefined) throw new Error('no pdf');
  return { rules, facts: { ...facts, pdf: facts.pdf } };
}

const documentsOf = (config: JsonObject) =>
  (config.rules as { documents: { id: string; details?: string[] }[] }).documents;
const pdfOf = (config: JsonObject) =>
  config.pdf as { lines: { field: string; label: { en: string; bn: string } }[] };

describe('TC-R1-153-101 the drive file of the table', () => {
  it('the test drive with 12 documents is good', () => {
    expect(errorsOf(load(configOf()))).toEqual([]);
  });

  it('a detail in pdf.lines is refused: the table prints it', () => {
    const config = configOf((edit) => {
      pdfOf(edit).lines.push({ field: 'driving_licence_no', label: { en: 'No.', bn: 'নং' } });
    });
    const index = pdfOf(config).lines.length - 1;
    expect(errorsOf(load(config, false))).toEqual([
      { path: `pdf.lines[${String(index)}].field`, code: 'fixed_field', params: {} },
    ]);
  });

  it('the legacy form with details needs the block pdf', () => {
    const config = configOf((edit) => {
      delete edit.pdf;
    });
    expect(errorsOf(load(config, false))).toEqual([{ path: 'pdf', code: 'missing', params: {} }]);
  });

  it('the standard form with details needs no block pdf', () => {
    const config = configOf((edit) => {
      delete edit.pdf;
      delete edit.templates;
      delete edit.formTitle;
    });
    expect(errorsOf(load(config))).toEqual([]);
  });

  it.each([
    ['2 dates', ['st_date', 'sc_date']],
    ['3 texts', ['st_no', 'st_authority', 'sc_no']],
  ])('details with %s are refused: the table has no column for them', (_name, details) => {
    const config = configOf((edit) => {
      const [, , sc, st] = documentsOf(edit);
      if (sc === undefined || st === undefined) throw new Error('no document');
      const moved = details.filter((id) => id.startsWith('sc'));
      sc.details = (sc.details ?? []).filter((id) => !moved.includes(id));
      st.details = details;
      const left = ['st_no', 'st_date', 'st_authority'].filter((id) => !details.includes(id));
      const { form } = edit.rules as { form: { fields: { id: string }[] } };
      form.fields = form.fields.filter((field) => !left.includes(field.id));
    });
    expect(errorsOf(load(config, false))).toEqual([
      { path: 'rules.documents[3].details', code: 'invalid_value', params: {} },
    ]);
  });
});

describe('TC-R1-153-103 the largest application', () => {
  it('has 12 rows and fits: 7 points or more for ordinary capital letters', () => {
    const { rules, facts } = loaded(configOf());
    const text = legacyPagesWorstText(rules, facts, 'W');
    expect(text.documents).toHaveLength(12);
    expect(text.documents[3]).toEqual({
      number: '4',
      name: 'ST certificate',
      document_no: 'W'.repeat(30),
      issue_date: '30/06/2026',
      authority: 'W'.repeat(60),
    });
    expect(text.documents[0]).toMatchObject({ document_no: '-', authority: '-' });
    const fit = legacyPagesFitOf(legacyPagesWorstText(rules, facts, CAPITAL_TEXT));
    expect(['f0', 'f1', 'f2']).toContain(fit?.page1);
    expect(['f0', 'f1', 'f2']).toContain(fit?.page2);
    // The widest letter of the fonts in each text: a smaller size, and still 2 pages.
    expect(legacyPagesFitOf(legacyPagesWorstText(rules, facts, WIDEST_LETTER))).not.toBeNull();
  });

  it('TC-R1-166-03 the fee lines count only when a fee row of the drive is more than 0', () => {
    const { rules, facts } = loaded(configOf());
    const feeOf = (change: Partial<(typeof rules.fee.rows)[number]>): boolean => {
      const zero = { applicationFee: 0, processingCharge: 0, channels: { online: 0 } };
      const rows = rules.fee.rows.map((row) => ({ ...row, ...zero, ...change }));
      return legacyPagesWorstText({ ...rules, fee: { rows } }, facts, 'W').fee;
    };
    expect(feeOf({})).toBe(false);
    expect(feeOf({ applicationFee: 1 })).toBe(true);
    expect(feeOf({ processingCharge: 1 })).toBe(true);
    expect(feeOf({ channels: { online: 1 } })).toBe(true);
  });

  it.each([
    ['number 60 and authority 120', { number: 60, authority: 120 }],
    ['authority 200', { number: 30, authority: 200 }],
  ])('%s: legacy_layout_overflow at the upload and the publish', (_name, limits) => {
    expect(errorsOf(load(configOf(undefined, limits)))).toEqual(OVERFLOW);
    expect(errorsOf(load(configOf(undefined, limits), false))).toEqual([]);
  });

  it('TC-R1-153-116 the post is the longest option of the form, or the name of the drive', () => {
    const long = 'Sub-Inspector of Police '.repeat(8).trim();
    const config = configOf((edit) => {
      const { form } = edit.rules as {
        form: { sections: { id: string }[]; fields: JsonObject[] };
      };
      form.fields.push({
        id: 'post_option',
        section: form.sections[0]?.id,
        type: 'pick_list',
        label: { en: 'Post option', bn: 'পদ' },
        required: true,
        options: [
          { code: 'A', label: { en: 'Post A', bn: 'পদ ক' } },
          { code: 'B', label: { en: long, bn: long } },
        ],
      });
    });
    const result = load(config, false);
    if (!result.ok || result.facts.pdf === undefined) throw new Error('the drive does not load');
    const { rules, facts } = result;
    const text = legacyPagesWorstText(rules, { ...facts, pdf: result.facts.pdf }, 'W');
    expect(text.post).toBe(long);
    expect(text.name).toBe('W'.repeat(text.name.length));
  });

  it('a drive with no details keeps the check of R1-90', () => {
    const config = efrConfig();
    const result = load(config);
    if (!result.ok) throw new Error('the drive does not load');
    expect(printsDocuments(result.rules)).toBe(false);
  });
});

describe('the measure of the pages', () => {
  it('fills the rows as a browser: words, long words, spaces', () => {
    const width = (text: string) => ((textWidthOf(text) / 1000) * 10 * 25.4) / 72 / 0.985 + 0.01;
    expect(rowsOfRuns([{ text: '' }], 50, 10)).toBe(1);
    expect(rowsOfRuns([{ text: 'one two' }], width('one two'), 10)).toBe(1);
    expect(rowsOfRuns([{ text: 'one two' }], width('one tw'), 10)).toBe(2);
    expect(rowsOfRuns([{ text: 'WWWWWW' }], width('WWW'), 10)).toBe(2);
    expect(rowsOfRuns([{ text: 'ab WWWWWW' }], width('WWWWW'), 10)).toBe(3);
    expect(rowsOfRuns([{ text: 'ab WWWWWW' }], width('WWWWWW'), 10, true)).toBe(2);
  });

  const { rules, facts } = loaded(configOf());
  const small: LegacyPagesText = {
    ...legacyPagesWorstText(rules, facts, ''),
    documents: [],
  };
  const row = (index: number, name: string) => ({
    number: String(index + 1),
    name,
    document_no: 'TEST/42',
    issue_date: '01/01/2026',
    authority: 'SDO, Testpur',
  });

  it('a small application: the largest letters', () => {
    expect(legacyPagesFitOf({ ...small, documents: [row(0, 'SC certificate')] })).toEqual({
      page1: 'f0',
      page2: 'f0',
    });
  });

  it('TC-R1-153-110 a long table makes only the letters of page 2 smaller', () => {
    const rows = Array.from({ length: 11 }, (_, index) =>
      row(index, 'Domicile certificate of West Bengal '.repeat(4)),
    );
    const fit = legacyPagesFitOf({ ...small, documents: rows });
    expect(fit?.page1).toBe('f0');
    expect(fit?.page2).not.toBe('f0');
  });

  it('null for texts that no size can hold', () => {
    const rows = Array.from({ length: 60 }, (_, index) => row(index, 'W'.repeat(200)));
    expect(legacyPagesFitOf({ ...small, documents: rows })).toBeNull();
  });
});
