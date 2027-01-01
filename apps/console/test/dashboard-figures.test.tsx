// The view of the dashboard figures (components/dashboard/DashboardFigures.tsx), rendered on the
// server with no browser.
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { DashboardFigures, type DashboardState } from '../components/dashboard/DashboardFigures.js';
import type { StatisticsBody } from '../lib/admin-api.server.js';

const T0 = new Date('2026-12-08T10:00:00.000Z');

function before(seconds: number): string {
  return new Date(T0.getTime() - seconds * 1000).toISOString();
}

const KPSI26_BODY: StatisticsBody = {
  driveCode: 'kpsi26',
  calculatedAt: '2026-12-08T09:59:30.000Z',
  applications: 165,
  byStage: [{ value: 'application', count: 165 }],
  byState: [
    { value: 'submitted', count: 155 },
    { value: 'draft', count: 10 },
  ],
  byCategory: [
    { value: 'GEN', count: 127 },
    { value: 'SC', count: 35 },
    { value: null, count: 3 },
  ],
  byGender: [
    { value: 'M', count: 120 },
    { value: 'F', count: 42 },
    { value: null, count: 3 },
  ],
  byDistrict: [
    { value: 'DJL', count: 120 },
    { value: 'KOL', count: 42 },
    { value: null, count: 3 },
  ],
  byPost: [
    { value: 'SI', count: 162 },
    { value: null, count: 3 },
  ],
};

// The answer of TC-R1-24-41: a run with 0 applications.
const ZERO_BODY: StatisticsBody = {
  driveCode: 'kpc26',
  calculatedAt: '2026-12-08T09:59:50.000Z',
  applications: 0,
  byStage: [],
  byState: [],
  byCategory: [],
  byGender: [],
  byDistrict: [],
  byPost: [],
};

const CAPTIONS = [
  'Applications by stage',
  'Applications by state',
  'Applications by category',
  'Applications by gender',
  'Applications by district',
  'Applications by post',
];

function render(state: DashboardState, now: Date = T0): string {
  return renderToStaticMarkup(<DashboardFigures state={state} now={now.toISOString()} />);
}

function figures(stats: StatisticsBody): DashboardState {
  return { kind: 'figures', stats };
}

// The text of the markup: no tag and no attribute.
function textOf(html: string): string {
  return html.replace(/<[^>]*>/g, ' ');
}

// The body rows of each table: the cells as text.
function bodyRows(html: string): string[][][] {
  return Array.from(html.matchAll(/<tbody[^>]*>(.*?)<\/tbody>/g), (body) =>
    Array.from((body[1] ?? '').matchAll(/<tr[^>]*>(.*?)<\/tr>/g), (row) =>
      Array.from((row[1] ?? '').matchAll(/<td[^>]*>(.*?)<\/td>/g), (cell) =>
        textOf(cell[1] ?? '').trim(),
      ),
    ),
  );
}

// The figures of the figure row: [label, count].
function figureRow(html: string): [string, string][] {
  return Array.from(
    html.matchAll(/<dt>(.*?)<\/dt><dd>(.*?)<\/dd>/g),
    (m) => [m[1] ?? '', textOf(m[2] ?? '').trim()] as [string, string],
  );
}

describe('dashboard figures', () => {
  it('TC-R1-162-04 the tables show the names, not the codes', () => {
    const html = render(
      figures({
        ...KPSI26_BODY,
        byCategory: [
          { value: 'G', name: 'Unreserved (UR)', count: 160 },
          { value: 'EWS', count: 5 },
        ],
        byGender: [{ value: 'M', name: 'Male', count: 165 }],
        byDistrict: [{ value: '8', name: 'Darjeeling', count: 165 }],
        byPost: [{ value: 'SI', name: 'Sub-Inspector', count: 165 }],
      }),
    );
    expect(bodyRows(html).slice(2)).toEqual([
      [
        ['Unreserved (UR)', '160'],
        ['EWS', '5'],
      ],
      [['Male', '165']],
      [['Darjeeling', '165']],
      [['Sub-Inspector', '165']],
    ]);
  });

  it('TC-R1-24-53 (view) the figure row, the 6 tables in the order of the answer and the time', () => {
    const html = render(figures(KPSI26_BODY), new Date('2026-12-08T10:00:00.000Z'));
    expect(figureRow(html)).toEqual([
      ['Applications', '165'],
      ['Submitted', '155'],
      ['Draft', '10'],
    ]);
    expect(Array.from(html.matchAll(/<caption>(.*?)<\/caption>/g), (m) => m[1])).toEqual(CAPTIONS);
    expect(bodyRows(html)).toEqual([
      [['application', '165']],
      [
        ['Submitted', '155'],
        ['Draft', '10'],
      ],
      [
        ['GEN', '127'],
        ['SC', '35'],
        ['Not given', '3'],
      ],
      [
        ['M', '120'],
        ['F', '42'],
        ['Not given', '3'],
      ],
      [
        ['DJL', '120'],
        ['KOL', '42'],
        ['Other state', '3'],
      ],
      [
        ['SI', '162'],
        ['Not given', '3'],
      ],
    ]);
    for (const label of ['Stage', 'State', 'Category', 'Gender', 'District', 'Post']) {
      expect(html).toContain(`<th scope="col">${label}</th>`);
    }
    expect(html.match(/<th scope="col" class="rb-num">Applications<\/th>/g)).toHaveLength(6);
    expect(html).toContain('Calculated at 15:29 IST on 8 December 2026');
    expect(html).not.toContain('No figures yet');
  });

  it('TC-R1-24-56 a run with 0 applications shows 0 and 1 row "No applications" in each table', () => {
    const html = render(figures(ZERO_BODY));
    expect(figureRow(html)).toEqual([['Applications', '0']]);
    const tables = bodyRows(html);
    expect(tables).toHaveLength(6);
    for (const rows of tables) expect(rows).toEqual([['No applications', '0']]);
    expect(html).toContain('Calculated at 15:29 IST on 8 December 2026');
    expect(html).not.toContain('No figures yet');
    expect(html).not.toContain('rb-empty');
  });

  it('TC-R1-24-55 (view) a drive with no run shows the empty state only', () => {
    const html = render(figures({ ...ZERO_BODY, calculatedAt: null }));
    expect(html).toContain('<h3>No figures yet</h3>');
    expect(html).toContain(
      'The figures show here after the first calculation. The calculation runs each minute.',
    );
    for (const absent of ['<dl', '<table', 'Calculated at']) expect(html).not.toContain(absent);
    expect(textOf(html)).not.toMatch(/\b0\b/);
  });

  it('TC-R1-24-57 an empty list of drives shows the text only', () => {
    const html = render({ kind: 'no-drives' });
    expect(html).toContain('No drive is ready yet.');
    for (const absent of ['<select', '<dl', '<table']) expect(html).not.toContain(absent);
  });

  it('TC-R1-24-58 (view) the error state shows the error notice and no figure', () => {
    const html = render({ kind: 'error' });
    expect(html).toContain('rb-notice-danger');
    expect(html).toContain('The figures cannot be shown now. Try again in a minute.');
    for (const absent of ['<dl', '<table']) expect(html).not.toContain(absent);
  });

  it('TC-R1-24-59 the old-figures notice shows only after 300 s, with the figures', () => {
    const fresh = render(figures({ ...KPSI26_BODY, calculatedAt: before(300) }));
    expect(fresh).not.toContain('rb-notice-warning');
    expect(fresh).not.toContain('These figures were calculated');

    const old = render(figures({ ...KPSI26_BODY, calculatedAt: before(301) }));
    expect(old).toContain('rb-notice-warning');
    expect(old).toContain(
      'These figures were calculated at 15:24 IST. The calculation has not run since then.',
    );
    expect(figureRow(old)[0]).toEqual(['Applications', '165']);
    expect(old.match(/<table/g)).toHaveLength(6);
  });

  it('TC-R1-24-67 shows no invented figure and no count of today', () => {
    const html = render(figures(KPSI26_BODY));
    for (const absent of ['Registrations', 'Fee confirmed', 'Payments', 'today']) {
      expect(html, absent).not.toContain(absent);
    }
    const counts = new Set(
      [
        KPSI26_BODY.applications,
        ...[
          KPSI26_BODY.byStage,
          KPSI26_BODY.byState,
          KPSI26_BODY.byCategory,
          KPSI26_BODY.byGender,
          KPSI26_BODY.byDistrict,
          KPSI26_BODY.byPost,
        ].flatMap((list) => list.map((item) => item.count)),
      ].map(String),
    );
    // "Calculated at 15:29 IST on 8 December 2026"
    const timeParts = new Set(['15', '29', '8', '2026']);
    const runs =
      textOf(html)
        .replace(/(\d),(?=\d)/g, '$1')
        .match(/\d+/g) ?? [];
    expect(runs.length).toBeGreaterThan(0);
    for (const run of runs) expect(counts.has(run) || timeParts.has(run), run).toBe(true);
  });

  it('TC-R1-24-80 (view) a Bengali value of the statistics is in an element with lang="bn"', () => {
    const html = render(
      figures({
        ...KPSI26_BODY,
        applications: 169,
        byDistrict: [{ value: 'দার্জিলিং', count: 4 }, ...KPSI26_BODY.byDistrict],
        byPost: [{ value: 'কনস্টেবল', count: 4 }, ...KPSI26_BODY.byPost],
      }),
    );
    expect(html).toContain('<span lang="bn">দার্জিলিং</span>');
    expect(html).toContain('<span lang="bn">কনস্টেবল</span>');
    expect(html).not.toContain('<span lang="bn">DJL</span>');
  });
});
