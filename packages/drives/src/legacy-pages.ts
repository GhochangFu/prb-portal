// R1-153 (owner decision of 2026-12-30): the measure of the 2 pages of the legacy application PDF
// with the table "Documents submitted" (versions 10 and later of application_pdf_legacy). It
// follows the CSS of the template and the letter widths of its font, so it gives the height of each
// page before the PDF is made: the model chooses the letter size and the page of the table with it,
// and the drive check refuses a drive whose largest application cannot fit (legacy-worst.ts). A
// browser test compares it with a real PDF. It never logs.

/**
 * The letter size classes, from large to small. `f4` breaks a word at each letter: it is only for
 * texts that no real person has (each text at its limit, in the widest letters), so that an
 * application that the form permits always has a PDF.
 */
export const PAGE_FITS = ['f0', 'f1', 'f2', 'f3', 'f4'] as const;
export type PageFit = (typeof PAGE_FITS)[number];

/** The letter size of a class in points (the CSS of the template has the same values). */
export const PAGE_FIT_POINTS: Readonly<Record<PageFit, number>> = Object.freeze({
  f0: 9.5,
  f1: 8.5,
  f2: 7,
  f3: 6,
  f4: 5,
});

// A type and not an interface: a template takes it as a record of texts.
export type DocumentTableRow = {
  number: string;
  name: string;
  document_no: string;
  issue_date: string;
  authority: string;
};

export interface PageAddress {
  line: string;
  post_office: string;
  police_station: string;
  district: string;
  pin: string;
  state: string;
  railway_station: string;
}

/** The texts of the 2 pages that change their height. */
export interface LegacyPagesText {
  form_title: string;
  post: string;
  name: string;
  category_text: string;
  community: string;
  father_name: string;
  mother_name: string;
  marital_status: string;
  husband_name: string;
  mobile: string;
  email: string;
  addresses: readonly PageAddress[];
  education: readonly { examination: string; year: string; board: string; marks: string }[];
  lines: readonly { label: string; value: string }[];
  languages: string;
  religion: string;
  fee: boolean;
  declarations: readonly { number: string; text: string }[];
  place: string;
  documents: readonly DocumentTableRow[];
}

export interface LegacyPagesFit {
  page1: PageFit;
  page2: PageFit;
  /** The count of the documents on page 1; the other ones are in the table on page 2. */
  documentsOnPage1: number;
}

// The advance widths of Public Sans in 0.001 em, from the space (U+0020) to `~` (U+007E), measured
// with Chromium. The browser test measures them again.
const REGULAR = [
  243, 251, 426, 603, 659, 904, 709, 248, 303, 309, 394, 555, 242, 378, 225, 351, 612, 407, 596,
  630, 629, 641, 623, 601, 648, 625, 226, 240, 546, 555, 546, 521, 831, 710, 671, 689, 694, 621,
  594, 733, 766, 283, 389, 682, 578, 886, 754, 734, 637, 748, 677, 670, 594, 701, 673, 954, 688,
  607, 637, 303, 351, 303, 473, 518, 219, 553, 597, 544, 597, 567, 396, 623, 577, 248, 263, 562,
  303, 865, 577, 566, 596, 596, 391, 506, 389, 581, 505, 780, 565, 535, 481, 328, 263, 332, 568,
];
const BOLD = [
  226, 282, 480, 616, 681, 939, 784, 261, 333, 337, 473, 589, 277, 393, 270, 381, 645, 428, 635,
  665, 656, 675, 661, 626, 671, 659, 270, 279, 578, 589, 578, 535, 828, 727, 685, 718, 720, 635,
  614, 759, 770, 308, 402, 717, 578, 918, 782, 761, 653, 773, 696, 692, 616, 724, 704, 969, 717,
  668, 670, 337, 381, 337, 484, 553, 264, 567, 609, 547, 609, 577, 397, 629, 593, 267, 289, 580,
  329, 896, 593, 576, 607, 607, 412, 527, 417, 595, 521, 789, 588, 563, 497, 385, 269, 384, 612,
];
/** The widest letter of the 2 fonts: the width of each code point that is not in the lists. */
export const WIDEST_LETTER = 'আ';
const WIDEST = 1203;

/** A part of a text line: a value of the form is bold. */
interface Run {
  text: string;
  bold?: boolean;
}

function widthOf(letter: string, bold: boolean): number {
  const code = letter.codePointAt(0) ?? 0;
  return (bold ? BOLD : REGULAR)[code - 0x20] ?? WIDEST;
}

/** The sum of the widths of the letters, in 0.001 em. */
export function textWidthOf(text: string, bold = false): number {
  return Array.from(text).reduce((sum, letter) => sum + widthOf(letter, bold), 0);
}

const MM_PER_POINT = 25.4 / 72;
const LINE_HEIGHT = 1.3;
/** A line of the browser can hold a little less than the sum of the widths. */
const USABLE = 0.985;

/**
 * The rows of the runs in a box of the width, as a browser fills them: a word goes to the next row
 * when it does not fit, and a word that is wider than a row breaks at a letter. `breakAll`: each
 * word breaks at a letter, so no row has an empty end.
 */
export function rowsOfRuns(
  runs: readonly Run[],
  widthMm: number,
  points: number,
  breakAll = false,
): number {
  const max = ((widthMm * USABLE) / (points * MM_PER_POINT)) * 1000;
  let rows = 1;
  let used = 0;
  let word: number[] = [];
  const place = (letters: readonly number[]) => {
    for (const letter of letters) {
      if (used > 0 && used + letter > max) {
        rows += 1;
        used = 0;
      }
      used += letter;
    }
  };
  const endWord = () => {
    const width = word.reduce((sum, letter) => sum + letter, 0);
    if (!breakAll && used > 0 && used + width > max) {
      rows += 1;
      used = 0;
    }
    place(word);
    word = [];
  };
  for (const run of runs) {
    for (const letter of run.text) {
      const width = widthOf(letter, run.bold === true);
      if (letter === ' ') {
        endWord();
        // A space at the end of a row hangs: it starts no row.
        used = Math.min(max, used + width);
      } else {
        word.push(width);
      }
    }
  }
  endWord();
  return rows;
}

const PAGE_WIDTH = 180;
/** 296 mm less the space at the top (12 mm) and at the foot (16 mm). */
export const PAGE_HEIGHT = 268;
/** The measure keeps this height free (the rounding of the browser). */
const RESERVE = 3;
const COLUMN_GAP = 4;
const HALF = (PAGE_WIDTH - COLUMN_GAP) / 2;
const BORDER = 0.2;
/** The space and the border of a table cell: left and right, or above and below. */
const CELL_X = 2 + BORDER;
const CELL_Y = 1 + BORDER;
const BARCODE = 11;
const CHECKSUM = 6 * MM_PER_POINT * LINE_HEIGHT;

/** The widths of the columns in per cent (the CSS of the template has the same values). */
export const EDUCATION_COLUMNS = [22.5, 21, 36, 20.5] as const;
export const DOCUMENT_COLUMNS = [4, 29, 22, 13, 32] as const;
export const EDUCATION_HEADS = [
  'Name of Examination',
  'Year of Passing (YYYY)',
  'Name of the Board / Council / University',
  'Marks % / Grade',
] as const;
export const DOCUMENT_HEADS = [
  'Sl.',
  'Name of the document',
  'Number',
  'Issue date',
  'Issuing authority',
] as const;

/** The heights at a class, in millimetres. */
function measureOf(fit: PageFit) {
  const points = PAGE_FIT_POINTS[fit];
  const em = points * MM_PER_POINT;
  const breakAll = fit === 'f4';
  const row = em * LINE_HEIGHT;
  const rows = (runs: readonly Run[], width: number) => rowsOfRuns(runs, width, points, breakAll);
  const text = (runs: readonly Run[], width: number) => rows(runs, width) * row;
  /** `label : value` with a bold value. */
  const pair = (label: string, value: string, width = HALF) =>
    text([{ text: `${label} : ` }, { text: value, bold: true }], width);
  const table = (
    columns: readonly number[],
    lines: readonly (readonly Run[])[],
    bold: (column: number, line: number) => boolean,
  ) =>
    lines.reduce(
      (sum, cells, line) =>
        sum +
        CELL_Y +
        Math.max(
          ...cells.map((cell, column) =>
            text(
              [{ text: cell.text, bold: bold(column, line) }],
              (PAGE_WIDTH * (columns[column] ?? 0)) / 100 - CELL_X,
            ),
          ),
        ),
      BORDER,
    );
  return { em, row, text, pair, table };
}

type Measure = ReturnType<typeof measureOf>;

/** The title, the heads and the rows of the table; 0 for no row. */
function documentsHeight(
  { em, row, table }: Measure,
  documents: readonly DocumentTableRow[],
): number {
  if (documents.length === 0) return 0;
  const lines = [
    DOCUMENT_HEADS.map((head) => ({ text: head })),
    ...documents.map((item) =>
      [item.number, item.name, item.document_no, item.issue_date, item.authority].map((cell) => ({
        text: cell,
      })),
    ),
  ];
  return 1.5 * em + row + table(DOCUMENT_COLUMNS, lines, (column, line) => line > 0 && column > 1);
}

/** The height of page 1 at the class, in millimetres. */
export function page1HeightOf(
  text: LegacyPagesText,
  fit: PageFit,
  documents: readonly DocumentTableRow[],
): number {
  const measure = measureOf(fit);
  const { em, row, pair } = measure;
  const title = rowsOfRuns([{ text: text.form_title, bold: true }], PAGE_WIDTH, 10.5);
  const head = (15 + title * 10.5) * MM_PER_POINT * LINE_HEIGHT + 1;
  const marks = 1.5 + CHECKSUM + BARCODE + row;
  const apply = `I hereby apply for the post of ${text.post}. Necessary particulars are furnished below:-`;
  const letter = 3 + Math.max(45.4, 2 + 6 * row + measure.text([{ text: apply }], 138));
  const box = (label: string, value: string) => {
    const inside = measure.text([{ text: value, bold: true }], HALF - 2.4) + 0.4;
    const full = [{ text: `${label} :  ` }, { text: value, bold: true }];
    return measure.text(full, HALF - 2.4) > row ? row + inside : inside;
  };
  const pairs = [
    pair('Post applied for', text.post, PAGE_WIDTH),
    pair('Name in Full', text.name, PAGE_WIDTH),
    row,
    Math.max(pair('Category', text.category_text), pair('Community', text.community)),
    Math.max(pair("Father's Name", text.father_name), pair("Mother's Name", text.mother_name)),
    Math.max(pair('Marital Status', text.marital_status), pair('Husband Name', text.husband_name)),
    Math.max(box('Mobile', text.mobile), box('Email', text.email)),
  ].reduce((sum, height) => sum + height + 0.45 * em, 0.45 * em);
  const inside = HALF - 4.4;
  const addresses = text.addresses.map(
    (item) =>
      row +
      2.9 +
      measure.text([{ text: item.line, bold: true }], inside) +
      pair('PO', item.post_office, inside) +
      pair('POLICE STATION', item.police_station, inside) +
      pair('DISTRICT', item.district, inside) +
      pair('PIN', item.pin, inside) +
      pair('STATE', item.state, inside) +
      pair('NEAREST RAILWAY STATION', item.railway_station, inside),
  );
  return (
    head +
    marks +
    letter +
    pairs +
    0.6 * em +
    Math.max(0, ...addresses) +
    documentsHeight(measure, documents)
  );
}

/** The height of page 2 at the class, in millimetres. */
export function page2PageHeightOf(
  text: LegacyPagesText,
  fit: PageFit,
  documents: readonly DocumentTableRow[],
): number {
  const measure = measureOf(fit);
  const { em, row, pair, table } = measure;
  const head = Math.max(BARCODE, row) + Math.max(CHECKSUM, pair('Name', text.name, 94)) + 2;
  const education = table(
    EDUCATION_COLUMNS,
    [
      EDUCATION_HEADS.map((cell) => ({ text: cell })),
      ...text.education.map((item) =>
        [item.examination, item.year, item.board, item.marks].map((cell) => ({ text: cell })),
      ),
    ],
    (column, line) => line > 0 && column > 0,
  );
  let lines = 0;
  for (let index = 0; index < text.lines.length; index += 2) {
    const heights = text.lines.slice(index, index + 2).map((line) => pair(line.label, line.value));
    lines += Math.max(...heights) + 0.4 * em;
  }
  const declarations = text.declarations.reduce(
    (sum, item) =>
      sum + measure.text([{ text: `${item.number} ${item.text}` }], PAGE_WIDTH) + 0.3 * em,
    0.6 * em + row + 0.3 * em,
  );
  const signature =
    0.9 * em +
    pair('Place', text.place) +
    0.45 * em +
    20.4 +
    measure.text([{ text: text.name, bold: true }], HALF) +
    row +
    0.45 * em;
  return (
    head +
    (row + 0.9 * em) +
    (0.9 * em + education) +
    (lines === 0 ? 0 : 0.6 * em + lines) +
    pair('Able to Speak, Read & Write', text.languages, PAGE_WIDTH) +
    pair('Religion', text.religion) +
    1.35 * em +
    (text.fee ? 2 * row + 0.9 * em : 0) +
    declarations +
    signature +
    documentsHeight(measure, documents)
  );
}

const LIMIT = PAGE_HEIGHT - RESERVE;

/**
 * The letter size of each page and the place of the table. The largest letters that fit win; with
 * the same size, the whole table on page 1 comes first, then the whole table on page 2, then a
 * table that starts on page 1 and goes on on page 2. null: the texts do not fit 2 pages.
 */
export function legacyPagesFitOf(text: LegacyPagesText): LegacyPagesFit | null {
  const { documents } = text;
  const count = documents.length;
  for (const [index, smallest] of PAGE_FITS.entries()) {
    const fits = PAGE_FITS.slice(0, index + 1);
    const page1Of = (rows: number) =>
      fits.find((fit) => page1HeightOf(text, fit, documents.slice(0, rows)) <= LIMIT);
    const page2Of = (rows: number) =>
      fits.find((fit) => page2PageHeightOf(text, fit, documents.slice(rows)) <= LIMIT);
    // As many rows as page 1 holds with the smallest letters of this step.
    let most = count;
    while (most > 0 && page1HeightOf(text, smallest, documents.slice(0, most)) > LIMIT) most -= 1;
    for (const rows of new Set([count, 0, most])) {
      const page1 = page1Of(rows);
      const page2 = page2Of(rows);
      if (page1 !== undefined && page2 !== undefined) {
        return { page1, page2, documentsOnPage1: rows };
      }
    }
  }
  return null;
}
