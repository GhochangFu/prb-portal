// The PDF checks of the lines of the drive file (R1-88) with a real Chromium (the group e2e of
// CI, project chromium). The spec needs no service: it prints the HTML of the template
// application_pdf_legacy with the Chromium renderer and reads the PDF on the Node side
// (pdf-read.ts). The text checks drop the watermark items (a grey fill). The helpers are copies of
// legacy-render.spec.ts (R1-76; they are not exported).
import { readFileSync } from 'node:fs';
import { hostname } from 'node:os';
import { expect, test } from '@playwright/test';
import type { DraftView } from '@prb/application';
import {
  PAGE_2_LINES_LIMITS,
  applicationHtmlOf,
  createChromiumRenderer,
  findTemplate,
  legacyDocumentModelOf,
  legacyLinesDocumentModelOf,
  type LegacyLinesApplicationDocumentModel,
  type PdfRenderer,
} from '@prb/documents';
import {
  E1,
  E2,
  E3,
  E4,
  EMAX,
  EMAXB,
  F1,
  F2,
  FT1,
  FT_EFR,
  H2,
  H4,
  K1,
  MAX_LABEL,
  PDF_EFR,
  efrDrive,
  efrView,
  legacyDrive,
  legacyView,
  longDriveEdit,
  maxDriveEdit,
  seedImages,
  withValues,
  type LegacyCandidate,
} from '@prb/documents/test-support';
import type { PdfFacts } from '@prb/drives';
import { t } from '@prb/ui/text';
import { barcodesOf } from './code39-read';
import {
  isWatermark,
  pdfFonts,
  pdfGlyphIds,
  pdfImages,
  pdfPageItems,
  pdfRaw,
  pdfTextRuns,
  textLinesOf,
  type PdfRectItem,
  type PdfTextItem,
  type PdfTextLine,
} from './pdf-read';

type DriveEdit = (config: Record<string, unknown>) => void;
type Fit = 'f0' | 'f1' | 'f2';

const BENGALI = /[ঀ-৿]/;
/** The width and the height of an A4 page in points. */
const PAGE_WIDTH = 595;
const HALF = PAGE_WIDTH / 2;
/** The footer zone: 57 pt (20 mm) from the bottom. */
const FOOTER = 57;
const MM = 72 / 25.4;

let renderer: PdfRenderer;

test.beforeAll(() => {
  renderer = createChromiumRenderer({
    executablePath: process.env.PLAYWRIGHT_CHROMIUM_PATH || undefined,
  });
});

test.afterAll(async () => {
  await renderer.close();
});

function legacyHtmlOf(view: DraftView, language: 'en' | 'bn' = 'en'): string {
  const template = findTemplate('application_pdf', 'application_pdf_legacy');
  if (template === undefined) throw new Error('the legacy template is missing');
  const images = seedImages();
  return applicationHtmlOf({
    template,
    language,
    model: legacyDocumentModelOf(view, { formTitle: FT1, checksumKey: K1 }),
    images: { photo: images.photo.print, signature: images.signature.print },
  });
}

// The PDF of each candidate is made 1 time for the spec.
const made = new Map<LegacyCandidate, Promise<Uint8Array>>();

function pdfOf(candidate: LegacyCandidate): Promise<Uint8Array> {
  let pdf = made.get(candidate);
  if (pdf === undefined) {
    pdf = renderer.render(legacyHtmlOf(legacyView(candidate)));
    made.set(candidate, pdf);
  }
  return pdf;
}

interface Page {
  texts: PdfTextItem[];
  rects: PdfRectItem[];
  images: ReturnType<typeof pdfPageItems>[number]['images'];
  /** The text lines without the watermark, from top to bottom. */
  lines: PdfTextLine[];
}

function pagesOf(pdf: Uint8Array): Page[] {
  return pdfPageItems(pdf).map((page) => ({
    ...page,
    lines: textLinesOf(page.texts, isWatermark),
  }));
}

function linesText(page: Page): string[] {
  return page.lines.map((line) => line.text);
}

/** The golden file of a PDF of main (plan Task 1): JSON text, not PDF. */
interface Golden {
  pageCount: number;
  pages: string[];
  images: { width: number; height: number }[];
  fonts: string[];
}

/** The font names of the PDF without the 6-letter subset prefix, sorted. */
async function fontNamesOf(pdf: Uint8Array): Promise<string[]> {
  return [
    ...new Set((await pdfFonts(pdf)).map((font) => font.name.replace(/^[A-Z]{6}\+/, ''))),
  ].sort();
}

/** The 2 rows of the 4 fee lines in the golden files of main. */
const GOLDEN_FEES =
  'Application Fees : Rs. 0.00 Bank Charge : Rs. 0.00\nProcessing Charge : Rs. 0.00 Total Fees paid : Rs. 0.00\n';

test('TC-R1-88-43 the PDF of a drive with no pdf block is the PDF of main', async () => {
  for (const [candidate, file] of [
    [F1, 'legacy-f1-en.json'],
    [F2, 'legacy-f2-en.json'],
  ] as const) {
    const golden = JSON.parse(
      readFileSync(new URL(`./golden/${file}`, import.meta.url), 'utf8'),
    ) as Golden;
    const pdf = await pdfOf(candidate);
    const pages = pagesOf(pdf);
    expect(pages.length, file).toBe(golden.pageCount);
    expect(
      pages.map((page) => linesText(page).join('\n')),
      file,
      // R1-151: F1 and F2 have no fee, so the 2 rows of the fee lines are not in the PDF.
    ).toEqual(golden.pages.map((page) => page.replace(GOLDEN_FEES, '')));
    expect(golden.pages.join('\n'), file).toContain(GOLDEN_FEES);
    expect(await pdfImages(pdf), file).toEqual(golden.images);
    expect(await fontNamesOf(pdf), file).toEqual(golden.fonts);
  }
});

// ---- The lines of the drive file (R1-88, plan Task 8) ----

/** The template of version 3 (the model legacy_lines). */
function linesTemplate() {
  const template = findTemplate('application_pdf', 'application_pdf_legacy', undefined, {
    lines: true,
  });
  if (template === undefined) throw new Error('the lines template is missing');
  return template;
}

/** The model of the lines for a view and a pdf block. */
function linesModelOf(
  view: DraftView,
  pdf: PdfFacts,
  formTitle: string,
): LegacyLinesApplicationDocumentModel {
  return legacyLinesDocumentModelOf(view, { formTitle, checksumKey: K1, pdf });
}

function linesHtmlOfModel(
  model: LegacyLinesApplicationDocumentModel,
  language: 'en' | 'bn' = 'en',
): string {
  const images = seedImages();
  return applicationHtmlOf({
    template: linesTemplate(),
    language,
    model,
    images: { photo: images.photo.print, signature: images.signature.print },
  });
}

function pdfBlockOf(edit?: DriveEdit): PdfFacts {
  const pdf = efrDrive(edit).facts.pdf;
  if (pdf === undefined) throw new Error('no pdf block');
  return pdf;
}

/** The model of the candidate on DRV_EFR (with `edit`). */
function efrModelOf(candidate: LegacyCandidate, edit?: DriveEdit) {
  return linesModelOf(efrView(candidate, edit), pdfBlockOf(edit), FT_EFR);
}

/** The HTML of version 3 for the candidate on DRV_EFR (with `edit`). */
function linesHtmlOf(
  candidate: LegacyCandidate,
  edit?: DriveEdit,
  language: 'en' | 'bn' = 'en',
): string {
  return linesHtmlOfModel(efrModelOf(candidate, edit), language);
}

// The PDF of each candidate on DRV_EFR (no other edit) is made 1 time for the spec.
const madeLines = new Map<LegacyCandidate, Promise<Uint8Array>>();

function linesPdfOf(candidate: LegacyCandidate): Promise<Uint8Array> {
  let pdf = madeLines.get(candidate);
  if (pdf === undefined) {
    pdf = renderer.render(linesHtmlOf(candidate));
    madeLines.set(candidate, pdf);
  }
  return pdf;
}

/** L_E1: the 11 lines of E1, in the order of PDF_EFR. */
const L_E1 = [
  ['EFR Community', 'Rabha'],
  ['Ex-Agniveer', 'Yes'],
  ['Agniveer Service (Years)', '4'],
  ['NCC Certificate', 'B Certificate'],
  ['Computer Knowledge', 'Yes'],
  ['Driving Licence', 'Yes'],
  ['Driving Licence No.', 'WB-TEST-0099'],
  ['Driving Licence Valid To', '14/04/2031'],
  ['Height (cm)', '168.5'],
  ['Criminal Case', 'No'],
  ['Village (Bengali)', 'কালচিনি'],
] as const;

/** L_E2: the 10 lines of E2 (the line `Driving Licence No.` has the rule omit). */
const L_E2 = [
  ['EFR Community', 'Rabha'],
  ['Ex-Agniveer', 'No'],
  ['Agniveer Service (Years)', 'Not Applicable'],
  ['NCC Certificate', ''],
  ['Computer Knowledge', 'No'],
  ['Driving Licence', 'No'],
  ['Driving Licence Valid To', 'Not Applicable'],
  ['Height (cm)', '170.0'],
  ['Criminal Case', 'No'],
  ['Village (Bengali)', ''],
] as const;

/** The text of a line: `label : value`, or `label :` for an empty value. */
function lineText(label: string, value: string): string {
  return value === '' ? `${label} :` : `${label} : ${value}`;
}

/**
 * The texts that are not found in this order. Without `wrap`, each text is on 1 line; with
 * `wrap`, a space of a text can also be a line break. (A copy of legacy-render.spec.ts.)
 */
function missingInOrder(lines: readonly string[], texts: readonly string[], wrap: boolean) {
  const joined = lines.join('\n');
  // A line break is 1 character, the same as a space: the indexes do not change.
  const haystack = wrap ? joined.replaceAll('\n', ' ') : joined;
  const missing: string[] = [];
  let from = 0;
  for (const text of texts) {
    const at = haystack.indexOf(text, from);
    if (at === -1) missing.push(text);
    else from = at + text.length;
  }
  return missing;
}

interface Found {
  line: PdfTextLine;
  items: PdfTextItem[];
  /** The start of the first item and the end of the last item. */
  x: number;
  end: number;
  y: number;
  size: number;
}

/** Each place of the text on the lines of the page. (A copy of legacy-render.spec.ts.) */
function findAll(page: Page, text: string): Found[] {
  const found: Found[] = [];
  for (const line of page.lines) {
    let at = line.text.indexOf(text);
    while (at !== -1) {
      const end = at + text.length;
      const items = line.items
        .filter((entry) => entry.at < end && entry.at + entry.item.text.length > at)
        .map((entry) => entry.item);
      found.push({
        line,
        items,
        x: Math.min(...items.map((item) => item.x)),
        end: Math.max(...items.map((item) => item.x + item.width)),
        y: line.y,
        size: Math.max(...items.map((item) => item.size)),
      });
      at = line.text.indexOf(text, end);
    }
  }
  return found;
}

function findOne(page: Page, text: string): Found {
  const found = findAll(page, text);
  expect(found, text).toHaveLength(1);
  return found[0] as Found;
}

function count(text: string, part: string): number {
  return text.split(part).length - 1;
}

/** Byte-equal in UTF-8: no normalization. */
function hasBytes(text: string, value: string): boolean {
  return Buffer.from(text, 'utf8').includes(Buffer.from(value, 'utf8'));
}

function noSpace(text: string): string {
  return text.replace(/\s+/g, '');
}

/** The text of the page without the watermark and without spaces. */
function pageNoSpace(page: Page): string {
  return noSpace(linesText(page).join(''));
}

/** The text without spaces of the items of the page that start from x `left` to x `right`. */
function columnNoSpace(page: Page, left: number, right: number): string {
  const lines = textLinesOf(
    page.texts,
    (item) => isWatermark(item) || item.x < left - 0.5 || item.x >= right - 0.5,
  );
  return noSpace(lines.map((line) => line.text).join(''));
}

function isBold(item: PdfTextItem): boolean {
  return item.font.includes('Bold');
}

/** The declaration texts of the default set constable2024_v2 for a candidate with no criminal case. */
function declarationTexts(): string[] {
  return [
    t('en', 'declaration.constable2024_v2.a'),
    t('en', 'declaration.constable2024_v2.b'),
    t('en', 'declaration.constable2024_v2.c'),
    t('en', 'declaration.constable2024_v2.d.no'),
    t('en', 'declaration.constable2024_v2.e'),
  ];
}

/**
 * The free room in mm from the bottom of the lowest text line of the page that is not a footer
 * line (and not a watermark piece) to the top of the footer line `Page n of 2`. The bottom of a
 * text line is its baseline less a descent of 0.25 of its font size.
 */
function freeBelow(page: Page, mark = 'Page 2 of 2'): number {
  const footer = findOne(page, mark);
  const content = page.lines.filter((line) => line.y > footer.y + 1);
  expect(content.length).toBeGreaterThan(0);
  const bottom = Math.min(
    ...content.map((line) => line.y - 0.25 * Math.max(...line.items.map((e) => e.item.size))),
  );
  return (bottom - (footer.y + footer.size)) / MM;
}

/** Each text item that is not a watermark item is inside a margin of 8 mm. */
function outsideMargin(pages: readonly Page[]): string[] {
  return pages
    .flatMap((page) => page.texts)
    .filter((item) => !isWatermark(item))
    .filter(
      (item) => item.x < 22 || item.x + item.width > 573 || item.y < 20 || item.y + item.size > 822,
    )
    .map((item) => `${item.text} ${String(item.x)} ${String(item.y)}`);
}

/** The values (Bengali runs, fonts, glyphs) of TC-R1-76-50 for a PDF with Bengali text. */
async function expectBengaliFonts(pdf: Uint8Array): Promise<void> {
  const runs = pdfTextRuns(pdf).filter((run) => BENGALI.test(run.text));
  expect(runs.length).toBeGreaterThan(0);
  for (const run of runs) expect(run.font).toContain('NotoSansBengali');
  expect(pdfGlyphIds(pdf).filter((glyph) => glyph === '0000')).toEqual([]);
  const fonts = await pdfFonts(pdf);
  expect(fonts.some((font) => font.name.includes('NotoSansBengali'))).toBe(true);
  for (const font of fonts) expect(font.embedded, font.name).toBe(true);
}

/** The label items have the normal font and the value items the bold font (TC-R1-76-40). */
function expectLabelNormalValueBold(page: Page, label: string, value: string): void {
  const labelItems = findAll(page, `${label} : `)[0]?.items ?? [];
  const valueItems = findAll(page, `${label} : ${value}`)[0]?.items.slice(labelItems.length) ?? [];
  const labelGlyphs = labelItems.filter((item) => item.text.trim() !== '');
  const valueGlyphs = valueItems.filter((item) => item.text.trim() !== '');
  expect(labelGlyphs.length, label).toBeGreaterThan(0);
  expect(valueGlyphs.length, value).toBeGreaterThan(0);
  for (const item of labelGlyphs) {
    expect(item.font, label).toContain('PublicSans');
    expect(isBold(item), label).toBe(false);
  }
  for (const item of valueGlyphs) {
    // A Bengali value is drawn with Noto Sans Bengali (TC-R1-88-47); its weight is checked there.
    if (!BENGALI.test(item.text)) expect(item.font, value).toContain('PublicSans');
    expect(isBold(item), value).toBe(true);
  }
}

test('TC-R1-88-41 an EFR-like drive prints only Madhyamik and the EFR lines in the given order', async () => {
  const pages = pagesOf(await linesPdfOf(E1));
  expect(pages).toHaveLength(2);
  const [one, two] = pages;
  if (one === undefined || two === undefined) throw new Error('2 pages');
  const lines = linesText(two);
  expect(
    missingInOrder(
      lines,
      [
        'Educational Qualification : Class X Pass : Yes',
        'Name of Examination',
        'Year of Passing (YYYY)',
        'Name of the Board / Council / University',
        'Marks % / Grade',
        'Madhyamik (Class X) 2019 WBBSE 61.25 / B',
        ...L_E1.map(([label, value]) => lineText(label, value)),
        'Able to Speak, Read & Write :',
      ],
      true,
    ),
  ).toEqual([]);
  // Each line starts a new text line.
  for (const [label] of L_E1) {
    expect(
      lines.some((line) => line.startsWith(`${label} : `)),
      label,
    ).toBe(true);
  }
  const text2 = lines.join('\n');
  for (const part of ['Higher Secondary (10+2)', 'Graduation', 'Post Graduation']) {
    expect(text2, part).not.toContain(part);
  }
  const text1 = linesText(one).join('\n');
  for (const part of ['EWS :', 'Ex-ServiceMen', 'MSP :']) {
    expect(text1, part).not.toContain(part);
  }
  for (const [label, value] of L_E1) expectLabelNormalValueBold(two, label, value);
});

test('TC-R1-88-42 a hidden field prints Not Applicable or no line; an empty value prints nothing after the colon', async () => {
  for (const candidate of [E2, E3]) {
    const pages = pagesOf(await linesPdfOf(candidate));
    expect(pages, candidate.applicationNo).toHaveLength(2);
    const [, two] = pages;
    if (two === undefined) throw new Error('2 pages');
    const lines = linesText(two);
    expect(
      missingInOrder(
        lines,
        L_E2.map(([label, value]) => lineText(label, value)),
        true,
      ),
      candidate.applicationNo,
    ).toEqual([]);
    for (const label of ['NCC Certificate', 'Village (Bengali)']) {
      expect(
        lines.filter((line) => line.startsWith(`${label} :`)),
        label,
      ).toEqual([`${label} :`]);
    }
    const all = pages.flatMap((page) => linesText(page)).join('\n');
    for (const part of ['Driving Licence No.', 'undefined', 'null', 'Not given']) {
      expect(all, part).not.toContain(part);
    }
    if (candidate === E3) {
      for (const part of ['WB-OLD-0001', '01/01/2030']) expect(all, part).not.toContain(part);
    }
  }
});

/** The block of TC-R1-88-26: 4 R1-76 fields as lines, 1 examination row. */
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

/** The fixed marks of a PDF: barcodes, watermark, checksums, images and page numbers. */
interface Marks {
  barcodes: { text: string; x: number; y: number; width: number }[];
  checksums: { x: number; y: number }[][];
}

function expectFixedMarks(
  pdf: Uint8Array,
  codes: readonly [string, string],
  watermark: string,
  checksum: string,
): Marks {
  const pages = pagesOf(pdf);
  expect(pages).toHaveLength(2);
  const marks: Marks = { barcodes: [], checksums: [] };
  for (const [index, page] of pages.entries()) {
    const found = barcodesOf(page.rects);
    expect(found.map((code) => code.text)).toEqual([codes[index]]);
    const code = found[0];
    if (code === undefined) throw new Error('1 barcode');
    marks.barcodes.push({ text: code.text, x: code.x, y: code.y, width: code.width });

    const tiles = textLinesOf(page.texts, (item) => !isWatermark(item))
      .map((line) => count(line.text, watermark))
      .reduce((sum, value) => sum + value, 0);
    expect(tiles).toBeGreaterThanOrEqual(6);
    // 1 expect for all the parts: an expect for each part took most of the time of the test.
    const fills = page.texts.filter((entry) => isWatermark(entry)).flatMap((item) => item.fill);
    expect(fills.filter((part) => !(part >= 0.75 && part <= 0.95))).toEqual([]);

    const sums = findAll(page, checksum);
    expect(sums).toHaveLength(2);
    marks.checksums.push(sums.map((sum) => ({ x: sum.x, y: sum.y })));

    const mark = `Page ${String(index + 1)} of 2`;
    const number = findOne(page, mark);
    expect(number.x, mark).toBeGreaterThan(HALF);
    expect(number.y, mark).toBeLessThan(FOOTER);
  }
  const [one, two] = pages;
  expect(one?.images.map((image) => [image.widthPx, image.heightPx])).toEqual([[138, 177]]);
  expect(two?.images.map((image) => [image.widthPx, image.heightPx])).toEqual([[350, 90]]);
  return marks;
}

function expectSameMarks(a: Marks, b: Marks): void {
  for (const [index, code] of a.barcodes.entries()) {
    const other = b.barcodes[index];
    if (other === undefined) throw new Error('the same count of barcodes');
    expect(other.text).toBe(code.text);
    expect(Math.abs(other.x - code.x)).toBeLessThanOrEqual(1);
    expect(Math.abs(other.y - code.y)).toBeLessThanOrEqual(1);
    expect(Math.abs(other.width - code.width)).toBeLessThanOrEqual(1);
  }
  for (const [page, sums] of a.checksums.entries()) {
    for (const [index, sum] of sums.entries()) {
      const other = b.checksums[page]?.[index];
      if (other === undefined) throw new Error('the same count of checksums');
      expect(Math.abs(other.x - sum.x)).toBeLessThanOrEqual(1);
      expect(Math.abs(other.y - sum.y)).toBeLessThanOrEqual(1);
    }
  }
}

test('TC-R1-88-44 the barcode, the watermark, the checksum, the images and the page numbers do not change with a pdf block', async () => {
  const fourPdf = legacyDrive(fourLines).facts.pdf;
  if (fourPdf === undefined) throw new Error('no pdf block');
  const f1Codes = ['*TV26000001FC990731A*', '*TV26000001FC990731B*'] as const;
  const plainF1 = expectFixedMarks(await pdfOf(F1), f1Codes, 'PC990731HN', H2);
  const blockF1 = expectFixedMarks(
    await renderer.render(linesHtmlOfModel(linesModelOf(legacyView(F1, fourLines), fourPdf, FT1))),
    f1Codes,
    'PC990731HN',
    H2,
  );
  expectSameMarks(plainF1, blockF1);

  const e1Codes = ['*EF27000001MT030415A*', '*EF27000001MT030415B*'] as const;
  const blockE1 = expectFixedMarks(await linesPdfOf(E1), e1Codes, 'BT030415NA', H4);
  const plainE1 = expectFixedMarks(
    await renderer.render(legacyHtmlOf(efrView(E1))),
    e1Codes,
    'BT030415NA',
    H4,
  );
  expectSameMarks(plainE1, blockE1);
});

test('TC-R1-88-45 the longest allowed lists keep 2 pages and cut no text', async () => {
  // The longest lists of the rule 25 - 7 * (examinations - 1), labels of 50 code points.
  const all = ['madhyamik', 'higher_secondary', 'graduation', 'post_graduation'];
  const lists: [number, readonly string[]][] = [
    [25, all.slice(0, 1)],
    [18, all.slice(0, 2)],
    [11, all.slice(0, 3)],
    [4, all],
  ];
  const names: Record<string, string> = {
    madhyamik: 'Madhyamik (Class X)',
    higher_secondary: 'Higher Secondary (10+2)',
    graduation: 'Graduation',
    post_graduation: 'Post Graduation',
  };
  for (const [count, examinations] of lists) {
    const edit = maxDriveEdit(count, examinations);
    // R1-151: a fee applies, so page 2 has the 4 fee lines also (the highest page 2).
    for (const [label, candidate] of [
      ['EMAX', { ...EMAX, paymentState: 'paid' }],
      ['EMAXB', { ...EMAXB, paymentState: 'paid' }],
    ] as const) {
      const name = `${String(count)} lines, ${label}`;
      const model = efrModelOf(candidate, edit);
      expect(model.fit_page_2, name).toBe('f2');
      expect(model.pdf_lines, name).toHaveLength(count);
      const pdf = await renderer.render(linesHtmlOfModel(model));
      const pages = pagesOf(pdf);
      expect(pages, name).toHaveLength(2);
      const [one, two] = pages;
      if (one === undefined || two === undefined) throw new Error('2 pages');

      // Each label is complete and in order (a label may wrap on a space).
      expect(
        missingInOrder(
          linesText(two),
          model.pdf_lines.map((line) => lineText(MAX_LABEL.en, line.value)),
          true,
        ),
        name,
      ).toEqual([]);
      // The chosen education rows, in order, and each full board in its column.
      expect(
        missingInOrder(
          linesText(two),
          examinations.map((level) => names[level] ?? level),
          true,
        ),
        name,
      ).toEqual([]);
      const text2 = linesText(two).join('\n');
      for (const level of Object.keys(names).filter((key) => !examinations.includes(key))) {
        expect(text2, `${name} ${level}`).not.toContain(names[level] ?? level);
      }
      const boards = columnNoSpace(
        two,
        findOne(two, 'Name of the Board / Council / University').x,
        findOne(two, 'Marks % / Grade').x,
      );
      for (const row of candidate.profile.education.filter((item) =>
        examinations.includes(item.level),
      )) {
        expect(boards, name).toContain(noSpace(row.board));
      }
      const all2 = pageNoSpace(two);
      for (const [index, text] of declarationTexts().entries()) {
        expect(all2, name).toContain(
          noSpace(`(${['i', 'ii', 'iii', 'iv', 'v'][index] ?? ''}) ${text}`),
        );
      }
      expect(two.images, name).toHaveLength(1);
      expect(findAll(two, 'Page 2 of 2'), name).toHaveLength(1);
      const free = freeBelow(two);
      test
        .info()
        .annotations.push({ type: 'freeBelow', description: `${name}: ${free.toFixed(2)} mm` });
      expect(free, name).toBeGreaterThanOrEqual(3);
      expect(outsideMargin(pages), name).toEqual([]);
      if (label === 'EMAXB') {
        const runs = pdfTextRuns(pdf).filter((run) => BENGALI.test(run.text));
        expect(runs.length).toBeGreaterThan(0);
        for (const run of runs) expect(run.font).toContain('NotoSansBengali');
        expect(pdfGlyphIds(pdf).filter((glyph) => glyph === '0000')).toEqual([]);
      }
      expect(freeBelow(one, 'Page 1 of 2'), name).toBeGreaterThanOrEqual(0);
    }
  }
});

// The height of page 2 of P11 in 0.1 em (a copy of the formula with the literals of the plan and of
// the lead decision of 2026-12-21, as heightOf of lines-model.unit.test.ts).
const ROW: Record<Fit, number> = { f0: 52, f1: 58, f2: 71 };

function points(text: string): number {
  return Array.from(text).length;
}

function lineRows(n: number, c: Fit): number {
  return n <= ROW[c] ? 1 : Math.ceil(n / ROW[c]) + 1;
}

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

/** The largest value of a remarks field of DRV_LONG (maxLength 200), and the count of fields. */
const REMARK_MAX = 200;
const REMARKS = 14;

/**
 * A value of `letter` so that the line `R : value` has exactly `rows` rows at c (1, or 3 and more),
 * or undefined when it would be longer than REMARK_MAX.
 */
function remarkOf(rows: number, c: Fit, letter: string): string | undefined {
  const n = rows === 1 ? ROW[c] : Math.min((rows - 1) * ROW[c], points('R : ') + REMARK_MAX);
  const value = letter.repeat(n - points('R : '));
  return lineRows(n, c) === rows ? value : undefined;
}

/**
 * The hand-made block of TC-R1-88-46 (the helpers of TC-R1-88-29): `short` lines of
 * computer_knowledge (label A), then 1 line of remarks_i for each value of `remarks`.
 */
function fitCase(short: number, remarks: readonly string[]) {
  const lines: PdfFacts['lines'] = Array.from({ length: short }, () => ({
    field: 'computer_knowledge',
    label: { en: 'A', bn: 'ক' },
    hidden: 'not_applicable' as const,
  }));
  const values: Record<string, string> = {};
  remarks.forEach((value, index) => {
    const field = `remarks_${String(index + 1)}`;
    lines.push({ field, label: { en: 'R', bn: 'খ' }, hidden: 'not_applicable' });
    values[field] = value;
  });
  return linesModelOf(
    // R1-151: a fee applies, so page 2 has the 4 fee lines also (the limits count them).
    efrView({ ...withValues(E1, values), paymentState: 'paid' }, longDriveEdit),
    { examinations: ['madhyamik'], lines },
    FT_EFR,
  );
}

/**
 * The remarks values and the count of short lines that give the height `target` at c. `widest`:
 * as many remarks lines of 200 letters `letter` as possible; else as few remarks lines as possible.
 */
function caseAt(
  target: number,
  c: Fit,
  letter: string,
  widest: boolean,
): { short: number; remarks: string[] } {
  const base = heightOf(fitCase(0, []), c);
  const full = letter.repeat(REMARK_MAX);
  const counts = Array.from({ length: REMARKS }, (_, index) => index);
  if (widest) counts.reverse();
  const others: string[][] = [[]];
  for (const first of [1, 3, 4, 5, 6]) {
    for (const second of [0, 1, 3, 4, 5, 6]) {
      const values = [first, second]
        .filter((rows) => rows > 0)
        .map((rows) => remarkOf(rows, c, letter));
      if (values.every((value) => value !== undefined)) others.push(values);
    }
  }
  const heightOfLine = (value: string) => 13 * lineRows(points('R : ') + points(value), c) + 2;
  for (const count of counts) {
    for (const extra of others) {
      if (count + extra.length > REMARKS) continue;
      const remarks = [...Array<string>(count).fill(full), ...extra];
      const rest = remarks.reduce((sum, value) => sum - heightOfLine(value), target - base);
      if (rest >= 0 && rest % 15 === 0) return { short: rest / 15, remarks };
    }
  }
  throw new Error('no case for the height');
}

test('TC-R1-88-46 a page 2 at each limit of the fit rule keeps its text above the footer', async () => {
  const limits: [Fit, number][] = [
    ['f0', PAGE_2_LINES_LIMITS.f0],
    ['f1', PAGE_2_LINES_LIMITS.f1],
    ['f2', PAGE_2_LINES_LIMITS.max],
  ];
  for (const [c, target] of limits) {
    for (const [kind, letter, widest] of [
      ['short lines', 'X', false],
      ['all W', 'W', true],
      ['all ঞ', 'ঞ', true],
    ] as const) {
      const { short, remarks } = caseAt(target, c, letter, widest);
      const name = `${c} ${kind}`;
      const model = fitCase(short, remarks);
      expect(heightOf(model, c), name).toBe(target);
      expect(model.fit_page_2, name).toBe(c);
      const pdf = await renderer.render(linesHtmlOfModel(model));
      const pages = pagesOf(pdf);
      expect(pages, name).toHaveLength(2);
      const [, two] = pages;
      if (two === undefined) throw new Error('2 pages');
      const free = freeBelow(two);
      test.info().annotations.push({
        type: 'freeBelow',
        description: `${name}: ${String(short)} short lines, ${String(remarks.length)} remarks lines, freeBelow ${free.toFixed(2)} mm`,
      });
      expect(free, name).toBeGreaterThanOrEqual(3);
      expect(
        findAll(two, 'Full signature of the candidate (only in Long Hand)'),
        name,
      ).toHaveLength(1);
      // No text is cut: each full value is in the text of page 2.
      const text2 = pageNoSpace(two);
      for (const value of new Set(remarks)) {
        const expected = remarks.filter((item) => item === value).length;
        expect(count(text2, noSpace(`R : ${value}`)), name).toBeGreaterThanOrEqual(expected);
      }
    }
  }
});

test('TC-R1-88-47 Bengali values of a line print with the Bengali font', async () => {
  const variant = 'জ\u09dfগাঁ';
  const pdfs = [
    await linesPdfOf(E1),
    await renderer.render(linesHtmlOf(withValues(E1, { village_bn: variant }))),
    await linesPdfOf(E4),
  ];
  const texts = pdfs.map((pdf) =>
    pagesOf(pdf)
      .flatMap((page) => linesText(page))
      .join('\n'),
  );
  expect(hasBytes(texts[0] ?? '', 'Village (Bengali) : কালচিনি')).toBe(true);
  expect(hasBytes(texts[1] ?? '', `Village (Bengali) : ${variant}`)).toBe(true);
  expect(texts[2]).toContain('EFR Community : Koch/Rajbanshi');
  for (const pdf of pdfs) await expectBengaliFonts(pdf);
  for (const text of texts) {
    for (const entry of PDF_EFR.lines) {
      const bn = (entry.label as { bn: string }).bn;
      expect(text.includes(bn), bn).toBe(false);
    }
  }
});

test('TC-R1-88-48 HTML and template characters of a label or a value are text in the PDF', async () => {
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
  const pdf = await renderer.render(
    linesHtmlOf(withValues(E1, { driving_licence_no: '<script>x</script>' }), edit),
  );
  const pages = pagesOf(pdf);
  expect(pages).toHaveLength(2);
  const text = pages.flatMap((page) => linesText(page)).join('\n');
  expect(text).toContain('<b>EFR</b> & "Community" :');
  expect(text).toContain('{{name}} :');
  expect(text).toContain('{{#each watermark_tiles}}x{{/each}} :');
  expect(text).toContain('<script>x</script>');
  const [, two] = pages;
  if (two === undefined) throw new Error('2 pages');
  const label = findOne(two, '<b>EFR</b>').items.filter((item) => item.text.trim() !== '');
  expect(label.length).toBeGreaterThan(0);
  for (const item of label) expect(isBold(item), item.text).toBe(false);
});

test('TC-R1-88-49 the PDF with the lines has no key, no script and no link', async () => {
  const raw = pdfRaw(await linesPdfOf(E1));
  for (const value of [
    K1,
    'fake-application-pdf',
    '/JavaScript',
    '/JS',
    '/Launch',
    '/URI',
    '/SubmitForm',
    '/EmbeddedFile',
    '/RichMedia',
    '/OpenAction',
    'http://',
    'https://',
    'documents/',
    'print/',
    'files/',
    'X-Amz-',
  ]) {
    expect(raw.includes(value), value).toBe(false);
  }
  // 1 literal pattern for each key (no RegExp from a value: Semgrep detect-non-literal-regexp).
  const INFO_PATTERNS = {
    Title: /\/Title\s*\(((?:\\.|[^\\)])*)\)/,
    Producer: /\/Producer\s*\(((?:\\.|[^\\)])*)\)/,
    Creator: /\/Creator\s*\(((?:\\.|[^\\)])*)\)/,
  } as const;
  const info = (key: keyof typeof INFO_PATTERNS): string => INFO_PATTERNS[key].exec(raw)?.[1] ?? '';
  expect(info('Title')).toBe('Application form');
  expect(info('Title').includes('BIKASH')).toBe(false);
  for (const key of ['Producer', 'Creator'] as const) {
    for (const part of ['/tmp', '/app', '/home', hostname()]) {
      expect(info(key).includes(part), `${key} has ${part}`).toBe(false);
    }
  }
});
