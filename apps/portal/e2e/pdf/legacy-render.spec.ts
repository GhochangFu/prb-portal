// The PDF checks of the legacy layout of R1-76 with a real Chromium (the group e2e of CI, project
// chromium). The spec needs no service: it prints the HTML of the template application_pdf_legacy
// with the Chromium renderer and reads the PDF on the Node side (pdf-read.ts, code39-read.ts).
// The text checks drop the watermark items (a grey fill).
import { readFileSync } from 'node:fs';
import { hostname } from 'node:os';
import { expect, test } from '@playwright/test';
import type { DraftView } from '@prb/application';
import {
  applicationHtmlOf,
  createChromiumRenderer,
  documentModelOf,
  findTemplate,
  legacyDocumentModelOf,
  type PdfRenderer,
} from '@prb/documents';
import {
  F1,
  F2,
  F3,
  F4,
  F4B,
  FT1,
  H2,
  H3,
  K1,
  legacyView,
  seedImages,
  viewA1,
  viewA10,
  type LegacyCandidate,
} from '@prb/documents/test-support';
import { J } from '@prb/files/test-support';
import { t } from '@prb/ui/text';
import { barcodesOf } from './code39-read';
import {
  isWatermark,
  pdfFonts,
  pdfGlyphIds,
  pdfImages,
  pdfPageItems,
  pdfPages,
  pdfRaw,
  pdfText,
  pdfTextRuns,
  textLinesOf,
  type PdfRectItem,
  type PdfTextItem,
  type PdfTextLine,
} from './pdf-read';

const BENGALI = /[ঀ-৿]/;
/** The width and the height of an A4 page in points. */
const PAGE_WIDTH = 595;
const PAGE_HEIGHT = 842;
const HALF = PAGE_WIDTH / 2;
/** The footer zone: 57 pt (20 mm) from the bottom. */
const FOOTER = 57;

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

/**
 * The texts that are not found in this order. Without `wrap`, each text is on 1 line; with
 * `wrap`, a space of a text can also be a line break.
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

/** Each place of the text on the lines of the page. */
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

function oneLine(text: string): string {
  return text.replace(/\s+/g, ' ');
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

/** The thin lines of a page: a filled rectangle of a height of 1.5 pt or less. */
function thinRects(page: Page): PdfRectItem[] {
  return page.rects.filter((rect) => rect.height <= 1.5 && rect.width > 2);
}

/** The lines of the page from the first line that starts with `first` to the line before `stop`. */
function linesFrom(page: Page, first: string, stop: string): PdfTextLine[] {
  const start = page.lines.findIndex((line) => line.text.startsWith(first));
  const end = page.lines.findIndex((line, index) => index > start && line.text.startsWith(stop));
  expect(start, first).toBeGreaterThan(-1);
  expect(end, stop).toBeGreaterThan(start);
  return page.lines.slice(start, end);
}

function lineBox(line: PdfTextLine) {
  const items = line.items.map((entry) => entry.item).filter((item) => item.text.trim() !== '');
  return {
    x0: Math.min(...items.map((item) => item.x)),
    x1: Math.max(...items.map((item) => item.x + item.width)),
    y: line.y,
    size: Math.max(...items.map((item) => item.size)),
  };
}

/** A thin rectangle in the line box (from the baseline to the baseline plus the font size). */
function inLineBox(rect: PdfRectItem, box: ReturnType<typeof lineBox>): boolean {
  return rect.y >= box.y && rect.y + rect.height <= box.y + box.size;
}

function overlaps(
  a: { x: number; y: number; width: number; height: number },
  b: { x: number; y: number; width: number; height: number },
): boolean {
  return a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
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

const ADDRESS_F1_MAILING = [
  'Complete Mailing Address',
  '45 Sample Lane, Flat 3B',
  'PO : Samplegunj',
  'POLICE STATION : Sample PS',
  'DISTRICT : Sample District',
  'PIN : 711001',
  'STATE : West Bengal',
  'NEAREST RAILWAY STATION : Sample Junction',
];

const ADDRESS_F1_PERMANENT = [
  'Permanent Address',
  '12 Test Para Road',
  'PO : Testpur',
  'POLICE STATION : Testpur PS',
  'DISTRICT : Test District',
  'PIN : 700099',
  'STATE : West Bengal',
  'NEAREST RAILWAY STATION : Testpur Halt',
];

test('TC-R1-76-40 page 1 has the labels and the values of the legacy form', async () => {
  const [page] = pagesOf(await pdfOf(F1));
  if (page === undefined) throw new Error('no page 1');
  const lines = linesText(page);
  const post = 'WBP Constable / Lady Constable 2024';
  expect(
    missingInOrder(
      lines,
      [
        'WEST BENGAL POLICE RECRUITMENT BOARD',
        FT1,
        'Application Sl. No. TV26000001',
        'To',
        'The Chairman',
        'West Bengal Police Recruitment Board',
        'POLICE RECORDS BHAVAN, ARAKSHA BHAVAN, BLOCK -DJ , SECTOR -II,',
        'SALTLAKE, KOLKATA-700091',
        'Sir,',
      ],
      false,
    ),
  ).toEqual([]);
  // The sentence of the letter may wrap on a space.
  expect(
    missingInOrder(
      lines,
      [`Sir, I hereby apply for the post of ${post}. Necessary particulars are furnished below:-`],
      true,
    ),
  ).toEqual([]);
  expect(
    missingInOrder(
      lines,
      [
        'furnished below:-',
        `Post applied for : ${post}`,
        'Name in Full : PRIYA SEN',
        'Gender : Female',
        'Category : SC',
        'Date of Birth : 31/07/1999',
        "Father's Name : GOUTAM SEN",
        "Mother's Name : RINA SEN",
        'Marital Status : Un-Married',
        'Husband Name :',
        'Ex-ServiceMen/ HG in KP/ CV in KP : Home Guard',
        'Service Experience Details',
        'Year',
        'Month',
        'Days',
        '03',
        '02',
        '05',
        'MSP : Yes',
        'Area : National competition',
        'Discipline : Kabaddi',
        'Date From : 01/02/2021',
        'Date To : 30/11/2023',
        'Mobile : 9876500002',
        'Email : priya.sen@example.test',
        ...ADDRESS_F1_MAILING,
        ...ADDRESS_F1_PERMANENT,
      ],
      false,
    ),
  ).toEqual([]);
  // The 4 values of 1 row are on 1 line, and so are the 2 names and the marital status.
  const sameLine = (parts: string[]) =>
    lines.some((line) => missingInOrder([line], parts, false).length === 0);
  expect(
    sameLine([
      'Gender : Female',
      'Category : SC',
      'Date of Birth : 31/07/1999',
    ]),
  ).toBe(true);
  // R1-94 (owner answer Q2 of #121): no PDF has an EWS line; the category line carries EWS.
  expect(lines.some((line) => line.includes('EWS :'))).toBe(false);
  expect(sameLine(["Father's Name : GOUTAM SEN", "Mother's Name : RINA SEN"])).toBe(true);
  expect(sameLine(['Marital Status : Un-Married', 'Husband Name :'])).toBe(true);

  // The values are bold and the labels are not bold.
  const pairs: [string, string][] = [
    ['Name in Full : ', 'PRIYA SEN'],
    ['Post applied for : ', post],
    ['Gender : ', 'Female'],
    ['Date of Birth : ', '31/07/1999'],
    ["Father's Name : ", 'GOUTAM SEN'],
    ['Mobile : ', '9876500002'],
    ['PO : ', 'Samplegunj'],
  ];
  for (const [label, value] of pairs) {
    const labelItems = findAll(page, label)[0]?.items ?? [];
    const valueItems = findAll(page, `${label}${value}`)[0]?.items.slice(labelItems.length) ?? [];
    const labelGlyphs = labelItems.filter((item) => item.text.trim() !== '');
    const valueGlyphs = valueItems.filter((item) => item.text.trim() !== '');
    expect(labelGlyphs.length, label).toBeGreaterThan(0);
    expect(valueGlyphs.length, value).toBeGreaterThan(0);
    for (const item of labelGlyphs) {
      expect(item.font, label).toContain('PublicSans');
      expect(isBold(item), label).toBe(false);
    }
    for (const item of valueGlyphs) {
      expect(item.font, value).toContain('PublicSans');
      expect(isBold(item), value).toBe(true);
    }
  }
});

test('TC-R1-76-41 page 2 has the labels and the values of the legacy form', async () => {
  const [, page] = pagesOf(await pdfOf(F1));
  if (page === undefined) throw new Error('no page 2');
  const declarations = declarationTexts();
  expect(
    missingInOrder(
      linesText(page),
      [
        'Application Sl. No. TV26000001',
        'Name : PRIYA SEN',
        'Educational Qualification : Class X Pass : Yes',
        'Name of Examination',
        'Year of Passing (YYYY)',
        'Name of the Board / Council / University',
        'Marks % / Grade',
        'Madhyamik (Class X) 2015 WBBSE 72.00 / A',
        'Higher Secondary (10+2) 2017 WBCHSE 65.50 /',
        'Graduation /',
        'Post Graduation /',
        'Do you belong to exempted category? : Yes',
        'Registration & NCO No. issued by the labour department, Govt. of W.B. : NCO-TEST-0042',
        'Able to Speak, Read & Write : Bengali',
        `Your Community : ${t('en', 'profile.community.rajbansi')}`,
        `Religion : ${t('en', 'profile.religion.hinduism')}`,
        'Employed in any Government Organisation : Yes',
        'Organization Name : Test Municipality',
        'Have you ever been subjected to a criminal investigation as an accused involving moral turpitude? : No',
        'Application Fees : Rs. 0.00',
        'Bank Charge : Rs. 0.00',
        'Processing Charge : Rs. 0.00',
        'Total Fees paid : Rs. 0.00',
        'Declaration :',
        ...declarations.map(
          (text, index) => `(${['i', 'ii', 'iii', 'iv', 'v'][index] ?? ''}) ${text}`,
        ),
        'Place : Testpur',
        'Yours faithfully,',
        'Date : 10 Mar 2026 12:00:00',
        'PRIYA SEN',
        'Full signature of the candidate (only in Long Hand)',
      ],
      true,
    ),
  ).toEqual([]);
  // The rows of the table are each on 1 line.
  expect(
    missingInOrder(
      linesText(page),
      [
        'Madhyamik (Class X) 2015 WBBSE 72.00 / A',
        'Higher Secondary (10+2) 2017 WBCHSE 65.50 /',
        'Graduation /',
        'Post Graduation /',
      ],
      false,
    ),
  ).toEqual([]);
});

test('TC-R1-76-42 the PDF has 2 A4 pages with Page 1 of 2 and Page 2 of 2', async () => {
  for (const candidate of [F1, F2, F3]) {
    const pdf = await pdfOf(candidate);
    const sizes = await pdfPages(pdf);
    expect(sizes, candidate.applicationNo).toHaveLength(2);
    for (const size of sizes) {
      expect(Math.abs(size.width - PAGE_WIDTH)).toBeLessThanOrEqual(1);
      expect(Math.abs(size.height - PAGE_HEIGHT)).toBeLessThanOrEqual(1);
    }
    const [one, two] = pagesOf(pdf);
    if (one === undefined || two === undefined) throw new Error('2 pages');
    for (const [page, mark] of [
      [one, 'Page 1 of 2'],
      [two, 'Page 2 of 2'],
    ] as const) {
      const found = findOne(page, mark);
      expect(found.x, mark).toBeGreaterThan(HALF);
      expect(found.y, mark).toBeLessThan(FOOTER);
    }
    const oneText = linesText(one).join('\n');
    const twoText = linesText(two).join('\n');
    expect(oneText).not.toContain('Page 2 of 2');
    expect(oneText).not.toContain('Educational Qualification');
    expect(twoText).not.toContain('Page 1 of 2');
    expect(twoText).not.toContain('Permanent Address');
  }
});

test('TC-R1-76-43 the watermark is a grey grid under the content of each page', async () => {
  const pages = pagesOf(await pdfOf(F1));
  expect(pages).toHaveLength(2);
  for (const page of pages) {
    // The watermark text of F1 (P6: 48 tiles of 14 pt for each page; the test asks 6 or more).
    const tiles = textLinesOf(page.texts, (item) => !isWatermark(item))
      .map((line) => count(line.text, 'PC990731HN'))
      .reduce((sum, value) => sum + value, 0);
    expect(tiles).toBeGreaterThanOrEqual(6);
    expect(tiles).toBe(48);
    // The items of 14 pt are the watermark: each has a grey fill.
    const marks = page.texts.filter((item) => Math.abs(item.size - 14) < 0.2);
    expect(marks.length).toBe(48 * 'PC990731HN'.length);
    for (const item of marks) {
      for (const part of item.fill) {
        expect(part).toBeGreaterThanOrEqual(0.75);
        expect(part).toBeLessThanOrEqual(0.95);
      }
    }
    // No watermark text is drawn in another colour.
    expect(linesText(page).join('\n')).not.toContain('PC990731HN');
    // 1 item or more in each quarter of the page.
    for (const right of [false, true]) {
      for (const top of [false, true]) {
        const inQuarter = marks.some(
          (item) =>
            item.x >= HALF === right &&
            item.y >= PAGE_HEIGHT / 2 === top &&
            item.x < PAGE_WIDTH &&
            item.y < PAGE_HEIGHT,
        );
        expect(inQuarter, `right ${String(right)} top ${String(top)}`).toBe(true);
      }
    }
    // The watermark is drawn first: under the content.
    const first = Math.min(...marks.map((item) => item.order));
    const content = page.texts.filter((item) => !isWatermark(item));
    expect(content.length).toBeGreaterThan(0);
    expect(first).toBeLessThan(Math.min(...content.map((item) => item.order)));
  }
});

test('TC-R1-76-44 each page has 1 Code 39 barcode with its page letter', async () => {
  const [one, two] = pagesOf(await pdfOf(F1));
  if (one === undefined || two === undefined) throw new Error('2 pages');
  const codes1 = barcodesOf(one.rects);
  const codes2 = barcodesOf(two.rects);
  expect(codes1.map((code) => code.text)).toEqual(['*TV26000001FC990731A*']);
  expect(codes2.map((code) => code.text)).toEqual(['*TV26000001FC990731B*']);
  const code1 = codes1[0];
  const code2 = codes2[0];
  if (code1 === undefined || code2 === undefined) throw new Error('2 barcodes');
  expect(code1.x).toBeGreaterThan(HALF);
  // Under the form title and above the line `Post applied for`.
  expect(code1.y + code1.height).toBeLessThan(findOne(one, FT1).y);
  const postLine = findOne(one, 'Post applied for :');
  expect(code1.y).toBeGreaterThan(postLine.y + postLine.size);
  // Page 2: in the header, above `Educational Qualification`.
  const education = findOne(two, 'Educational Qualification');
  expect(code2.y).toBeGreaterThan(education.y + education.size);
  // Lead review: the bars and the quiet zones (1.9 mm, 5.4 pt) are opaque. White spaces and black
  // bars cover the watermark under the barcode, so a scanner reads no grey text in it.
  for (const [page, code] of [
    [one, code1],
    [two, code2],
  ] as const) {
    const row = page.rects
      .filter(
        (rect) =>
          rect.y <= code.y + 0.5 &&
          rect.y + rect.height >= code.y + code.height - 0.5 &&
          (rect.fill.every((part) => part >= 0.99) || rect.fill.every((part) => part <= 0.01)),
      )
      .map((rect) => ({ from: rect.x, to: rect.x + rect.width }))
      .sort((a, b) => a.from - b.from);
    let covered = code.x - 5;
    for (const span of row) if (span.from <= covered + 0.05) covered = Math.max(covered, span.to);
    expect(covered).toBeGreaterThanOrEqual(code.x + code.width + 5);
    expect(row[0]?.from ?? Infinity).toBeLessThanOrEqual(code.x - 5);
    // Item gate (nit): the drawn sizes of E13 in the PDF. Narrow 0.19 mm (0.54 pt), wide 0.50 mm
    // (1.42 pt), quiet zone 1.88 mm (5.33 pt) at each side.
    const inRow = page.rects.filter(
      (rect) => Math.abs(rect.y - code.y) < 0.5 && Math.abs(rect.height - code.height) < 0.5,
    );
    const bars = inRow.filter((rect) => rect.fill.every((part) => part <= 0.01));
    const spaces = inRow.filter((rect) => rect.fill.every((part) => part >= 0.99));
    const narrow = bars.filter((rect) => rect.width < 1);
    const wide = bars.filter((rect) => rect.width >= 1);
    expect(narrow.length).toBeGreaterThan(0);
    expect(wide.length).toBeGreaterThan(0);
    for (const rect of narrow) expect(Math.abs(rect.width - 0.54)).toBeLessThanOrEqual(0.06);
    for (const rect of wide) expect(Math.abs(rect.width - 1.42)).toBeLessThanOrEqual(0.06);
    const first = spaces.reduce((a, b) => (b.x < a.x ? b : a));
    const last = spaces.reduce((a, b) => (b.x > a.x ? b : a));
    for (const quiet of [first, last])
      expect(Math.abs(quiet.width - 5.33)).toBeLessThanOrEqual(0.1);
  }
});

test('TC-R1-76-45 the checksum is at the top right, in the header of page 2 and at the bottom left', async () => {
  const [one, two] = pagesOf(await pdfOf(F1));
  if (one === undefined || two === undefined) throw new Error('2 pages');
  const value = findOne(one, 'PRIYA SEN');
  for (const [page, topRight] of [
    [one, true],
    [two, false],
  ] as const) {
    const found = findAll(page, H2);
    expect(found).toHaveLength(2);
    const top = found.filter((item) => item.y > PAGE_HEIGHT * 0.75);
    const bottom = found.filter((item) => item.x < HALF && item.y < FOOTER);
    expect(top).toHaveLength(1);
    expect(bottom).toHaveLength(1);
    if (topRight) expect(top[0]?.x).toBeGreaterThan(HALF);
    // Lead review: the checksum stays inside the side margins of 15 mm (42.5 pt).
    for (const item of found) {
      expect(item.x).toBeGreaterThanOrEqual(42.5 - 1);
      expect(item.end).toBeLessThanOrEqual(PAGE_WIDTH - 42.5 + 1);
    }
    for (const item of found) {
      expect(Math.abs(item.size - 6)).toBeLessThanOrEqual(0.2);
      expect(item.size).toBeLessThan(value.size);
    }
  }
});

test('TC-R1-76-46 item (v) has a line through it only for a candidate who is not employed', async () => {
  const [, notEmployed] = pagesOf(await pdfOf(F2));
  if (notEmployed === undefined) throw new Error('no page 2');
  const itemV = linesFrom(notEmployed, '(v)', 'Place :');
  const others = linesFrom(notEmployed, '(i)', '(v)');
  const thin = thinRects(notEmployed);
  for (const line of itemV) {
    const box = lineBox(line);
    const across = thin.filter(
      (rect) => inLineBox(rect, box) && rect.x <= box.x0 + 2 && rect.x + rect.width >= box.x1 - 2,
    );
    expect(across.length, line.text).toBeGreaterThanOrEqual(1);
  }
  for (const line of others) {
    const box = lineBox(line);
    const across = thin.filter(
      (rect) => inLineBox(rect, box) && rect.x < box.x1 && rect.x + rect.width > box.x0,
    );
    expect(across, line.text).toEqual([]);
  }
  expect(oneLine(linesText(notEmployed).join(' '))).toContain(
    `(v) ${t('en', 'declaration.constable2024_v2.e')}`,
  );

  const [, employed] = pagesOf(await pdfOf(F1));
  if (employed === undefined) throw new Error('no page 2');
  const thinF1 = thinRects(employed);
  for (const line of linesFrom(employed, '(i)', 'Place :')) {
    const box = lineBox(line);
    const across = thinF1.filter(
      (rect) => inLineBox(rect, box) && rect.x < box.x1 && rect.x + rect.width > box.x0,
    );
    expect(across, line.text).toEqual([]);
  }
});

test('TC-R1-76-47 a missing optional value prints as an empty value', async () => {
  const pdf = await pdfOf(F2);
  const pages = pagesOf(pdf);
  expect(pages).toHaveLength(2);
  const [one, two] = pages;
  if (one === undefined || two === undefined) throw new Error('2 pages');
  const lines1 = linesText(one);
  const lines2 = linesText(two);
  expect(lines1.some((line) => line.endsWith('Husband Name :'))).toBe(true);
  expect(lines1).toContain('MSP : No Area : Discipline :');
  expect(lines1).toContain('Date From : Date To :');
  expect(lines1.some((line) => line.endsWith('Email :'))).toBe(true);
  // 1 address: the mailing box is the permanent box.
  expect(lines1.filter((line) => line === 'NEAREST RAILWAY STATION : Testpur Halt')).toHaveLength(
    2,
  );
  expect(lines2.some((line) => line.endsWith('Organization Name :'))).toBe(true);
  expect(lines2).toContain('Graduation /');
  expect(lines2).toContain('Post Graduation /');
  for (const fee of [
    'Application Fees : Rs. 0.00',
    'Bank Charge : Rs. 0.00',
    'Processing Charge : Rs. 0.00',
    'Total Fees paid : Rs. 0.00',
  ]) {
    expect(findAll(two, fee), fee).toHaveLength(1);
  }
  const all = [...lines1, ...lines2].join('\n');
  for (const part of [
    'Transaction ID',
    'Transaction Date',
    'Rupees',
    'undefined',
    'null',
    'Not given',
  ]) {
    expect(all, part).not.toContain(part);
  }
});

test('TC-R1-94-11 an EWS candidate has Category : EWS and no EWS line, in the en and the bn PDF', async () => {
  // F4 and F4B are EWS (category G and ews true); the HTML of bn is the same with Bengali first.
  for (const [candidate, language] of [
    [F4, 'en'],
    [F4B, 'bn'],
  ] as const) {
    const pdf = await renderer.render(legacyHtmlOf(legacyView(candidate), language));
    const [one] = pagesOf(pdf);
    if (one === undefined) throw new Error('no page 1');
    const lines = linesText(one);
    expect(
      lines.some((line) => line.includes('Category : EWS')),
      language,
    ).toBe(true);
    expect(
      lines.some((line) => line.includes('EWS :')),
      language,
    ).toBe(false);
  }
});

test('TC-R1-76-48 the longest values keep 2 pages and cut no text', async () => {
  for (const candidate of [F4, F4B]) {
    const pdf = await pdfOf(candidate);
    const pages = pagesOf(pdf);
    expect(pages, candidate.applicationNo).toHaveLength(2);
    const [one, two] = pages;
    if (one === undefined || two === undefined) throw new Error('2 pages');
    const { personal } = candidate.profile;
    const address = candidate.profile.address;
    if (address === null || address.communication === null) throw new Error('F4 has 2 addresses');

    // Page 1: the full name and each part of the 2 addresses.
    const text1 = pageNoSpace(one);
    const parts = [personal.name];
    for (const item of [address.communication, address.permanent]) {
      parts.push(
        item.line,
        item.postOffice,
        item.policeStationName ?? '',
        item.districtName ?? '',
        item.pinCode,
        item.state.nameEn,
        item.railwayStation,
      );
    }
    for (const part of parts) expect(text1, part).toContain(noSpace(part));
    // The last text before the footer is the railway station of the permanent address.
    const footer = one.lines.findIndex((line) => line.text.includes('Page 1 of 2'));
    expect(footer).toBe(one.lines.length - 1);
    const before = one.lines.slice(0, footer);
    const last = before.findLastIndex((line) => line.text.startsWith('NEAREST RAILWAY STATION :'));
    expect(last).toBeGreaterThan(-1);
    expect(
      noSpace(
        before
          .slice(last)
          .map((line) => line.text)
          .join(''),
      ),
    ).toBe(noSpace(`NEAREST RAILWAY STATION : ${address.permanent.railwayStation}`));

    // Page 2: the 4 boards, the organisation, the 5 declaration items and the page number.
    const text2 = pageNoSpace(two);
    // A board and the organisation wrap in their column: read the text of the column.
    const boards = columnNoSpace(
      two,
      findOne(two, 'Name of the Board / Council / University').x,
      findOne(two, 'Marks % / Grade').x,
    );
    for (const row of candidate.profile.education) expect(boards).toContain(noSpace(row.board));
    const organisation = candidate.values.govt_organisation;
    expect(typeof organisation).toBe('string');
    const right = columnNoSpace(two, findOne(two, 'Organization Name :').x, PAGE_WIDTH);
    expect(right).toContain(noSpace(`Organization Name : ${String(organisation)}`));
    for (const [index, text] of declarationTexts().entries()) {
      expect(text2).toContain(noSpace(`(${['i', 'ii', 'iii', 'iv', 'v'][index] ?? ''}) ${text}`));
    }
    expect(findAll(two, 'Page 2 of 2')).toHaveLength(1);
    expect(two.images).toHaveLength(1);

    // Each text item is inside a margin of 8 mm (the watermark covers the full page).
    const outside = pages
      .flatMap((page) => page.texts)
      .filter((item) => !isWatermark(item))
      .filter(
        (item) =>
          item.x < 22 || item.x + item.width > 573 || item.y < 20 || item.y + item.size > 822,
      )
      .map((item) => `${item.text} ${String(item.x)} ${String(item.y)}`);
    expect(outside).toEqual([]);

    // The barcode of page 1: its text, inside its box, not over the photo or a checksum line.
    const codes = barcodesOf(one.rects);
    expect(codes.map((code) => code.text)).toEqual(['*ABCDEFG241000000TG000229A*']);
    const code = codes[0];
    if (code === undefined) throw new Error('1 barcode');
    expect(code.x).toBeGreaterThanOrEqual(HALF);
    expect(code.x + code.width).toBeLessThanOrEqual(573);
    const photo = one.images[0];
    if (photo === undefined) throw new Error('1 photo');
    expect(overlaps(code, photo)).toBe(false);
    // The checksum: the line of 64 hex digits at the top, and the same text in the footer.
    const checksum = one.lines.find((line) => /^[0-9A-F]{64}$/.test(line.text))?.text ?? '';
    const sums = findAll(one, checksum);
    expect(checksum).not.toBe('');
    expect(sums).toHaveLength(2);
    for (const sum of sums) {
      const rect = { x: sum.x, y: sum.y, width: sum.end - sum.x, height: sum.size };
      expect(overlaps(code, rect)).toBe(false);
    }
  }
  // F4b: each Bengali run is drawn with Noto Sans Bengali, with no .notdef glyph.
  const bengali = await pdfOf(F4B);
  const runs = pdfTextRuns(bengali).filter((run) => BENGALI.test(run.text));
  expect(runs.length).toBeGreaterThan(0);
  for (const run of runs) expect(run.font).toContain('NotoSansBengali');
  expect(pdfGlyphIds(bengali).filter((glyph) => glyph === '0000')).toEqual([]);
});

test('TC-R1-76-49 the photo and the signature are on their pages at their sizes', async () => {
  const [one, two] = pagesOf(await pdfOf(F1));
  if (one === undefined || two === undefined) throw new Error('2 pages');
  expect(one.images).toHaveLength(1);
  const photo = one.images[0];
  if (photo === undefined) throw new Error('1 photo');
  expect([photo.widthPx, photo.heightPx]).toEqual([138, 177]);
  expect(photo.x).toBeGreaterThan(HALF);
  expect(Math.abs(photo.width - 99)).toBeLessThanOrEqual(6);
  expect(Math.abs(photo.height - 128)).toBeLessThanOrEqual(6);

  expect(two.images).toHaveLength(1);
  const signature = two.images[0];
  if (signature === undefined) throw new Error('1 signature');
  expect([signature.widthPx, signature.heightPx]).toEqual([350, 90]);
  expect(signature.width).toBeGreaterThan(signature.height);
  // Above the name under it and the caption.
  const names = findAll(two, 'PRIYA SEN').filter((found) => found.line.text === 'PRIYA SEN');
  expect(names).toHaveLength(1);
  const caption = findOne(two, 'Full signature of the candidate (only in Long Hand)');
  expect(signature.y).toBeGreaterThan((names[0]?.y ?? 0) + (names[0]?.size ?? 0));
  expect(signature.y).toBeGreaterThan(caption.y + caption.size);
});

test('TC-R1-76-50 Bengali values print in the English layout', async () => {
  const a10 = viewA10();
  const bengaliView: DraftView = {
    ...a10,
    profile: { ...a10.profile, contact: { ...a10.profile.contact, mobile: '9876610010' } },
  };
  const f1 = legacyView(F1);
  const variantView: DraftView = {
    ...f1,
    applicant: { ...f1.applicant, name: 'শেখ রহমান', fatherName: 'Sk. Rahaman' },
  };
  const bengali = await renderer.render(legacyHtmlOf(bengaliView, 'bn'));
  const variant = await renderer.render(legacyHtmlOf(variantView, 'en'));

  const bengaliPages = pagesOf(bengali);
  const variantPages = pagesOf(variant);
  expect(bengaliPages).toHaveLength(2);
  expect(variantPages).toHaveLength(2);
  const linesOf = (pages: Page[]) => pages.flatMap((page) => linesText(page));
  // The labels are the English labels.
  expect(
    missingInOrder(
      linesOf(bengaliPages),
      [
        'WEST BENGAL POLICE RECRUITMENT BOARD',
        'Application Sl. No. WC24000002',
        'Name in Full : রাহুল মণ্ডল',
        "Father's Name : সুভাষ মণ্ডল",
        'Page 1 of 2',
        'Name : রাহুল মণ্ডল',
        'Educational Qualification : Class X Pass :',
        'Declaration :',
        'Place : কলকাতা',
        'Page 2 of 2',
      ],
      false,
    ),
  ).toEqual([]);
  expect(
    missingInOrder(
      linesOf(variantPages),
      ['Name in Full : শেখ রহমান', "Father's Name : Sk. Rahaman", 'Name : শেখ রহমান'],
      false,
    ),
  ).toEqual([]);
  const bengaliText = linesOf(bengaliPages).join('\n');
  const variantText = linesOf(variantPages).join('\n');
  for (const value of ['রাহুল মণ্ডল', 'সুভাষ মণ্ডল', 'কলকাতা']) {
    expect(hasBytes(bengaliText, value), value).toBe(true);
  }
  for (const value of ['শেখ রহমান', 'Sk. Rahaman']) {
    expect(hasBytes(variantText, value), value).toBe(true);
  }
  // The watermark of A10, with its Bengali letters in Noto Sans Bengali.
  for (const page of bengaliPages) {
    const watermark = textLinesOf(page.texts, (item) => !isWatermark(item))
      .map((line) => count(line.text, 'রG950615Nল'))
      .reduce((sum, value) => sum + value, 0);
    expect(watermark).toBe(48);
    const letters = page.texts.filter((item) => isWatermark(item) && BENGALI.test(item.text));
    expect(letters.length).toBeGreaterThan(0);
    for (const item of letters) expect(item.font).toContain('NotoSansBengali');
  }
  // The checksum of A10 with K1.
  expect(count(bengaliText, H3)).toBe(4);

  for (const pdf of [bengali, variant]) {
    const runs = pdfTextRuns(pdf).filter((run) => BENGALI.test(run.text));
    expect(runs.length).toBeGreaterThan(0);
    for (const run of runs) expect(run.font).toContain('NotoSansBengali');
    const glyphs = pdfGlyphIds(pdf);
    expect(glyphs.length).toBeGreaterThan(0);
    expect(glyphs.filter((glyph) => glyph === '0000')).toEqual([]);
    const fonts = await pdfFonts(pdf);
    expect(fonts.some((font) => font.name.includes('NotoSansBengali'))).toBe(true);
    for (const font of fonts) expect(font.embedded, font.name).toBe(true);
  }
});

test('TC-R1-76-51 the PDF has no key, no script and no link', async () => {
  const raw = pdfRaw(await pdfOf(F1));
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
  for (const key of ['Producer', 'Creator'] as const) {
    for (const part of ['/tmp', '/app', '/home', hostname()]) {
      expect(info(key).includes(part), `${key} has ${part}`).toBe(false);
    }
  }
});

test('TC-R1-76-52 a PDF of the old template is unchanged', async () => {
  const standard = findTemplate('application_pdf', 'application_pdf_standard');
  if (standard === undefined) throw new Error('the standard template is missing');
  for (const [view, language, file] of [
    [viewA1(), 'en', 'old-a1-en.json'],
    [viewA10(), 'bn', 'old-a10-bn.json'],
  ] as const) {
    const golden = JSON.parse(
      readFileSync(new URL(`./golden/${file}`, import.meta.url), 'utf8'),
    ) as {
      pageCount: number;
      text: string;
      images: { width: number; height: number }[];
      fonts: string[];
    };
    // The images of the R1-17 spec (the golden values were made with them).
    const pdf = await renderer.render(
      applicationHtmlOf({
        template: standard,
        language,
        model: documentModelOf(view, language),
        images: { photo: J(138, 177, 20480), signature: J(350, 90, 10240) },
      }),
    );
    expect((await pdfPages(pdf)).length, file).toBe(golden.pageCount);
    expect(await pdfText(pdf), file).toBe(golden.text);
    expect(await pdfImages(pdf), file).toEqual(golden.images);
    const fonts = [
      ...new Set((await pdfFonts(pdf)).map((font) => font.name.replace(/^[A-Z]{6}\+/, ''))),
    ].sort();
    expect(fonts, file).toEqual(golden.fonts);
  }
});

test('TC-R1-76-53 HTML characters of a value are text in the legacy PDF', async () => {
  const name = 'D\'SOUZA <B> & "C"';
  const address = F1.profile.address;
  if (address === null) throw new Error('F1 has an address');
  const candidate: LegacyCandidate = {
    ...F1,
    place: '<i>Testpur</i>',
    values: { ...F1.values, govt_organisation: 'A & B "Ltd"' },
    profile: {
      ...F1.profile,
      personal: { ...F1.profile.personal, name },
      address: {
        ...address,
        permanent: { ...address.permanent, railwayStation: '<script>x</script>' },
      },
    },
  };
  const pdf = await renderer.render(legacyHtmlOf(legacyView(candidate)));
  const pages = pagesOf(pdf);
  expect(pages).toHaveLength(2);
  const text = pages.flatMap((page) => linesText(page)).join('\n');
  expect(count(text, name)).toBe(3);
  expect(text).toContain('Place : <i>Testpur</i>');
  expect(text).toContain('NEAREST RAILWAY STATION : <script>x</script>');
  expect(text).toContain('Organization Name : A & B "Ltd"');
  // The name is not bold by a <B> tag: its font is the font of the other values.
  const [one] = pages;
  if (one === undefined) throw new Error('page 1');
  const valueFonts = new Set(
    findOne(one, 'Mobile : 9876500002')
      .items.filter((item) => /\d/.test(item.text))
      .map((item) => item.font),
  );
  expect(valueFonts.size).toBe(1);
  const nameFonts = new Set(
    pages
      .flatMap((page) => findAll(page, name))
      .flatMap((found) => found.items)
      .filter((item) => item.text.trim() !== '')
      .map((item) => item.font),
  );
  expect([...nameFonts]).toEqual([...valueFonts]);
  expect(await pdfImages(pdf)).toEqual([
    { width: 138, height: 177 },
    { width: 350, height: 90 },
  ]);
});
