// The read-only seat matrix of a version (R1-11, design §8.5), rendered on the server with no
// browser: the vertical, horizontal and gender tables of the posts with their total rows, and 1
// table by category for each post (lead answer Q4). Each number is in the Indian grouping.
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { SeatMatrixTable } from '../components/drives/SeatMatrixTable.js';
import type { SeatMatrixView, SeatPostView } from '../lib/admin-api.server.js';

const ENTITY: Readonly<Record<string, string>> = { amp: '&', lt: '<', gt: '>', quot: '"' };

// The text of an HTML part: a line break is " / ", no tags.
function textOf(html: string): string {
  return html
    .replace(/<br\/>/g, ' / ')
    .replace(/<[^>]*>/g, '')
    .replace(/&(amp|lt|gt|quot);/g, (_, name: string) => ENTITY[name] ?? '')
    .replace(/&#x27;/g, "'");
}

// The texts of the cells of each body row of each table of the HTML.
function bodyRows(html: string): string[][] {
  const bodies = Array.from(
    html.matchAll(/<tbody\b[^>]*>(.*?)<\/tbody>/g),
    (match) => match[1] ?? '',
  );
  return bodies.flatMap((body) =>
    Array.from(body.matchAll(/<tr\b[^>]*>(.*?)<\/tr>/g), (row) =>
      Array.from((row[1] ?? '').matchAll(/<td[^>]*>(.*?)<\/td>/g), (cell) => textOf(cell[1] ?? '')),
    ),
  );
}

// The HTML of the 1 table whose caption is the text, or undefined.
function tableHtml(html: string, caption: string): string | undefined {
  const tables = Array.from(html.matchAll(/<table[^>]*>(.*?)<\/table>/g), (m) => m[1] ?? '');
  const found = tables.filter((table) => table.includes(`<caption>${caption}</caption>`));
  if (found.length > 1) throw new Error(`2 tables have the caption ${caption}`);
  return found[0];
}

// The header texts of the table with the caption.
function headOf(html: string, caption: string): string[] {
  const table = tableHtml(html, caption) ?? '';
  const head = /<thead\b[^>]*>(.*?)<\/thead>/.exec(table)?.[1] ?? '';
  return Array.from(head.matchAll(/<th[^>]*>(.*?)<\/th>/g), (cell) => textOf(cell[1] ?? ''));
}

// The body rows of the table with the caption.
function rowsOf(html: string, caption: string): string[][] {
  return bodyRows(
    `<tbody>${/<tbody\b[^>]*>(.*?)<\/tbody>/.exec(tableHtml(html, caption) ?? '')?.[1] ?? ''}</tbody>`,
  );
}

const KINDS = ['exsm', 'cv', 'hg_nvf', 'msp', 'sports', 'others'] as const;

function cell(
  seats: number,
  horizontal: Partial<Record<(typeof KINDS)[number], number>>,
  byGender: { M: number; F: number; T: number } | null,
) {
  return {
    seats,
    horizontal: Object.fromEntries(KINDS.map((kind) => [kind, horizontal[kind] ?? 0])),
    byGender,
  };
}

const female = (seats: number) => ({ M: 0, F: seats, T: 0 });

// A literal copy of SM1_VIEW of @prb/drive-config/test-support (TC-R1-11-31).
const VIEW: SeatMatrixView = {
  horizontalKinds: [
    { code: 'exsm', names: { en: 'Ex-servicemen', bn: 'প্রাক্তন সৈনিক' } },
    { code: 'cv', names: { en: 'Civic volunteer', bn: 'সিভিক ভলান্টিয়ার' } },
    { code: 'hg_nvf', names: { en: 'Home guard / NVF', bn: 'হোমগার্ড / এনভিএফ' } },
    { code: 'msp', names: { en: 'MSP', bn: 'এমএসপি' } },
    { code: 'sports', names: { en: 'Sports', bn: 'খেলোয়াড়' } },
    { code: 'others', names: { en: 'Others', bn: 'অন্যান্য' } },
  ],
  posts: [
    {
      post: 'si',
      total: 100,
      vertical: { UR: 40, SC: 22, ST: 6, 'OBC-A': 10, 'OBC-B': 7, EWS: 15 },
      horizontal: { exsm: 3, cv: 6, hg_nvf: 2, msp: 1, sports: 1, others: 1 },
      byGender: null,
      names: { en: 'Sub-Inspector', bn: 'সাব-ইন্সপেক্টর' },
      cells: {
        UR: cell(40, { exsm: 2, cv: 4, hg_nvf: 2, sports: 1 }, null),
        SC: cell(22, { exsm: 1, cv: 2 }, null),
        ST: cell(6, {}, null),
        'OBC-A': cell(10, { msp: 1 }, null),
        'OBC-B': cell(7, {}, null),
        EWS: cell(15, { others: 1 }, null),
      },
    },
    {
      post: 'lsi',
      total: 20,
      vertical: { UR: 8, SC: 4, ST: 1, 'OBC-A': 2, 'OBC-B': 2, EWS: 3 },
      horizontal: { exsm: 0, cv: 1, hg_nvf: 0, msp: 0, sports: 0, others: 0 },
      byGender: { M: 0, F: 20, T: 0 },
      names: { en: 'Lady Sub-Inspector', bn: 'লেডি সাব-ইন্সপেক্টর' },
      cells: {
        UR: cell(8, { cv: 1 }, female(8)),
        SC: cell(4, {}, female(4)),
        ST: cell(1, {}, female(1)),
        'OBC-A': cell(2, {}, female(2)),
        'OBC-B': cell(2, {}, female(2)),
        EWS: cell(3, {}, female(3)),
      },
    },
  ],
  totals: {
    total: 120,
    vertical: { UR: 48, SC: 26, ST: 7, 'OBC-A': 12, 'OBC-B': 9, EWS: 18 },
    horizontal: { exsm: 3, cv: 7, hg_nvf: 2, msp: 1, sports: 1, others: 1 },
  },
};

// A literal copy of SO1_VIEW of @prb/drive-config/test-support (TC-R1-89-21): VIEW with 1 cell
// OBC in place of OBC-A and OBC-B (R1-89).
const SINGLE_VIEW: SeatMatrixView = {
  horizontalKinds: VIEW.horizontalKinds,
  posts: [
    {
      post: 'si',
      total: 100,
      vertical: { UR: 40, SC: 22, ST: 6, OBC: 17, EWS: 15 },
      horizontal: { exsm: 3, cv: 6, hg_nvf: 2, msp: 1, sports: 1, others: 1 },
      byGender: null,
      names: { en: 'Sub-Inspector', bn: 'সাব-ইন্সপেক্টর' },
      cells: {
        UR: cell(40, { exsm: 2, cv: 4, hg_nvf: 2, sports: 1 }, null),
        SC: cell(22, { exsm: 1, cv: 2 }, null),
        ST: cell(6, {}, null),
        OBC: cell(17, { msp: 1 }, null),
        EWS: cell(15, { others: 1 }, null),
      },
    },
    {
      post: 'lsi',
      total: 20,
      vertical: { UR: 8, SC: 4, ST: 1, OBC: 4, EWS: 3 },
      horizontal: { exsm: 0, cv: 1, hg_nvf: 0, msp: 0, sports: 0, others: 0 },
      byGender: { M: 0, F: 20, T: 0 },
      names: { en: 'Lady Sub-Inspector', bn: 'লেডি সাব-ইন্সপেক্টর' },
      cells: {
        UR: cell(8, { cv: 1 }, female(8)),
        SC: cell(4, {}, female(4)),
        ST: cell(1, {}, female(1)),
        OBC: cell(4, {}, female(4)),
        EWS: cell(3, {}, female(3)),
      },
    },
  ],
  totals: {
    total: 120,
    vertical: { UR: 48, SC: 26, ST: 7, OBC: 21, EWS: 18 },
    horizontal: { exsm: 3, cv: 7, hg_nvf: 2, msp: 1, sports: 1, others: 1 },
  },
};

const SI = 'Sub-Inspector (সাব-ইন্সপেক্টর)';
const LSI = 'Lady Sub-Inspector (লেডি সাব-ইন্সপেক্টর)';
const VERTICAL_HEAD = ['Post', 'Total', 'UR', 'SC', 'ST', 'OBC-A', 'OBC-B', 'EWS'];
const VERTICAL_ROWS = [
  [SI, '100', '40', '22', '6', '10', '7', '15'],
  [LSI, '20', '8', '4', '1', '2', '2', '3'],
  ['Total', '120', '48', '26', '7', '12', '9', '18'],
];
const GENDER_HEAD = ['Post', 'Male', 'Female', 'Third gender'];
const GENDER_ROWS = [
  [LSI, '0', '20', '0'],
  ['Total', '0', '20', '0'],
];
const NOT_GIVEN = ['Not given', 'Not given', 'Not given'];

const render = (view: SeatMatrixView | null) =>
  renderToStaticMarkup(<SeatMatrixTable seatMatrix={view} />);

describe('the seat matrix of a version', () => {
  it('TC-R1-11-41 the vertical, horizontal and gender tables with their totals (Review Focus line 4)', () => {
    const html = render(VIEW);
    expect(html).toContain('<h2 id="seat-matrix-heading">Seat matrix</h2>');
    expect(html).toContain('id="seat-matrix" aria-labelledby="seat-matrix-heading"');

    expect(headOf(html, 'Vertical seats')).toEqual(VERTICAL_HEAD);
    expect(rowsOf(html, 'Vertical seats')).toEqual(VERTICAL_ROWS);

    expect(headOf(html, 'Horizontal seats')).toEqual([
      'Post',
      'Ex-servicemen',
      'Civic volunteer',
      'Home guard / NVF',
      'MSP',
      'Sports',
      'Others',
    ]);
    expect(rowsOf(html, 'Horizontal seats')).toEqual([
      [SI, '3', '6', '2', '1', '1', '1'],
      [LSI, '0', '1', '0', '0', '0', '0'],
      ['Total', '3', '7', '2', '1', '1', '1'],
    ]);

    expect(headOf(html, 'Seats by gender')).toEqual(GENDER_HEAD);
    expect(rowsOf(html, 'Seats by gender')).toEqual(GENDER_ROWS);
    expect(html).toContain('<p>No gender split: Sub-Inspector</p>');

    expect(html).toContain('<span lang="bn">সাব-ইন্সপেক্টর</span>');
    expect(html).toContain('<span lang="bn">লেডি সাব-ইন্সপেক্টর</span>');
    const tables = Array.from(html.matchAll(/<table[^>]*>(.*?)<\/table>/g), (m) => m[1] ?? '');
    expect(tables).toHaveLength(5);
    for (const table of tables) {
      expect(table.match(/<caption>/g)).toHaveLength(1);
      const head = /<thead\b[^>]*>(.*?)<\/thead>/.exec(table)?.[1] ?? '';
      const ths = Array.from(head.matchAll(/<th\b[^>]*>/g), (m) => m[0]);
      expect(ths.length).toBeGreaterThan(0);
      for (const th of ths) expect(th).toContain('scope="col"');
    }
    expect(html).not.toMatch(/<(input|select|textarea|button|form)\b/);
  });

  it('TC-R1-11-41 (cells) 1 table by category for each post (lead answer Q4)', () => {
    const html = render(VIEW);
    const si = 'Seats of Sub-Inspector by category';
    expect(headOf(html, si)).toEqual([
      'Category',
      'Seats',
      'Ex-servicemen',
      'Civic volunteer',
      'Home guard / NVF',
      'MSP',
      'Sports',
      'Others',
      'Male',
      'Female',
      'Third gender',
    ]);
    const siRows = rowsOf(html, si);
    expect(siRows).toHaveLength(7);
    expect(siRows[0]).toEqual(['UR', '40', '2', '4', '2', '0', '1', '0', ...NOT_GIVEN]);
    expect(siRows.map((row) => row[0])).toEqual([
      'UR',
      'SC',
      'ST',
      'OBC-A',
      'OBC-B',
      'EWS',
      'Total',
    ]);
    expect(siRows[6]).toEqual(['Total', '100', '3', '6', '2', '1', '1', '1', ...NOT_GIVEN]);

    const lsiRows = rowsOf(html, 'Seats of Lady Sub-Inspector by category');
    expect(lsiRows).toHaveLength(7);
    expect(lsiRows[0]).toEqual(['UR', '8', '0', '1', '0', '0', '0', '0', '0', '8', '0']);
    expect(lsiRows[6]).toEqual(['Total', '20', '0', '1', '0', '0', '0', '0', '0', '20', '0']);
  });

  it('TC-R1-11-42 no seat matrix, the largest numbers and no horizontal kind', () => {
    // (a) No seat matrix: a text and no table.
    const none = render(null);
    expect(none).toContain('<h2 id="seat-matrix-heading">Seat matrix</h2>');
    expect(none).toContain('This version has no seat matrix.');
    expect(none).not.toContain('<table');

    // (b) 1000000 seats in the Indian grouping.
    const zero = { seats: 0, horizontal: { k01: 0 }, byGender: { M: 0, F: 0, T: 0 } };
    const big: SeatMatrixView = {
      horizontalKinds: [{ code: 'k01', names: { en: 'Kind one', bn: 'এক' } }],
      posts: [
        {
          post: 'p01',
          total: 1_000_000,
          vertical: { UR: 1_000_000, SC: 0, ST: 0, 'OBC-A': 0, 'OBC-B': 0, EWS: 0 },
          horizontal: { k01: 1_000_000 },
          byGender: { M: 1_000_000, F: 0, T: 0 },
          names: { en: 'Post one', bn: 'পদ এক' },
          cells: {
            UR: {
              seats: 1_000_000,
              horizontal: { k01: 1_000_000 },
              byGender: { M: 1_000_000, F: 0, T: 0 },
            },
            SC: zero,
            ST: zero,
            'OBC-A': zero,
            'OBC-B': zero,
            EWS: zero,
          },
        },
      ],
      totals: {
        total: 1_000_000,
        vertical: { UR: 1_000_000, SC: 0, ST: 0, 'OBC-A': 0, 'OBC-B': 0, EWS: 0 },
        horizontal: { k01: 1_000_000 },
      },
    };
    const bigHtml = render(big);
    expect(rowsOf(bigHtml, 'Vertical seats')).toEqual([
      ['Post one (পদ এক)', '10,00,000', '10,00,000', '0', '0', '0', '0', '0'],
      ['Total', '10,00,000', '10,00,000', '0', '0', '0', '0', '0'],
    ]);
    expect(rowsOf(bigHtml, 'Horizontal seats')).toEqual([
      ['Post one (পদ এক)', '10,00,000'],
      ['Total', '10,00,000'],
    ]);
    expect(rowsOf(bigHtml, 'Seats by gender')).toEqual([
      ['Post one (পদ এক)', '10,00,000', '0', '0'],
      ['Total', '10,00,000', '0', '0'],
    ]);
    expect(bigHtml).not.toContain('No gender split');

    // (c) No horizontal kind: no horizontal table and no kind column.
    const noKinds: SeatMatrixView = {
      horizontalKinds: [],
      posts: VIEW.posts.map((post) => ({
        ...post,
        horizontal: {},
        cells: Object.fromEntries(
          Object.entries(post.cells).map(([key, value]) => [key, { ...value, horizontal: {} }]),
        ) as SeatPostView['cells'],
      })),
      totals: { ...VIEW.totals, horizontal: {} },
    };
    const noKindsHtml = render(noKinds);
    expect(noKindsHtml).not.toContain('Horizontal seats');
    expect(rowsOf(noKindsHtml, 'Vertical seats')).toEqual(VERTICAL_ROWS);
    expect(rowsOf(noKindsHtml, 'Seats by gender')).toEqual(GENDER_ROWS);
    expect(headOf(noKindsHtml, 'Seats of Sub-Inspector by category')).toEqual([
      'Category',
      'Seats',
      'Male',
      'Female',
      'Third gender',
    ]);
  });

  it('TC-R1-11-42 (kind key) a kind with the code total does not replace a column (P12)', () => {
    const html = render({
      ...VIEW,
      horizontalKinds: [{ code: 'total', names: { en: 'Total kind', bn: 'মোট' } }],
      posts: VIEW.posts.slice(0, 1).map((post) => ({ ...post, horizontal: { total: 5 } })),
      totals: { ...VIEW.totals, horizontal: { total: 5 } },
    });
    expect(headOf(html, 'Horizontal seats')).toEqual(['Post', 'Total kind']);
    expect(rowsOf(html, 'Horizontal seats')[0]).toEqual([SI, '5']);
  });

  it('TC-R1-11-42 (no split) no gender table when no post has a split', () => {
    const html = render({
      ...VIEW,
      posts: VIEW.posts.slice(0, 1),
    });
    expect(html).not.toContain('Seats by gender');
    expect(html).toContain('<p>No gender split: Sub-Inspector</p>');
  });
});

describe('the seat matrix of a version with the single OBC form (R1-89)', () => {
  it('TC-R1-89-22 the tables of a single-form matrix have the column OBC (Review Focus line 4)', () => {
    const html = render(SINGLE_VIEW);
    expect(headOf(html, 'Vertical seats')).toEqual([
      'Post',
      'Total',
      'UR',
      'SC',
      'ST',
      'OBC',
      'EWS',
    ]);
    expect(rowsOf(html, 'Vertical seats')).toEqual([
      [SI, '100', '40', '22', '6', '17', '15'],
      [LSI, '20', '8', '4', '1', '4', '3'],
      ['Total', '120', '48', '26', '7', '21', '18'],
    ]);
    expect(rowsOf(html, 'Horizontal seats')).toEqual([
      [SI, '3', '6', '2', '1', '1', '1'],
      [LSI, '0', '1', '0', '0', '0', '0'],
      ['Total', '3', '7', '2', '1', '1', '1'],
    ]);
    expect(headOf(html, 'Seats by gender')).toEqual(GENDER_HEAD);
    expect(rowsOf(html, 'Seats by gender')).toEqual(GENDER_ROWS);
    const si = 'Seats of Sub-Inspector by category';
    expect(headOf(html, si)).toEqual([
      'Category',
      'Seats',
      'Ex-servicemen',
      'Civic volunteer',
      'Home guard / NVF',
      'MSP',
      'Sports',
      'Others',
      'Male',
      'Female',
      'Third gender',
    ]);
    expect(rowsOf(html, si)).toEqual([
      ['UR', '40', '2', '4', '2', '0', '1', '0', ...NOT_GIVEN],
      ['SC', '22', '1', '2', '0', '0', '0', '0', ...NOT_GIVEN],
      ['ST', '6', '0', '0', '0', '0', '0', '0', ...NOT_GIVEN],
      ['OBC', '17', '0', '0', '0', '1', '0', '0', ...NOT_GIVEN],
      ['EWS', '15', '0', '0', '0', '0', '0', '1', ...NOT_GIVEN],
      ['Total', '100', '3', '6', '2', '1', '1', '1', ...NOT_GIVEN],
    ]);
    const lsiRows = rowsOf(html, 'Seats of Lady Sub-Inspector by category');
    expect(lsiRows).toHaveLength(6);
    expect(lsiRows[3]).toEqual(['OBC', '4', '0', '0', '0', '0', '0', '0', '0', '4', '0']);
    expect(html).not.toContain('OBC-A');
    expect(html).not.toContain('OBC-B');
    expect(html).toContain('<span lang="bn">সাব-ইন্সপেক্টর</span>');

    const tables = Array.from(html.matchAll(/<table[^>]*>(.*?)<\/table>/g), (m) => m[1] ?? '');
    expect(tables).toHaveLength(5);
    for (const table of tables) {
      expect(table.match(/<caption>/g)).toHaveLength(1);
      const head = /<thead\b[^>]*>(.*?)<\/thead>/.exec(table)?.[1] ?? '';
      const ths = Array.from(head.matchAll(/<th\b[^>]*>/g), (m) => m[0]);
      expect(ths.length).toBeGreaterThan(0);
      for (const th of ths) expect(th).toContain('scope="col"');
    }
    expect(html).not.toMatch(/<(input|select|textarea|button|form)\b/);
  });

  it('TC-R1-89-23 (a) the split form stays', () => {
    const html = render(VIEW);
    expect(headOf(html, 'Vertical seats')).toEqual(VERTICAL_HEAD);
    expect(rowsOf(html, 'Vertical seats')).toEqual(VERTICAL_ROWS);
    expect(rowsOf(html, 'Seats of Sub-Inspector by category').map((row) => row[0])).toEqual([
      'UR',
      'SC',
      'ST',
      'OBC-A',
      'OBC-B',
      'EWS',
      'Total',
    ]);
    expect(headOf(html, 'Vertical seats')).not.toContain('OBC');
  });

  it('TC-R1-89-23 (b) the largest numbers of a single-form matrix', () => {
    const zero = { seats: 0, horizontal: { k01: 0 }, byGender: { M: 0, F: 0, T: 0 } };
    const html = render({
      horizontalKinds: [{ code: 'k01', names: { en: 'k01', bn: 'এক' } }],
      posts: [
        {
          post: 'p01',
          total: 1_000_000,
          vertical: { UR: 0, SC: 0, ST: 0, OBC: 1_000_000, EWS: 0 },
          horizontal: { k01: 1_000_000 },
          byGender: { M: 1_000_000, F: 0, T: 0 },
          names: { en: 'p01', bn: 'পদ এক' },
          cells: {
            UR: zero,
            SC: zero,
            ST: zero,
            OBC: {
              seats: 1_000_000,
              horizontal: { k01: 1_000_000 },
              byGender: { M: 1_000_000, F: 0, T: 0 },
            },
            EWS: zero,
          },
        },
      ],
      totals: {
        total: 1_000_000,
        vertical: { UR: 0, SC: 0, ST: 0, OBC: 1_000_000, EWS: 0 },
        horizontal: { k01: 1_000_000 },
      },
    });
    expect(headOf(html, 'Vertical seats')).toEqual([
      'Post',
      'Total',
      'UR',
      'SC',
      'ST',
      'OBC',
      'EWS',
    ]);
    expect(rowsOf(html, 'Vertical seats')).toEqual([
      ['p01 (পদ এক)', '10,00,000', '0', '0', '0', '10,00,000', '0'],
      ['Total', '10,00,000', '0', '0', '0', '10,00,000', '0'],
    ]);
    const byCategory = 'Seats of p01 by category';
    expect(headOf(html, byCategory)).toEqual([
      'Category',
      'Seats',
      'k01',
      'Male',
      'Female',
      'Third gender',
    ]);
    expect(rowsOf(html, byCategory)[3]).toEqual([
      'OBC',
      '10,00,000',
      '10,00,000',
      '10,00,000',
      '0',
      '0',
    ]);
  });

  it('TC-R1-89-23 (c) no matrix', () => {
    const html = render(null);
    expect(html).toContain('This version has no seat matrix.');
    expect(html).not.toContain('<table');
  });
});
