// The model of the legacy form with the lines of the drive file and its page fit (R1-88, plan
// Task 5, decisions P5, P7, P11 and P12). The expected values are the values of the test-case
// file; the checksums H2 and H4 are literals made with openssl.
import { readFileSync } from 'node:fs';
import type { PdfFacts } from '@prb/drives';
import { t } from '@prb/ui/text';
import { describe, expect, it } from 'vitest';
import { applicationHtmlOf } from '../src/html.js';
import { documentJobErrorOf, isPermanentDocumentError } from '../src/jobs/errors.js';
import {
  PAGE_2_LINES_LIMITS,
  legacyDocumentModelOf,
  legacyLinesDocumentModelOf,
  type LegacyLinesApplicationDocumentModel,
} from '../src/legacy/model.js';
import { LIBRARY, findTemplate } from '../src/library/index.js';
import { checkTemplate } from '../src/template/check.js';
import { escapeHtml } from '../src/template/render.js';
import {
  E1,
  E2,
  E3,
  E4,
  FT_EFR,
  H4,
  PDF_EFR,
  efrDrive,
  efrView,
  longDriveEdit,
  maxDriveEdit,
  withValues,
} from '../src/test-support/efr-seed.js';
import {
  F1,
  FT1,
  H2,
  K1,
  legacyDrive,
  legacyView,
  type LegacyCandidate,
} from '../src/test-support/legacy-seed.js';
import { seedImages } from '../src/test-support/seed.js';
import { decodeCode39 } from './support/code39-decoder.js';
import { expectLegacyError, thrownBy } from './support/legacy-error.js';

type DriveEdit = (config: Record<string, unknown>) => void;
type Fit = 'f0' | 'f1' | 'f2';

/** L_E1: the 11 lines of E1, in the order of PDF_EFR. */
const L_E1 = [
  { label: 'EFR Community', value: 'Rabha' },
  { label: 'Ex-Agniveer', value: 'Yes' },
  { label: 'Agniveer Service (Years)', value: '4' },
  { label: 'NCC Certificate', value: 'B Certificate' },
  { label: 'Computer Knowledge', value: 'Yes' },
  { label: 'Driving Licence', value: 'Yes' },
  { label: 'Driving Licence No.', value: 'WB-TEST-0099' },
  { label: 'Driving Licence Valid To', value: '14/04/2031' },
  { label: 'Height (cm)', value: '168.5' },
  { label: 'Criminal Case', value: 'No' },
  { label: 'Village (Bengali)', value: 'কালচিনি' },
];

/** L_E2: the 10 lines of E2 (the line `Driving Licence No.` has the rule omit). */
const L_E2 = [
  { label: 'EFR Community', value: 'Rabha' },
  { label: 'Ex-Agniveer', value: 'No' },
  { label: 'Agniveer Service (Years)', value: 'Not Applicable' },
  { label: 'NCC Certificate', value: '' },
  { label: 'Computer Knowledge', value: 'No' },
  { label: 'Driving Licence', value: 'No' },
  { label: 'Driving Licence Valid To', value: 'Not Applicable' },
  { label: 'Height (cm)', value: '170.0' },
  { label: 'Criminal Case', value: 'No' },
  { label: 'Village (Bengali)', value: '' },
];

/** The 15 keys of the R1-76 drive rows (P12). */
const DRIVE_ROW_KEYS = [
  'ews_text',
  'service_text',
  'service_years',
  'service_months',
  'service_days',
  'msp_text',
  'msp_area',
  'msp_discipline',
  'msp_from',
  'msp_to',
  'exempted_text',
  'nco_registration_no',
  'employed_text',
  'organisation',
  'criminal_text',
] as const;

/** LM_F1 of main (plan Task 1). */
const LM_F1 = (
  JSON.parse(
    readFileSync(new URL('./golden/legacy-models-main.json', import.meta.url), 'utf8'),
  ) as { LM_F1: Record<string, unknown> }
).LM_F1;

function pdfOf(edit?: DriveEdit): PdfFacts {
  const pdf = efrDrive(edit).facts.pdf;
  if (pdf === undefined) throw new Error('no pdf block');
  return pdf;
}

function modelOf(
  candidate: LegacyCandidate,
  edit?: DriveEdit,
  editedAt?: Date,
): LegacyLinesApplicationDocumentModel {
  return legacyLinesDocumentModelOf(efrView(candidate, edit), {
    formTitle: efrDrive(edit).facts.formTitle?.en,
    checksumKey: K1,
    pdf: pdfOf(edit),
    ...(editedAt === undefined ? {} : { editedAt }),
  });
}

function linesTemplate() {
  const template = findTemplate('application_pdf', 'application_pdf_legacy', LIBRARY, {
    lines: true,
  });
  if (template === undefined) throw new Error('no lines template');
  return template;
}

function htmlOfModel(model: LegacyLinesApplicationDocumentModel, language: 'en' | 'bn' = 'en') {
  const images = seedImages();
  return applicationHtmlOf({
    template: linesTemplate(),
    language,
    model,
    images: { photo: images.photo.print, signature: images.signature.print },
  });
}

function htmlOf(candidate: LegacyCandidate, language: 'en' | 'bn' = 'en', edit?: DriveEdit) {
  return htmlOfModel(modelOf(candidate, edit), language);
}

/** The body of a full HTML document (without the CSS of the head). */
function bodyOf(html: string): string {
  return html.slice(html.indexOf('<body>'));
}

function count(text: string, part: string): number {
  return text.split(part).length - 1;
}

function decoded(bars: readonly { cls: string }[]): string {
  return decodeCode39(bars.map((bar) => bar.cls)).text;
}

/** The HTML text of a line. */
function lineHtml(pair: { label: string; value: string }): string {
  return `<p class="ln">${pair.label} : <b>${escapeHtml(pair.value)}</b></p>`;
}

/** Each part is in the text, each after the one before it. */
function expectInOrder(text: string, parts: readonly string[]): void {
  let from = 0;
  for (const part of parts) {
    const at = text.indexOf(part, from);
    expect(at, part).toBeGreaterThanOrEqual(0);
    from = at + part.length;
  }
}

const reverseLines: DriveEdit = (config) => {
  (config.pdf as { lines: unknown[] }).lines.reverse();
};

// A copy of the formula P11 (the literals of the plan, not the constants of the code). Lead
// decision of 2026-12-21: the code points of a row are the count of the widest letters (bold `ঞ`
// and `W`) in 1 row, and a line that does not fit 1 row gets 1 more row.
const ROW: Record<Fit, number> = { f0: 52, f1: 58, f2: 71 };

function points(text: string): number {
  return Array.from(text).length;
}

/** The rows of a line of n code points at c. */
function lineRows(n: number, c: Fit): number {
  return n <= ROW[c] ? 1 : Math.ceil(n / ROW[c]) + 1;
}

/** The height of page 2 of the model at the class, in 0.1 em (P11). */
function heightOf(model: LegacyLinesApplicationDocumentModel, c: Fit): number {
  const rows = (n: number) => Math.max(1, Math.ceil(n / ROW[c]));
  let height = 0;
  for (const row of model.education_rows) height += 13 * rows(3 * points(row.board)) + 5;
  for (const line of model.pdf_lines) {
    height += 13 * lineRows(points(line.label) + 3 + points(line.value), c) + 2;
  }
  for (const item of model.legacy_declarations) {
    height += 13 * rows(points(item.number) + 1 + points(item.text)) + 3;
  }
  return height + 13 * 2 * (rows(2 * points(model.name)) - 1);
}

/** The class of the formula with the limits of the code. */
function fitOf(model: LegacyLinesApplicationDocumentModel): Fit {
  if (heightOf(model, 'f0') <= PAGE_2_LINES_LIMITS.f0) return 'f0';
  if (heightOf(model, 'f1') <= PAGE_2_LINES_LIMITS.f1) return 'f1';
  return 'f2';
}

/** The largest value of a remarks field of DRV_LONG (maxLength 200). */
const REMARK_MAX = 200;

/**
 * A value of a remarks line so that the line `R : value` has exactly `rows` rows at c (1, or 3 and
 * more; 2 is not possible), or undefined when the value would be longer than REMARK_MAX.
 */
function remarkOf(rows: number, c: Fit): string | undefined {
  const n = rows === 1 ? ROW[c] : Math.min((rows - 1) * ROW[c], points('R : ') + REMARK_MAX);
  const value = 'WB-SECRET-VALUE-' + 'X'.repeat(n - points('R : ') - 16);
  return lineRows(points('R : ') + points(value), c) === rows ? value : undefined;
}

/**
 * A hand-made block: `short` lines of computer_knowledge (label A), then 1 line of remarks_i for
 * each entry of `longRows`.
 */
function pdfFor(short: number, longRows: readonly number[]): PdfFacts {
  const lines: PdfFacts['lines'] = Array.from({ length: short }, () => ({
    field: 'computer_knowledge',
    label: { en: 'A', bn: 'ক' },
    hidden: 'not_applicable' as const,
  }));
  longRows.forEach((_, index) => {
    lines.push({
      field: `remarks_${String(index + 1)}`,
      label: { en: 'R', bn: 'খ' },
      hidden: 'not_applicable',
    });
  });
  return { examinations: ['madhyamik'], lines };
}

/** E1 with the values of the remarks lines. */
function longCandidate(longRows: readonly number[], c: Fit): LegacyCandidate {
  const values: Record<string, string> = {};
  longRows.forEach((rows, index) => {
    const value = remarkOf(rows, c);
    if (value === undefined) throw new Error(`no value of ${String(rows)} rows`);
    values[`remarks_${String(index + 1)}`] = value;
  });
  return withValues(E1, values);
}

function fitModel(short: number, longRows: readonly number[], c: Fit) {
  return legacyLinesDocumentModelOf(efrView(longCandidate(longRows, c), longDriveEdit), {
    formTitle: FT_EFR,
    checksumKey: K1,
    pdf: pdfFor(short, longRows),
  });
}

/**
 * A count of short lines and the rows of the remarks lines (`minLong` lines or more, 14 at most)
 * that give the height `target` at c. The first such list, with the fewest remarks lines.
 */
function linesAt(target: number, c: Fit, minLong = 0): { short: number; longRows: number[] } {
  const base = heightOf(fitModel(0, [], c), c);
  const choices = [6, 5, 4, 3].filter((rows) => remarkOf(rows, c) !== undefined);
  let lists: number[][] = [[]];
  for (let count = 0; count <= 14; count += 1) {
    if (count >= minLong) {
      for (const longRows of lists) {
        const rest = longRows.reduce((sum, rows) => sum - (13 * rows + 2), target - base);
        if (rest >= 0 && rest % 15 === 0) return { short: rest / 15, longRows };
      }
    }
    // The lists of 1 more line, the rows in falling order (no list 2 times).
    lists = lists.flatMap((list) =>
      choices.filter((rows) => rows <= (list.at(-1) ?? Infinity)).map((rows) => [...list, rows]),
    );
  }
  throw new Error('no lines for the height');
}

describe('the legacy model with the lines of the drive file', () => {
  it('TC-R1-88-15 an EFR-like drive gives the lines of the block in order, with the fixed values', () => {
    const model = modelOf(E1);
    expect(model.pdf_lines).toEqual(L_E1);
    expect(model.form_title).toBe(FT_EFR);
    expect(model.name).toBe('BIKASH RABHA');
    expect(model.gender_text).toBe('Male');
    expect(model.category_text).toBe('ST');
    expect(model.date_of_birth).toBe('15/04/2003');
    for (const key of DRIVE_ROW_KEYS) expect(Object.hasOwn(model, key), key).toBe(false);
    const expected = Object.keys(LM_F1)
      .filter((key) => !(DRIVE_ROW_KEYS as readonly string[]).includes(key))
      .concat('pdf_lines', 'community_rows')
      .sort();
    expect(Object.keys(model).sort()).toEqual(expected);
  });

  it('TC-R1-88-16 the education table has only the chosen examination rows, in the order of the block', () => {
    const madhyamik = {
      examination: 'Madhyamik (Class X)',
      year: '2019',
      board: 'WBBSE',
      marks: '61.25 / B',
    };
    const e1 = modelOf(E1);
    expect(e1.education_rows).toEqual([madhyamik]);
    expect(e1.class_x_pass).toBe('Yes');
    const twoRows: DriveEdit = (config) => {
      (config.pdf as { examinations: string[] }).examinations = ['higher_secondary', 'madhyamik'];
    };
    expect(modelOf(E1, twoRows).education_rows).toEqual([
      { examination: 'Higher Secondary (10+2)', year: '', board: '', marks: '/' },
      madhyamik,
    ]);
    const noEducation: LegacyCandidate = { ...E2, profile: { ...E2.profile, education: [] } };
    const e2 = modelOf(noEducation);
    expect(e2.education_rows).toEqual([
      { examination: 'Madhyamik (Class X)', year: '2019', board: '', marks: '/' },
    ]);
    expect(e2.class_x_pass).toBe('Yes');
  });

  it('TC-R1-88-17 the fixed parts of the legacy layout print; the R1-76 drive rows do not', () => {
    const body = bodyOf(htmlOf(E1));
    expectInOrder(body, [
      'WEST BENGAL POLICE RECRUITMENT BOARD',
      FT_EFR,
      'Application Sl. No.',
      '<p>To</p>',
      'The Chairman',
      'Post applied for :',
      'Name in Full :',
      'Gender :',
      'Date of Birth :',
      'Category :',
      "Father's Name :",
      "Mother's Name :",
      'Marital Status :',
      'Husband Name :',
      'Mobile :',
      'Email :',
      'Complete Mailing Address',
      'Permanent Address',
      'Page 1 of 2',
      'Educational Qualification : Class X Pass :',
      'Name of Examination',
      'Year of Passing (YYYY)',
      'Name of the Board / Council / University',
      'Marks % / Grade',
      ...L_E1.map(lineHtml),
      'Able to Speak, Read &amp; Write :',
      'Religion :',
      'Declaration :',
      'Place :',
      'Date :',
      'Full signature of the candidate (only in Long Hand)',
      'Page 2 of 2',
    ]);
    for (const absent of [
      'EWS :',
      'Ex-ServiceMen/ HG in KP/ CV in KP',
      'Service Experience Details',
      'MSP :',
      'Your Community :',
      'Date From :',
      'Do you belong to exempted category?',
      'Employed in any Government Organisation',
      'Have you ever been subjected to a criminal investigation',
      'Higher Secondary (10+2)',
      'Graduation',
      // R1-151: E1 has no fee.
      'Application Fees',
      'Bank Charge',
      'Processing Charge',
      'Total Fees paid',
    ]) {
      expect(count(body, absent), absent).toBe(0);
    }
  });

  it('TC-R1-88-19 the PDF has the line of the EFR community and no row of the profile community (R1-141)', () => {
    const model = modelOf(E4);
    const community = t('en', 'profile.community.rajbansi');
    expect(model.pdf_lines.find((pair) => pair.label === 'EFR Community')?.value).toBe(
      'Koch/Rajbanshi',
    );
    expect(model.community).toBe(community);
    const body = bodyOf(htmlOfModel(model));
    expect(body).toContain('EFR Community : <b>Koch/Rajbanshi</b>');
    expect(body).not.toContain('Your Community');
    expect(body).not.toContain(escapeHtml(community));
  });

  it('TC-R1-88-23 the model of a candidate with stale values of hidden fields has no such value', () => {
    expect(modelOf(E2).pdf_lines).toEqual(L_E2);
    const e3 = modelOf(E3);
    const text = JSON.stringify(e3);
    for (const stale of ['WB-OLD-0001', '01/01/2030', '2030-01-01']) {
      expect(text.includes(stale), stale).toBe(false);
    }
    expect(e3.pdf_lines).toEqual(modelOf(E2).pdf_lines);
  });

  it('TC-R1-88-24 a visible field with no value prints the label, the colon and an empty value', () => {
    const model = modelOf(E2);
    const valueOf = (label: string) => model.pdf_lines.find((pair) => pair.label === label)?.value;
    expect(valueOf('NCC Certificate')).toBe('');
    expect(valueOf('Village (Bengali)')).toBe('');
    const body = bodyOf(htmlOfModel(model));
    expect(body).toContain('<p class="ln">NCC Certificate : <b></b></p>');
    expect(body).toContain('<p class="ln">Village (Bengali) : <b></b></p>');
    for (const absent of ['Not given', 'null', 'undefined']) {
      expect(count(body, absent), absent).toBe(0);
    }
    expect(count(body, 'Not Applicable')).toBe(2);
  });

  it('TC-R1-88-25 the HTML has the lines in the order of the block', () => {
    const model = modelOf(E1, reverseLines);
    const reversed = [...L_E1].reverse();
    expect(model.pdf_lines).toEqual(reversed);
    const body = bodyOf(htmlOfModel(model));
    const places = reversed.map((pair) => body.indexOf(`<p class="ln">${pair.label} : `));
    for (const [index, place] of places.entries()) {
      expect(place, reversed[index]?.label).toBeGreaterThanOrEqual(0);
      if (index > 0) expect(place).toBeGreaterThan(places[index - 1] ?? Infinity);
    }
  });

  it('TC-R1-88-26 the watermark, the barcodes and the checksum are the same with and without a pdf block', () => {
    const fourLines: DriveEdit = (config) => {
      config.pdf = {
        examinations: ['madhyamik'],
        lines: [
          ['ews', 'EWS'],
          ['service_group', 'Service Group'],
          ['msp', 'MSP'],
          ['criminal_case', 'Criminal Case'],
        ].map(([field, en]) => ({ field, label: { en, bn: 'বাংলা' } })),
      };
    };
    const pdf = legacyDrive(fourLines).facts.pdf;
    if (pdf === undefined) throw new Error('no pdf block');
    const a = legacyDocumentModelOf(legacyView(F1), { formTitle: FT1, checksumKey: K1 });
    const b = legacyLinesDocumentModelOf(legacyView(F1, fourLines), {
      formTitle: FT1,
      checksumKey: K1,
      pdf,
    });
    expect(b.watermark_tiles).toEqual(a.watermark_tiles);
    expect(b.watermark_tiles).toEqual(Array.from({ length: 48 }, () => ({ text: 'PC990731HN' })));
    expect(b.barcode_page_1).toEqual(a.barcode_page_1);
    expect(b.barcode_page_2).toEqual(a.barcode_page_2);
    expect(decoded(b.barcode_page_1)).toBe('*TV26000001FC990731A*');
    expect(decoded(b.barcode_page_2)).toBe('*TV26000001FC990731B*');
    expect(a.checksum).toBe(H2);
    expect(b.checksum).toBe(H2);

    const lines = modelOf(E1);
    const plain = legacyDocumentModelOf(efrView(E1), { formTitle: FT_EFR, checksumKey: K1 });
    for (const model of [lines, plain]) {
      expect(model.watermark_tiles).toEqual(
        Array.from({ length: 48 }, () => ({ text: 'BT030415NA' })),
      );
      expect(decoded(model.barcode_page_1)).toBe('*EF27000001MT030415A*');
      expect(decoded(model.barcode_page_2)).toBe('*EF27000001MT030415B*');
      expect(model.checksum).toBe(H4);
    }
  });

  it('TC-R1-88-27 the en and the bn HTML have the same English lines; no label.bn text prints', () => {
    const en = bodyOf(htmlOf(E1, 'en'));
    const bn = bodyOf(htmlOf(E1, 'bn'));
    expect(bn).toBe(en);
    for (const body of [en, bn]) {
      expect(body).toContain('EFR Community : <b>Rabha</b>');
      expect(count(body, 'Community (EFR)')).toBe(0);
      for (const entry of PDF_EFR.lines) {
        const text = (entry.label as { bn: string }).bn;
        expect(body.includes(text), text).toBe(false);
      }
    }
  });

  it('TC-R1-88-28 a label and a value with HTML or template characters are text', () => {
    const edit: DriveEdit = (config) => {
      const lines = (config.pdf as { lines: { label: { en: string } }[] }).lines;
      const set = (index: number, text: string) => {
        const entry = lines[index];
        if (entry !== undefined) entry.label.en = text;
      };
      set(0, '<b>EFR</b> & "Community"');
      set(1, '{{name}}');
      set(2, '{{#each watermark_tiles}}x{{/each}}');
      const rules = config.rules as { form: { fields: Record<string, unknown>[] } };
      const field = rules.form.fields.find((item) => item.id === 'driving_licence_no');
      if (field !== undefined) field.maxLength = 30;
    };
    const body = bodyOf(
      htmlOf(withValues(E1, { driving_licence_no: '<script>x</script>' }), 'en', edit),
    );
    expect(body).toContain('&lt;b&gt;EFR&lt;/b&gt; &amp; &quot;Community&quot; : <b>');
    expect(count(body, '{{name}} : <b>')).toBe(1);
    expect(count(body, '{{#each watermark_tiles}}x{{/each}} : <b>')).toBe(1);
    expect(body).toContain('&lt;script&gt;x&lt;/script&gt;');
    expect(body.match(/<script/g)).toBeNull();
    expect(count(body, '<b>EFR')).toBe(0);
    expect(count(body, 'BIKASH RABHA : <b>')).toBe(0);
    const template = linesTemplate();
    expect(checkTemplate({ kind: template.kind, ...template.texts.en })).toEqual([]);
  });

  it('TC-R1-88-29 the class of page 2 follows the height of the education rows, the lines and the declaration', () => {
    const cases: [number, Fit, Fit][] = [
      [PAGE_2_LINES_LIMITS.f0, 'f0', 'f0'],
      [PAGE_2_LINES_LIMITS.f0 + 1, 'f0', 'f1'],
      [PAGE_2_LINES_LIMITS.f1, 'f1', 'f1'],
      [PAGE_2_LINES_LIMITS.f1 + 1, 'f1', 'f2'],
      [PAGE_2_LINES_LIMITS.max, 'f2', 'f2'],
    ];
    for (const [target, c, expected] of cases) {
      const { short, longRows } = linesAt(target, c);
      const model = fitModel(short, longRows, c);
      const name = `${String(target)} at ${c}`;
      expect(heightOf(model, c), name).toBe(target);
      expect(model.fit_page_2, name).toBe(expected);
      expect(fitOf(model), name).toBe(expected);
    }

    const e1 = modelOf(E1);
    expect(e1.fit_page_2).toBe(fitOf(e1));
    const oneLine: DriveEdit = (config) => {
      const pdf = config.pdf as { lines: unknown[] };
      pdf.lines = pdf.lines.slice(0, 1);
    };
    const one = modelOf(E1, oneLine);
    expect(one.pdf_lines).toHaveLength(1);
    expect(one.fit_page_1).toBe(e1.fit_page_1);
    const allTrue = withValues(
      E1,
      Object.fromEntries(
        Array.from({ length: 20 }, (_, index) => [`t${String(index + 1).padStart(2, '0')}`, true]),
      ),
    );
    const max = modelOf(allTrue, maxDriveEdit(25, ['madhyamik']));
    expect(max.pdf_lines).toHaveLength(25);
    expect(max.fit_page_2).toBe(fitOf(max));
    expect(one.fit_page_2 <= max.fit_page_2).toBe(true);

    const f1 = legacyDocumentModelOf(legacyView(F1), { formTitle: FT1, checksumKey: K1 });
    expect(f1.fit_page_1).toBe(LM_F1.fit_page_1);
    expect(f1.fit_page_2).toBe(LM_F1.fit_page_2);
  });

  it('TC-R1-88-30 a page 2 that cannot hold the lines is refused with no value in the error', () => {
    const target = PAGE_2_LINES_LIMITS.max + 1;
    const { short, longRows } = linesAt(target, 'f2', 1);
    expect(longRows.length).toBeGreaterThan(0);
    const absent = ['WB-SECRET-VALUE', 'BIKASH', 'Remarks'];
    expectLegacyError(() => fitModel(short, longRows, 'f2'), 'legacy_layout_overflow', 'page2', [
      'WB-SECRET-VALUE',
      'BIKASH',
    ]);
    const error = thrownBy(() => fitModel(short, longRows, 'f2'));
    expect(isPermanentDocumentError(documentJobErrorOf(error))).toBe(true);
    const texts = [
      (error as Error).message,
      String(error),
      (error as Error).stack ?? '',
      JSON.stringify(error),
    ];
    for (const text of texts) {
      for (const value of absent) expect(text.includes(value), value).toBe(false);
    }
  });

  it('TC-R1-88-32 the model of an edit has the line Edited on and the new value', () => {
    const editedAt = new Date('2026-04-02T05:00:00.000Z');
    const edited = modelOf(withValues(E1, { computer_knowledge: false }), undefined, editedAt);
    expect(edited.edited).toEqual([{ text: '02 Apr 2026 10:30:00' }]);
    expect(edited.pdf_lines).toEqual(
      L_E1.map((pair) => (pair.label === 'Computer Knowledge' ? { ...pair, value: 'No' } : pair)),
    );
    expect(count(bodyOf(htmlOfModel(edited)), 'Edited on 02 Apr 2026 10:30:00')).toBe(2);

    const plain = modelOf(E1);
    expect(Object.hasOwn(plain, 'edited')).toBe(false);
    expect(plain.pdf_lines.find((pair) => pair.label === 'Computer Knowledge')?.value).toBe('Yes');
    expect(count(bodyOf(htmlOfModel(plain)), 'Edited on')).toBe(0);
  });

  it('a view that is not submitted is refused', () => {
    const view = efrView(E1);
    const options = { formTitle: FT_EFR, checksumKey: K1, pdf: pdfOf() };
    expect(() => legacyLinesDocumentModelOf({ ...view, state: 'draft' }, options)).toThrow(
      'view_not_submitted',
    );
    expect(() => legacyLinesDocumentModelOf({ ...view, place: null }, options)).toThrow(
      'view_not_submitted',
    );
  });
});
