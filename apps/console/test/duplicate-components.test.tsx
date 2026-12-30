// The components of the duplicate-check pages (R1-26 Tasks 11 and 12), rendered on the server with
// no browser: the filter form and the list table of the queue page; the pair table, the action
// forms (the errors of the act route, with no JavaScript) and the notice of the pair page.
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { DuplicateNotice } from '../components/duplicates/DuplicateNotice.js';
import { PairActionForm } from '../components/duplicates/PairActionForm.js';
import { PairTable } from '../components/duplicates/PairTable.js';
import { QueueFilterForm } from '../components/duplicates/QueueFilterForm.js';
import { QueueTable } from '../components/duplicates/QueueTable.js';
import { ReopenedNote } from '../components/duplicates/ReopenedNote.js';
import {
  DUPLICATE_NOTICES,
  pairFormErrors,
  pairRows,
  type DuplicatePairAnswer,
  type DuplicateQueueAnswer,
} from '../lib/duplicate-view.js';

const ID_1 = '0b7f3c1e-2d4a-4b5c-8d6e-7f8091a2b3c4';
const ID_2 = '1c8a4d2f-3e5b-4c6d-9e7f-8091a2b3c4d5';

const ITEMS: DuplicateQueueAnswer['items'] = [
  {
    id: ID_1,
    status: 'open',
    detectedAt: '2026-11-01T10:00:00.000Z',
    score: 95,
    accounts: [
      {
        registrationNo: 'R26-000001',
        name: 'ANANYA MONDAL',
        fatherName: 'SUBRATA MONDAL',
        motherName: 'MITA MONDAL',
      },
      {
        registrationNo: 'R26-000002',
        name: 'অনন্যা মণ্ডল',
        fatherName: null,
        motherName: null,
      },
    ],
  },
  {
    id: ID_2,
    status: 'not_duplicate',
    detectedAt: '2026-12-15T18:29:59.000Z',
    score: 81,
    accounts: [
      { registrationNo: 'R26-000003', name: '<b>X</b>', fatherName: null, motherName: null },
      { registrationNo: 'R26-000004', name: 'RAHIM SHEIKH', fatherName: null, motherName: null },
    ],
  },
];

// The texts of the elements that match the pattern (the tags inside are removed).
function texts(html: string, pattern: RegExp): string[] {
  return Array.from(html.matchAll(pattern), (match) => (match[1] ?? '').replace(/<[^>]*>/g, ''));
}

describe('the components of the duplicate queue page', () => {
  it('TC-R1-26-56 (table) the list table shows each pair with its link', () => {
    const html = renderToStaticMarkup(<QueueTable items={ITEMS} />);
    expect(texts(html, /<caption[^>]*>(.*?)<\/caption>/g)).toEqual(['Duplicate pairs']);
    expect(texts(html, /<th scope="col"[^>]*>(.*?)<\/th>/g)).toEqual([
      'Detected',
      'Candidate 1',
      'Candidate 2',
      'Score',
      'State',
      'Pair',
    ]);
    expect(html.match(/<tbody[^>]*>.*<\/tbody>/s)?.[0].match(/<tr[\s>]/g)).toHaveLength(2);
    expect(html).toContain('1 Nov 2026, 15:30:00 IST');
    expect(html).toContain('15 Dec 2026, 23:59:59 IST');
    expect(html).toContain(`href="/duplicates/${ID_1}"`);
    expect(html).toContain(`href="/duplicates/${ID_2}"`);
    expect(texts(html, /<a [^>]*>(.*?)<\/a>/g)).toEqual([
      'View the pair of R26-000001 and R26-000002',
      'View the pair of R26-000003 and R26-000004',
    ]);
    expect(html).toContain('R26-000001');
    expect(html).toContain('ANANYA MONDAL');
    expect(html).toContain('95 of 100');
    expect(html).toContain('>Open<');
    expect(html).toContain('>Not the same person<');
    // lang="bn" only on the Bengali name.
    expect(Array.from(html.matchAll(/lang="bn"[^>]*>([^<]*)</g), (m) => m[1])).toEqual([
      'অনন্যা মণ্ডল',
    ]);
    // No value is used as HTML.
    expect(html).not.toContain('<b>X</b>');
    expect(html).toContain('&lt;b&gt;X&lt;/b&gt;');
  });

  it('TC-R1-26-57 (form) the filter form keeps the values and has the drive options', () => {
    const html = renderToStaticMarkup(
      <QueueFilterForm
        page={{ status: 'not_duplicate', drive: 'kpsi26', age: '7' }}
        drives={['kpsi26', 'wbpc26']}
      />,
    );
    expect(html).toContain('method="get"');
    expect(html).toContain('action="/duplicates#results"');
    expect(texts(html, /<h2[^>]*>(.*?)<\/h2>/g)).toEqual(['Filters']);
    expect(texts(html, /<label[^>]*>(.*?)<\/label>/g)).toEqual([
      'State',
      'Drive',
      'Age of the pair',
    ]);
    for (const name of ['status', 'drive', 'age']) {
      expect(html).toContain(`for="${name}"`);
      expect(html).toContain(`<select class="rb-select" id="${name}" name="${name}"`);
    }
    // String search, not a RegExp made from a value (semgrep detect-non-literal-regexp).
    const select = (name: string): string => {
      const at = html.indexOf(`name="${name}"`);
      if (at < 0) return '';
      const open = html.indexOf('>', at) + 1;
      return html.slice(open, html.indexOf('</select>', open));
    };
    expect(texts(select('status'), /<option[^>]*>(.*?)<\/option>/g)).toEqual([
      'Open',
      'Same person (linked)',
      'Not the same person',
    ]);
    expect(texts(select('drive'), /<option[^>]*>(.*?)<\/option>/g)).toEqual([
      'All drives',
      'kpsi26',
      'wbpc26',
    ]);
    expect(texts(select('age'), /<option[^>]*>(.*?)<\/option>/g)).toEqual([
      'Any age',
      'Older than 7 days',
      'Older than 30 days',
    ]);
    // The selected options keep the values of the page.
    expect(texts(select('status'), /<option[^>]*selected=""[^>]*>(.*?)<\/option>/g)).toEqual([
      'Not the same person',
    ]);
    expect(texts(select('drive'), /<option[^>]*selected=""[^>]*>(.*?)<\/option>/g)).toEqual([
      'kpsi26',
    ]);
    expect(texts(select('age'), /<option[^>]*selected=""[^>]*>(.*?)<\/option>/g)).toEqual([
      'Older than 7 days',
    ]);
    expect(html).toMatch(/<button[^>]*type="submit"[^>]*>Apply filters<\/button>/);
    expect(html).toMatch(/<a[^>]*href="\/duplicates"[^>]*>Clear filters<\/a>/);

    // The default filter: "Open", "All drives", "Any age".
    const plain = renderToStaticMarkup(
      <QueueFilterForm page={{ status: 'open', drive: null, age: null }} drives={[]} />,
    );
    expect(texts(plain, /<option[^>]*selected=""[^>]*>(.*?)<\/option>/g)).toEqual([
      'Open',
      'All drives',
      'Any age',
    ]);
  });
});

const PAIR: DuplicatePairAnswer = {
  id: ID_1,
  status: 'open',
  detectedAt: '2026-12-08T10:00:00.000Z',
  score: 92,
  fields: { name: true, dateOfBirth: true, fatherName: false, motherName: true },
  accounts: [
    {
      registrationNo: 'R26-000012',
      name: 'রহিম শেখ',
      dateOfBirth: '1998-05-02',
      fatherName: 'ABDUL KARIM',
      motherName: null,
    },
    {
      registrationNo: 'R26-000013',
      name: 'RAHIM SHEIKH',
      dateOfBirth: '1998-05-02',
      fatherName: 'ABDUL KARIM',
      motherName: 'MITA MONDAL',
    },
  ],
  reopened: false,
  decision: null,
  unlink: null,
};

// The HTML of the field with the id (its wrapper div).
function fieldHtml(html: string, id: string): string {
  // String search, not a RegExp made from a value (semgrep detect-non-literal-regexp): from the
  // last wrapper start before the id to the first </div> after it.
  const at = html.indexOf(`id="${id}"`);
  if (at < 0) return '';
  const start = html.lastIndexOf('<div class="rb-field', at);
  const end = html.indexOf('</div>', at);
  return start < 0 || end < 0 ? '' : html.slice(start, end + '</div>'.length);
}

describe('the components of the pair page', () => {
  it('TC-R1-152-68 only an open pair that opened again has the note', () => {
    const note = (pair: DuplicatePairAnswer): string =>
      renderToStaticMarkup(<ReopenedNote pair={pair} />);
    expect(note(PAIR)).toBe('');
    expect(note({ ...PAIR, reopened: true, status: 'not_duplicate' })).toBe('');
    const html = note({ ...PAIR, reopened: true });
    expect(html).toContain('Staff decided before that these are 2 different persons.');
    expect(html).toContain('changed the name or the date of birth');
  });

  it('TC-R1-26-60 (table) the pair table has a caption, column heads and a row head for each field', () => {
    const html = renderToStaticMarkup(<PairTable rows={pairRows(PAIR)} />);
    expect(texts(html, /<caption[^>]*>(.*?)<\/caption>/g)).toEqual(['The 2 candidate accounts']);
    expect(html).toMatch(/role="region" tabindex="0" aria-label="The 2 candidate accounts"/);
    expect(texts(html, /<th scope="col"[^>]*>(.*?)<\/th>/g)).toEqual([
      'Field',
      'Candidate 1',
      'Candidate 2',
      'Match',
    ]);
    const body = html.match(/<tbody>(.*)<\/tbody>/s)?.[1] ?? '';
    const rows = Array.from(body.matchAll(/<tr>(.*?)<\/tr>/gs), (m) => m[1] ?? '');
    expect(rows).toHaveLength(5);
    for (const row of rows) expect(row.startsWith('<th scope="row">')).toBe(true);
    expect(texts(body, /<th scope="row">(.*?)<\/th>/g)).toEqual([
      'Registration number',
      'Name',
      'Date of birth',
      'Father&#x27;s name',
      'Mother&#x27;s name',
    ]);
    expect(rows[0]).toContain('Not compared');
    expect(rows[2]).toContain('2 May 1998');
    expect(rows[3]).toMatch(/>No<\/td>$/);
    expect(rows[4]).toContain('Not given');
    // lang="bn" only on the Bengali value.
    expect(Array.from(html.matchAll(/lang="bn"[^>]*>([^<]*)</g), (m) => m[1])).toEqual([
      'রহিম শেখ',
    ]);
  });

  it('TC-R1-26-63 (form) an empty or too long reason shows the error at the field and makes no submit', () => {
    // The check of the form before the submit (JavaScript) and of the act route.
    expect(pairFormErrors('confirm', '', '')).toEqual(['reason_required']);
    expect(pairFormErrors('confirm', '', ' \t\n')).toEqual(['reason_required']);
    expect(pairFormErrors('refuse', '', 'a'.repeat(1001))).toEqual(['reason_too_long']);
    expect(pairFormErrors('confirm', '', 'কি'.repeat(500))).toEqual([]);
    expect(pairFormErrors('confirm', 'zz', 'Same person')).toEqual([]);

    // The error of the act route (no JavaScript) at the field of the form.
    for (const [error, text] of [
      ['reason_required', 'Enter the reason'],
      ['reason_too_long', 'The reason must be 1000 characters or fewer'],
    ] as const) {
      const html = renderToStaticMarkup(
        <PairActionForm
          url={`/duplicates/${ID_1}/act`}
          action="confirm"
          token="T"
          id="confirm-reason"
          fieldLabel="Reason for the confirm"
          label="Confirm: same person"
          variant="primary"
          serverErrors={[error]}
        />,
      );
      expect(html).toContain('There is a problem');
      expect(texts(html, /<li><a [^>]*>(.*?)<\/a><\/li>/g)).toEqual([text]);
      expect(html).toContain('href="#confirm-reason"');
      const reason = fieldHtml(html, 'confirm-reason');
      expect(reason).toContain('aria-invalid="true"');
      expect(reason).toContain('aria-describedby="confirm-reason-error"');
      expect(reason).toContain(`id="confirm-reason-error"`);
      expect(reason).toContain(text);
    }

    // With no error: no summary, and the hidden fields of the action.
    const plain = renderToStaticMarkup(
      <PairActionForm
        url={`/duplicates/${ID_1}/act`}
        action="refuse"
        token="T"
        id="refuse-reason"
        fieldLabel="Reason for the refusal"
        label="Refuse: not the same person"
        variant="secondary"
      />,
    );
    expect(plain).not.toContain('There is a problem');
    expect(plain).not.toContain('aria-invalid');
    expect(plain).toContain(`method="post"`);
    expect(plain).toContain(`action="/duplicates/${ID_1}/act"`);
    expect(plain).toContain('name="action" value="refuse"');
    expect(plain).toContain('name="token" value="T"');
    expect(plain).toContain('<textarea');
    expect(plain).toContain('name="reason"');
    expect(plain).not.toContain('name="reasonCode"');
    expect(texts(plain, /<label[^>]*>(.*?)<\/label>/g)).toEqual(['Reason for the refusal*']);
  });

  it('TC-R1-26-66 (form) the unlink form shows the reason code error first, then the reason error', () => {
    expect(pairFormErrors('unlink', '', '')).toEqual(['reason_code_invalid', 'reason_required']);
    expect(pairFormErrors('unlink', '  ', 'Wrong')).toEqual(['reason_code_invalid']);
    expect(pairFormErrors('unlink', 'other', '')).toEqual(['reason_required']);
    expect(pairFormErrors('unlink', 'other', 'Wrong')).toEqual([]);
    // The form checks the closed list; the act route sends each code that is not empty.
    expect(pairFormErrors('unlink', 'merge', 'Wrong')).toEqual(['reason_code_invalid']);

    const props = {
      url: `/duplicates/${ID_1}/act`,
      action: 'unlink',
      token: 'T',
      id: 'unlink-reason',
      fieldLabel: 'Reason for the unlink',
      label: 'Unlink the 2 accounts',
      variant: 'danger',
    } as const;
    const html = renderToStaticMarkup(
      <PairActionForm {...props} serverErrors={['reason_code_invalid', 'reason_required']} />,
    );
    expect(texts(html, /<li><a [^>]*>(.*?)<\/a><\/li>/g)).toEqual([
      'Select a reason code',
      'Enter the reason',
    ]);
    expect(html.indexOf('href="#unlink-code"')).toBeLessThan(html.indexOf('href="#unlink-reason"'));
    expect(fieldHtml(html, 'unlink-code')).toContain('aria-invalid="true"');
    expect(fieldHtml(html, 'unlink-reason')).toContain('aria-invalid="true"');
    expect(texts(html, /<label[^>]*>(.*?)<\/label>/g)).toEqual([
      'Reason code*',
      'Reason for the unlink*',
    ]);
    const select = html.match(/<select[^>]*name="reasonCode"[^>]*>(.*?)<\/select>/s)?.[1] ?? '';
    expect(texts(select, /<option[^>]*>(.*?)<\/option>/g)).toEqual([
      'Select a reason code',
      'Different persons',
      'Wrong decision',
      'Data entry error',
      'Other',
    ]);
    // The first option has no value and is chosen at the start.
    expect(select).toContain('<option value="" selected="">Select a reason code</option>');

    const reasonOnly = renderToStaticMarkup(
      <PairActionForm {...props} serverErrors={['reason_required']} />,
    );
    expect(texts(reasonOnly, /<li><a [^>]*>(.*?)<\/a><\/li>/g)).toEqual(['Enter the reason']);
    expect(fieldHtml(reasonOnly, 'unlink-code')).not.toContain('aria-invalid');
  });

  it('TC-R1-26-61 (notice) the notice has role status and its text from the closed list', () => {
    const expected: Record<(typeof DUPLICATE_NOTICES)[number], [string, string]> = {
      confirmed: ['success', 'The 2 accounts are linked.'],
      refused: ['success', 'The pair is saved as not the same person.'],
      unlinked: ['success', 'The 2 accounts are unlinked.'],
      'unlinked-still-linked': [
        'success',
        'The 2 accounts are unlinked. They are still linked through other confirmed pairs.',
      ],
      'already-decided': [
        'warning',
        'This pair was already decided. The page shows the current decision.',
      ],
      'not-linked': ['warning', 'This pair is not linked now. The page shows the current state.'],
    };
    for (const notice of DUPLICATE_NOTICES) {
      const html = renderToStaticMarkup(<DuplicateNotice notice={notice} />);
      const [tone, text] = expected[notice];
      expect(html, notice).toMatch(/^<div role="status" tabindex="-1"/);
      expect(html, notice).toContain(`rb-notice-${tone}`);
      expect(texts(html, /<p>(.*?)<\/p>/g), notice).toEqual([text]);
    }
  });

  it('TC-R1-26-83 (form) the action form sends the queue filters in hidden fields', () => {
    const html = renderToStaticMarkup(
      <PairActionForm
        url={`/duplicates/${ID_1}/act`}
        action="confirm"
        token="T"
        id="confirm-reason"
        fieldLabel="Reason for the confirm"
        label="Confirm: same person"
        variant="primary"
        queue={[
          ['status', 'open'],
          ['age', '7'],
        ]}
      />,
    );
    expect(html).toContain('type="hidden" name="status" value="open"');
    expect(html).toContain('type="hidden" name="age" value="7"');
    expect(html).toContain('name="token" value="T"');
    // With no filter: no hidden field of the queue.
    const plain = renderToStaticMarkup(
      <PairActionForm
        url={`/duplicates/${ID_1}/act`}
        action="confirm"
        token="T"
        id="confirm-reason"
        fieldLabel="Reason for the confirm"
        label="Confirm: same person"
        variant="primary"
      />,
    );
    for (const name of ['status', 'drive', 'age', 'cursor']) {
      expect(plain).not.toContain(`name="${name}"`);
    }
  });
});
