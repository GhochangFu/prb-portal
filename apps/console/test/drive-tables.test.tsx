// The display logic of the tables of the drive configuration pages (components/drives/*), rendered
// on the server with no browser: the cell of each value, the word of each state and each result,
// and the text of a value of an unknown form.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { ChangeTable } from '../components/drives/ChangeTable.js';
import { RecheckTables, recheckStateWord } from '../components/drives/RecheckTables.js';
import { candidateSummary, TestCandidateTable } from '../components/drives/TestCandidateTable.js';
import { VersionTable } from '../components/drives/VersionTable.js';
import type {
  CompareChange,
  RecheckView,
  VersionEntry,
  VersionView,
} from '../lib/admin-api.server.js';
import { stateWord } from '../lib/drive-view.js';
import { DRIVE_WORDS } from '../lib/messages.js';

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

function changeRows(
  section: Parameters<typeof ChangeTable>[0]['section'],
  changes: CompareChange[],
) {
  return bodyRows(
    renderToStaticMarkup(<ChangeTable section={section} changes={changes} from={1} to={4} />),
  );
}

describe('the compare table of a section', () => {
  it('TC-R1-29-78 (cells) the item has no list index, and the value form follows the path', () => {
    expect(
      changeRows('fees', [
        {
          path: 'rules.fee.rows[2].amountPaise',
          item: 'fee row[2]',
          change: 'changed',
          old: 17000,
          new: 18000,
        },
        { path: 'esahaj.chargePaise', item: 'e-Sahaj', change: 'added', new: 2500 },
        { path: 'esahaj.enabled', item: 'e-Sahaj', change: 'changed', old: true, new: false },
        { path: 'rules.fee.rows[0].amountPaise', item: 'fee row[0]', change: 'removed', old: -5 },
      ]),
    ).toEqual([
      ['fee row 2 / amountPaise', 'Changed', '₹170', '₹180'],
      ['e-Sahaj / chargePaise', 'Added', 'Not set', '₹25'],
      ['e-Sahaj / enabled', 'Changed', 'Yes', 'No'],
      ['fee row 0 / amountPaise', 'Removed', '-5', 'Not set'],
    ]);
  });

  it('TC-R1-29-71 (cells) a date-time is in IST only in the section of the dates', () => {
    const change: CompareChange = {
      path: 'closesAt',
      item: 'closesAt',
      change: 'changed',
      old: '2024-03-31T23:59:59+05:30',
      new: '2024-04-15T23:59:59+05:30',
    };
    expect(changeRows('dates', [change])).toEqual([
      ['closesAt', 'Changed', '31 March 2024, 11:59:59 pm IST', '15 April 2024, 11:59:59 pm IST'],
    ]);
    expect(changeRows('other', [change])).toEqual([
      ['closesAt', 'Changed', '2024-03-31T23:59:59+05:30', '2024-04-15T23:59:59+05:30'],
    ]);
    // A fee amount out of the section of the fees is a plain number.
    expect(
      changeRows('eligibility', [
        { path: 'rules.fee.base', item: 'rules', change: 'changed', old: 17000, new: 18000 },
      ]),
    ).toEqual([['rules / fee.base', 'Changed', '17000', '18000']]);
  });

  it('TC-R1-29-78 (cells) a list, an object and a Bengali text are not raw JSON', () => {
    const html = renderToStaticMarkup(
      <ChangeTable
        section="form"
        from={1}
        to={4}
        changes={[
          {
            path: 'rules.form.fields[3].options[1].label.bn',
            item: 'field category',
            change: 'changed',
            old: 'শ্রেণি',
            new: 'সামাজিক শ্রেণি',
          },
          {
            path: 'rules.form.fields[4]',
            item: 'field[4]',
            change: 'moved',
            old: { a: 1 },
            new: [1],
          },
        ]}
      />,
    );
    expect(bodyRows(html)).toEqual([
      ['field category / options 1.label.bn', 'Changed', 'শ্রেণি', 'সামাজিক শ্রেণি'],
      [
        'field 4',
        'Changed',
        'Changed (see the configuration file)',
        'Changed (see the configuration file)',
      ],
    ]);
    expect(html).toContain('<span lang="bn">সামাজিক শ্রেণি</span>');
    expect(html).toContain('Form fields: the changes from version 1 to version 4');
  });
});

const NO_LABELS: VersionView['labels'] = { fields: {}, documents: {} };

const PASSED: VersionView['testCandidates'] = {
  status: 'passed',
  total: 5,
  passed: 5,
  failed: 0,
  results: [
    'not a result',
    {
      id: 'C-02',
      overall: 'eligible',
      fee: { online: 17000, esahaj: 19300 },
      visibleFields: ['name_en', 'birth_date', 'category'],
      requiredDocuments: ['photo'],
    },
    { overall: 'unknown', fee: { code: 'no_fee_rule' } },
    { id: 'C-04', overall: 'weird', fee: { online: -1 }, visibleFields: 'x' },
    {
      id: 'C-05',
      overall: 'not_eligible',
      fee: { online: 17000, esahaj: 'x' },
      visibleFields: [],
      requiredDocuments: ['ছবি'],
    },
    { id: 7, overall: 'eligible', fee: null, visibleFields: [1], requiredDocuments: ['a', 2] },
  ],
};

describe('the table of the test candidates', () => {
  it('TC-R1-29-75 (cells) a result of an unknown form shows "Not shown", never raw JSON', () => {
    expect(
      bodyRows(renderToStaticMarkup(<TestCandidateTable report={PASSED} labels={NO_LABELS} />)),
    ).toEqual([
      ['Candidate 1', 'Not shown', 'Not shown', 'Not shown', 'Not shown'],
      ['C-02', 'Eligible', '₹170 online, ₹193 e-Sahaj', 'name_enbirth_datecategory', 'photo'],
      ['Candidate 3', 'Unknown', 'No fee rule applies', 'Not shown', 'Not shown'],
      ['C-04', 'Not shown', 'Not shown', 'Not shown', 'Not shown'],
      ['C-05', 'Not eligible', '₹170 online', 'None', 'ছবি'],
      ['Candidate 6', 'Eligible', 'Not shown', 'Not shown', 'Not shown'],
    ]);
  });

  it('TC-R1-29-75 (cells) the fields shown and the documents required of each candidate (design §8.4 point 2)', () => {
    const html = renderToStaticMarkup(<TestCandidateTable report={PASSED} labels={NO_LABELS} />);
    // 1 list item for each field and each document; a Bengali value has lang="bn".
    expect(html).toContain('<ul><li>name_en</li><li>birth_date</li><li>category</li></ul>');
    expect(html).toContain('<ul><li>photo</li></ul>');
    expect(html).toContain('<ul><li><span lang="bn">ছবি</span></li></ul>');
    // The 2 columns are lists, not numbers.
    expect(html).not.toContain('rb-num');
    expect(html).toContain('<caption');
    expect(html).toContain('scope="col"');
  });

  it('TC-R1-29-75 (summary) the summary line of each status', () => {
    const report = (
      status: VersionView['testCandidates']['status'],
      total: number,
      failed = 0,
    ): VersionView['testCandidates'] => ({
      status,
      total,
      passed: total - failed,
      failed,
      results: [],
    });
    expect(candidateSummary(report('missing', 0))).toBe('This version has no test candidates.');
    expect(candidateSummary(report('passed', 1))).toBe(
      'The test candidate passes with this version.',
    );
    expect(candidateSummary(report('passed', 1950))).toBe(
      'The 1,950 test candidates pass with this version.',
    );
    expect(candidateSummary(report('failed', 195, 2))).toBe(
      'Test candidates that do not pass with this version: 2 of 195.',
    );
    const html = renderToStaticMarkup(
      <TestCandidateTable report={report('missing', 0)} labels={NO_LABELS} />,
    );
    expect(html).not.toContain('<table');
  });
});

const LABELS: VersionView['labels'] = {
  fields: {
    birth_date: { en: 'Date of birth', bn: 'জন্ম তারিখ' },
    gender: { en: 'Gender', bn: 'লিঙ্গ' },
  },
  documents: { photo: { en: 'Photograph', bn: 'ছবি' } },
};

// A passed report with `count` results C-1 to C-<count>.
function manyResults(count: number): VersionView['testCandidates'] {
  return {
    status: 'passed',
    total: count,
    passed: count,
    failed: 0,
    results: Array.from({ length: count }, (_, index) => ({
      id: `C-${String(index + 1)}`,
      overall: 'eligible',
      fee: { online: 17000 },
      visibleFields: ['birth_date'],
      requiredDocuments: [],
    })),
  };
}

// The texts of the captions of the HTML.
function captionsOf(html: string): string[] {
  return Array.from(html.matchAll(/<caption>(.*?)<\/caption>/g), (match) => textOf(match[1] ?? ''));
}

describe('the labels and the fold of the test candidates', () => {
  it('TC-R1-29-94 (cells) a known ID shows its English and Bengali labels, an unknown ID shows the ID', () => {
    const html = renderToStaticMarkup(
      <TestCandidateTable
        labels={LABELS}
        report={{
          status: 'passed',
          total: 2,
          passed: 2,
          failed: 0,
          results: [
            {
              id: 'C-1',
              overall: 'eligible',
              fee: { online: 17000 },
              visibleFields: ['birth_date', 'gender', 'no_such_field', 'toString'],
              requiredDocuments: ['photo', 'birth_date', 'no_such_document'],
            },
            {
              id: 'C-2',
              overall: 'eligible',
              fee: { online: 17000 },
              visibleFields: [],
              requiredDocuments: [],
            },
          ],
        }}
      />,
    );
    expect(html).toContain(
      '<ul><li>Date of birth (<span lang="bn">জন্ম তারিখ</span>)</li><li>Gender (<span lang="bn">লিঙ্গ</span>)</li><li>no_such_field</li><li>toString</li></ul>',
    );
    // A field label is not a document label.
    expect(html).toContain(
      '<ul><li>Photograph (<span lang="bn">ছবি</span>)</li><li>birth_date</li><li>no_such_document</li></ul>',
    );
    expect(bodyRows(html)[1]).toEqual(['C-2', 'Eligible', '₹170 online', 'None', 'None']);
  });

  it('TC-R1-29-95 (fold) the first 20 candidates in the table, the others in a details element', () => {
    const html = renderToStaticMarkup(
      <TestCandidateTable report={manyResults(27)} labels={LABELS} />,
    );
    // No row is lost, in the order of the report.
    expect(bodyRows(html).map((row) => row[0])).toEqual(
      Array.from({ length: 27 }, (_, index) => `C-${String(index + 1)}`),
    );
    const [first, rest] = html.split('<details');
    expect(bodyRows(first ?? '')).toHaveLength(20);
    expect(bodyRows(rest ?? '')).toHaveLength(7);
    expect(rest).toMatch(/^><summary>Show the other 7 test candidates<\/summary>/);
    // Each table has its own caption (and the label of its region).
    expect(captionsOf(html)).toEqual([
      'Results of the test candidates',
      'Test candidates 21 to 27',
    ]);
    expect(html).toContain('aria-label="Test candidates 21 to 27"');
    expect(html.match(/<details>/g)).toHaveLength(1);
  });

  it('TC-R1-29-95 (fold) 20 candidates or fewer have no details element', () => {
    const html = renderToStaticMarkup(
      <TestCandidateTable report={manyResults(20)} labels={LABELS} />,
    );
    expect(bodyRows(html)).toHaveLength(20);
    expect(html).not.toContain('<details');
    const one = renderToStaticMarkup(
      <TestCandidateTable report={manyResults(21)} labels={LABELS} />,
    );
    expect(textOf(one)).toContain('Show the other test candidate');
    expect(captionsOf(one)).toEqual(['Results of the test candidates', 'Test candidate 21']);
  });
});

const RECHECK: RecheckView = {
  recheckId: '12',
  driveCode: 'kp_cons_2024',
  fromVersion: 1,
  toVersion: 2,
  state: 'awaiting_approval',
  madeAt: '2026-12-08T10:00:00.000Z',
  checked: 9,
  notEligibleCount: 1001,
  feeChangedCount: 3,
  otherVersionCount: 1234567,
  total: null,
  cancelled: 0,
  undecided: 0,
  late: 0,
  changedSince: null,
  notEligible: [
    {
      applicationId: 'A-0001',
      status: 'draft',
      ageResult: 'over_age',
      failedRules: ['R1', 2, 'R3'],
    },
    { applicationId: 'A-0002', status: 'submitted', ageResult: 'unknown', failedRules: [] },
    { applicationId: 'A-0003', status: 'weird', ageResult: 5, failedRules: [] },
  ],
  feeChanges: [
    {
      applicationId: 'A-0004',
      status: 'submitted',
      channel: 'esahaj',
      oldFee: 19300,
      newFee: 20300,
      differencePaise: 1000,
    },
    {
      applicationId: 'A-0005',
      status: 'draft',
      channel: 'online',
      oldFee: 18000,
      newFee: 17000,
      differencePaise: -1000,
    },
    {
      applicationId: 'A-0006',
      status: 'draft',
      channel: 'kiosk',
      oldFee: 17000,
      newFee: { code: 'no_esahaj_fee' },
      differencePaise: null,
    },
  ],
};

describe('the tables of a re-check', () => {
  it('TC-R1-29-77 (cells) each word of the 2 lists, and "Not shown" for an unknown value', () => {
    const html = renderToStaticMarkup(<RecheckTables recheck={RECHECK} />);
    expect(bodyRows(html)).toEqual([
      ['A-0001', 'Draft', 'Over the age limit', 'R1, R3'],
      ['A-0002', 'Submitted', 'Unknown', 'Not shown'],
      ['A-0003', 'Not shown', 'Not shown', 'Not shown'],
      ['A-0004', 'Submitted', 'e-Sahaj', '₹193', '₹203', '₹10 higher'],
      ['A-0005', 'Draft', 'Online', '₹180', '₹170', '₹10 lower'],
      ['A-0006', 'Draft', 'Not shown', '₹170', 'No e-Sahaj fee applies', 'Not shown'],
    ]);
    const text = textOf(html);
    expect(text).toContain('Applications that are not eligible now (1,001)');
    // The answer has 3 of the 1001 entries: the list is cut.
    expect(text.match(/The first 1000 are shown\./g)).toHaveLength(1);
    expect(text).toContain(
      'Applications of another configuration version (not checked): 12,34,567',
    );
  });

  it('TC-R1-29-77 (cells) a list with no entry shows "None" and no table', () => {
    const html = renderToStaticMarkup(
      <RecheckTables
        recheck={{
          ...RECHECK,
          notEligibleCount: 0,
          notEligible: [],
          feeChangedCount: 0,
          feeChanges: [],
        }}
      />,
    );
    expect(html).not.toContain('<table');
    expect(textOf(html).match(/None/g)).toHaveLength(2);
    expect(html).not.toContain('The first 1000 are shown.');
  });

  it('TC-R1-29-77 (states) the word of each state of a re-check, as the state of the version', () => {
    expect(
      ['awaiting_approval', 'approved', 'refused', 'stale', 'toString'].map(recheckStateWord),
    ).toEqual([
      'Waiting for re-check approval',
      'Approved',
      'Refused',
      'Replaced by a new list',
      'Unknown',
    ]);
    // The re-check waits: the 2 pages show the same text.
    expect(recheckStateWord('awaiting_approval')).toBe(stateWord('awaiting_recheck'));
  });

  it('TC-R1-29-71 (words) a value that is not known has 1 word on each drive page', () => {
    expect(DRIVE_WORDS.candidateResult.unknown).toBe('Unknown');
    expect(DRIVE_WORDS.age.unknown).toBe('Unknown');
    expect(stateWord('weird')).toBe('Unknown');
    const source = readFileSync(
      fileURLToPath(new URL('../lib/messages.ts', import.meta.url)),
      'utf8',
    );
    expect(source).not.toMatch(/not known/i);
  });
});

const ENTRY: VersionEntry = {
  version: 2,
  state: 'prepared',
  contentHash: 'a'.repeat(64),
  recordedAt: '2026-12-08T09:00:00.000Z',
  preparedBy: { id: 'p1', name: 'সৌরভ পাল' },
  preparedAt: '2026-12-08T09:10:00.000Z',
  decidedBy: null,
  decidedAt: null,
  refusalReason: null,
  publishedBy: null,
  publishedAt: null,
  liveAt: null,
  withdrawnBy: null,
  withdrawnAt: null,
  withdrawalReason: null,
};

function hrefsOf(html: string): string[] {
  return Array.from(html.matchAll(/<a [^>]*href="([^"]*)"/g), (match) => match[1] ?? '');
}

const FEE_LINK = 'Download the full list of fee differences (CSV)';
const NOT_ELIGIBLE_LINK = 'Download the full list of applications that are not eligible now (CSV)';
const FEE_HREF = '/drives/kp_cons_2024/versions/2/recheck/export?list=fee_changes';
const NOT_ELIGIBLE_HREF = '/drives/kp_cons_2024/versions/2/recheck/export?list=not_eligible';

describe('the download links of a re-check (R1-55)', () => {
  const fees = RECHECK.feeChanges;
  const four = [...fees, { ...fees[0], applicationId: 'A-0007' }] as RecheckView['feeChanges'];

  it('TC-R1-55-15 a download link under each list with a count above 0', () => {
    // (a) No entry that is not eligible, 4 fee differences.
    const a = renderToStaticMarkup(
      <RecheckTables
        recheck={{
          ...RECHECK,
          notEligibleCount: 0,
          notEligible: [],
          feeChangedCount: 4,
          feeChanges: four,
        }}
      />,
    );
    expect(hrefsOf(a)).toEqual([FEE_HREF]);
    expect(a.match(/<a /g)).toHaveLength(1);
    const link = `<a class="rb-btn rb-btn-secondary" href="${FEE_HREF}">${FEE_LINK}</a>`;
    expect(a).toContain(link);
    // The link comes after the fee table; the not-eligible section has "None" and no link.
    expect(a.indexOf(link)).toBeGreaterThan(a.lastIndexOf('</table>'));
    const notEligibleSection = a.slice(0, a.indexOf('id="recheck-fees"'));
    expect(textOf(notEligibleSection)).toContain('None');
    expect(notEligibleSection).not.toContain('export');

    // (b) 2 entries that are not eligible, no fee difference.
    const b = renderToStaticMarkup(
      <RecheckTables
        recheck={{
          ...RECHECK,
          notEligibleCount: 2,
          notEligible: RECHECK.notEligible.slice(0, 2),
          feeChangedCount: 0,
          feeChanges: [],
        }}
      />,
    );
    expect(hrefsOf(b)).toEqual([NOT_ELIGIBLE_HREF]);
    expect(b).toContain(
      `<a class="rb-btn rb-btn-secondary" href="${NOT_ELIGIBLE_HREF}">${NOT_ELIGIBLE_LINK}</a>`,
    );
    expect(b.slice(b.indexOf('id="recheck-fees"'))).not.toContain('<a ');

    // (c) 1001 fee differences, 1000 in the answer: the cut text and the fee link.
    const thousand = Array.from({ length: 1000 }, (_, i) => ({
      ...fees[0],
      applicationId: `A-${String(i).padStart(5, '0')}`,
    })) as RecheckView['feeChanges'];
    const c = renderToStaticMarkup(
      <RecheckTables
        recheck={{
          ...RECHECK,
          notEligibleCount: 0,
          notEligible: [],
          feeChangedCount: 1001,
          feeChanges: thousand,
        }}
      />,
    );
    expect(textOf(c)).toContain('The first 1000 are shown.');
    expect(hrefsOf(c)).toEqual([FEE_HREF]);

    // (d) A refused list keeps the link.
    const d = renderToStaticMarkup(
      <RecheckTables
        recheck={{
          ...RECHECK,
          state: 'refused',
          notEligibleCount: 0,
          notEligible: [],
          feeChangedCount: 4,
          feeChanges: four,
        }}
      />,
    );
    expect(hrefsOf(d)).toEqual([FEE_HREF]);

    // Both lists: 2 links. No link holds a token, a hash or an ID.
    const both = renderToStaticMarkup(<RecheckTables recheck={RECHECK} />);
    expect(hrefsOf(both)).toEqual([NOT_ELIGIBLE_HREF, FEE_HREF]);
    for (const href of [a, b, c, d, both].flatMap(hrefsOf)) {
      expect(href).not.toMatch(/token|[0-9a-f]{64}|[0-9a-f]{8}-[0-9a-f]{4}-/i);
    }
  });
});

describe('the version table of a drive', () => {
  it('TC-R1-56-16 (table) VersionTable shows Withdrawn', () => {
    const html = renderToStaticMarkup(
      <VersionTable
        code="kp_cons_2024"
        versions={[
          {
            ...ENTRY,
            state: 'withdrawn',
            withdrawnBy: { id: 'sa3', name: 'সৌরভ পাল' },
            withdrawnAt: '2026-12-16T10:15:00+05:30',
            withdrawalReason: 'বিজ্ঞাপন বাতিল',
          },
        ]}
      />,
    );
    expect(bodyRows(html)[0]).toContain('Withdrawn');
  });

  it('TC-R1-29-73 (cells) the state word, the persons and the publish time', () => {
    const html = renderToStaticMarkup(
      <VersionTable
        code="kp_cons_2024"
        versions={[
          ENTRY,
          {
            ...ENTRY,
            version: 1,
            state: 'published',
            preparedBy: { id: 'p2', name: 'RINA DAS' },
            decidedBy: { id: 'p3', name: 'TAPAS GHOSH' },
            publishedAt: '2026-12-08T04:30:00.000Z',
            liveAt: '2026-12-08T04:30:00.000Z',
          },
        ]}
      />,
    );
    expect(bodyRows(html)).toEqual([
      ['View version 2', 'Prepared', 'সৌরভ পাল', 'None', 'None', 'None'],
      [
        'View version 1',
        'Published',
        'RINA DAS',
        'TAPAS GHOSH',
        '8 December 2026, 10:00:00 am IST',
        '8 December 2026, 10:00:00 am IST',
      ],
    ]);
    expect(html).toContain('<span lang="bn">সৌরভ পাল</span>');
    expect(html).toContain(
      '<a class="rb-console-open" href="/drives/kp_cons_2024/versions/2">View version 2</a>',
    );
  });

  it('TC-R1-29-89 (cells) the time of the publish request and the time the version went live are 2 facts', () => {
    const html = renderToStaticMarkup(
      <VersionTable
        code="kp_cons_2024"
        versions={[
          {
            ...ENTRY,
            version: 2,
            state: 'awaiting_recheck',
            publishedBy: { id: 'p2', name: 'TAPAS GHOSH' },
            publishedAt: '2026-12-08T05:30:00.000Z',
            liveAt: null,
          },
          {
            ...ENTRY,
            version: 1,
            state: 'superseded',
            publishedBy: { id: 'p1', name: 'RINA DAS' },
            publishedAt: '2026-12-08T04:30:00.000Z',
            liveAt: '2026-12-08T04:40:00.000Z',
          },
        ]}
      />,
    );
    const heads = Array.from(
      html.matchAll(/<th scope="col"[^>]*>(.*?)<\/th>/g),
      (match) => match[1],
    );
    expect(heads).toEqual([
      'Version',
      'State',
      'Prepared by',
      'Approved or refused by',
      'Publish requested',
      'Went live',
    ]);
    expect(bodyRows(html).map((row) => [row[1], ...row.slice(4)])).toEqual([
      // It never went live: "None".
      ['Waiting for re-check approval', '8 December 2026, 11:00:00 am IST', 'None'],
      // Superseded: the time it went live, and the state word says it is replaced.
      ['Replaced', '8 December 2026, 10:00:00 am IST', '8 December 2026, 10:10:00 am IST'],
    ]);
  });
});
