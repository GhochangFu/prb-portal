// The components of the held-application pages (R1-68 Task 13), rendered on the server with no
// browser: the drive form and the table of the list page; the detail, the decision form (the errors
// of the act route, with no JavaScript) and the notice of the hold page.
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { HoldDecisionForm } from '../components/holds/HoldDecisionForm.js';
import { HoldDetail } from '../components/holds/HoldDetail.js';
import { HoldDriveForm } from '../components/holds/HoldDriveForm.js';
import { HoldNotice } from '../components/holds/HoldNotice.js';
import { HoldTable } from '../components/holds/HoldTable.js';
import { HOLD_NOTICES, type HoldAnswer, type HoldItemView } from '../lib/hold-view.js';

const H2 = '0b7f3c1e-2d4a-4b5c-8d6e-7f8091a2b3c4';
const H5 = '1c8a4d2f-3e5b-4c6d-9e7f-8091a2b3c4d5';
const RD = 'Same person: the first application stays valid';

const ITEMS: HoldItemView[] = [
  {
    id: H2,
    heldAt: '2024-03-10T06:31:00.000Z',
    trigger: 'submit',
    held: {
      applicationNo: 'TN24000002',
      submittedAt: '2024-03-10T06:31:00.000Z',
      registrationNo: 'R24-000002',
      name: 'অনন্যা মণ্ডল',
    },
    valid: {
      applicationNo: 'TN24000001',
      submittedAt: '2024-03-10T06:30:00.000Z',
      registrationNo: 'R24-000001',
      name: 'ANANYA MONDAL',
    },
  },
  {
    id: H5,
    heldAt: '2024-03-10T07:00:00.000Z',
    trigger: 'link',
    held: {
      applicationNo: 'TN24000005',
      submittedAt: '2024-03-10T06:40:00.000Z',
      registrationNo: 'R24-000005',
      name: '<b>X</b>',
    },
    valid: {
      applicationNo: 'TN24000003',
      submittedAt: '2024-03-10T06:35:00.000Z',
      registrationNo: 'R24-000003',
      name: 'RAHUL DAS',
    },
  },
];

const OPEN: HoldAnswer = { ...(ITEMS[0] as HoldItemView), status: 'open', decision: null };
const RELEASED: HoldAnswer = {
  ...OPEN,
  status: 'released',
  decision: {
    decision: 'release',
    reason: RD,
    decidedAt: '2024-03-10T06:45:00.000Z',
    decidedBy: { name: 'ANITA ROY' },
  },
};
const LIFTED: HoldAnswer = {
  ...OPEN,
  status: 'lifted',
  decision: {
    decision: 'lifted',
    reason: null,
    decidedAt: '2024-03-10T06:50:00.000Z',
    decidedBy: null,
  },
};

// The texts of the elements that match the pattern (the tags inside are removed).
function texts(html: string, pattern: RegExp): string[] {
  return Array.from(html.matchAll(pattern), (match) => (match[1] ?? '').replace(/<[^>]*>/g, ''));
}

const FORM = <HoldDecisionForm url={`/holds/kpsi26/${H2}/act`} token="T" />;

describe('the components of the held-application pages', () => {
  it('TC-R1-68-77 (components) the table shows the 2 applications of each hold, a Bengali name with lang bn, and the link of the hold', () => {
    const html = renderToStaticMarkup(<HoldTable drive="kpsi26" items={ITEMS} />);
    expect(texts(html, /<caption[^>]*>(.*?)<\/caption>/g)).toEqual(['Held applications']);
    expect(texts(html, /<th scope="col"[^>]*>(.*?)<\/th>/g)).toEqual([
      'Held at',
      'Held application',
      'Valid application',
      'Hold',
    ]);
    expect(html.match(/<tbody[^>]*>.*<\/tbody>/s)?.[0].match(/<tr[\s>]/g)).toHaveLength(2);
    expect(html).toContain('10 Mar 2024, 12:01:00 IST');
    for (const text of ['TN24000002', 'TN24000001', 'ANANYA MONDAL', 'TN24000005', 'RAHUL DAS']) {
      expect(html).toContain(text);
    }
    expect(Array.from(html.matchAll(/lang="bn"[^>]*>([^<]*)</g), (m) => m[1])).toEqual([
      'অনন্যা মণ্ডল',
    ]);
    // A name is text, never HTML.
    expect(html).toContain('&lt;b&gt;X&lt;/b&gt;');
    expect(html).not.toContain('<b>X</b>');
    expect(html).toContain(`href="/holds/kpsi26/${H2}"`);
    expect(html).toContain(`href="/holds/kpsi26/${H5}"`);
    expect(texts(html, /<a [^>]*>(.*?)<\/a>/g)).toEqual([
      'View the hold of TN24000002',
      'View the hold of TN24000005',
    ]);

    // The drive form: a GET form to /holds with the select drive and the button Show.
    const driveForm = renderToStaticMarkup(
      <HoldDriveForm drive="kpsi26" drives={['kpc26', 'kpsi26', 'wbpc26']} />,
    );
    expect(driveForm).toContain('method="get"');
    expect(driveForm).toContain('action="/holds"');
    expect(texts(driveForm, /<label[^>]*>(.*?)<\/label>/g)).toEqual(['Drive']);
    expect(driveForm).toMatch(/<label[^>]*for="drive"/);
    expect(driveForm).toMatch(/<select[^>]*id="drive"[^>]*name="drive"/);
    expect(texts(driveForm, /<option[^>]*>(.*?)<\/option>/g)).toEqual([
      'Select a drive',
      'kpc26',
      'kpsi26',
      'wbpc26',
    ]);
    expect(driveForm).toContain('<option value="kpsi26" selected="">kpsi26</option>');
    expect(texts(driveForm, /<button[^>]*>(.*?)<\/button>/g)).toEqual(['Show']);
  });

  it('TC-R1-68-77 (components) an open hold has the form; a decided hold shows the decision and no form', () => {
    const open = renderToStaticMarkup(<HoldDetail hold={OPEN} form={FORM} />);
    for (const text of [
      'TN24000002',
      'TN24000001',
      'R24-000002',
      'R24-000001',
      'ANANYA MONDAL',
      '10 Mar 2024, 12:01:00 IST',
      '10 Mar 2024, 12:00:00 IST',
      'Decide this hold',
      'Save the decision',
    ]) {
      expect(open, text).toContain(text);
    }
    expect(open).toContain('<span lang="bn">অনন্যা মণ্ডল</span>');
    expect(open).not.toContain('Released');

    const released = renderToStaticMarkup(<HoldDetail hold={RELEASED} form={FORM} />);
    expect(released).not.toContain('Decide this hold');
    expect(released).not.toContain('<form');
    for (const text of ['Released', 'ANITA ROY', RD, '10 Mar 2024, 12:15:00 IST']) {
      expect(released, text).toContain(text);
    }

    const lifted = renderToStaticMarkup(<HoldDetail hold={LIFTED} form={FORM} />);
    expect(lifted).not.toContain('<form');
    expect(lifted).toContain('Lifted after an unlink');
    expect(lifted).toContain('Not given');
  });

  it('TC-R1-68-83 (components) each control of the form has a label, and the form posts with no script', () => {
    const html = renderToStaticMarkup(FORM);
    expect(html).toContain('method="post"');
    expect(html).toContain(`action="/holds/kpsi26/${H2}/act"`);
    expect(html).toContain('type="hidden" name="token" value="T"');
    // The 2 radios in a fieldset with a legend (ChoiceGroup of @prb/ui); each radio is in its
    // label.
    const fieldset = html.match(/<fieldset[^>]*>(.*?)<\/fieldset>/s)?.[1] ?? '';
    expect(texts(fieldset, /<legend[^>]*>(.*?)<\/legend>/g)).toEqual(['Decision*']);
    const labels = Array.from(fieldset.matchAll(/<label[^>]*>(.*?)<\/label>/gs), (m) => m[1] ?? '');
    expect(labels).toHaveLength(2);
    for (const [index, [value, label]] of [
      ['release', 'Release: the application becomes valid'],
      ['cancel', 'Cancel the application'],
    ].entries()) {
      const inner = labels[index] ?? '';
      expect(inner).toMatch(
        new RegExp(`<input[^>]*type="radio"[^>]*name="decision"[^>]*value="${String(value)}"`),
      );
      expect(inner.replace(/<[^>]*>/g, '')).toBe(label);
    }
    // The reason with its label.
    expect(html).toMatch(/<label[^>]*for="hold-reason"[^>]*>Reason for the decision/);
    expect(html).toMatch(/<textarea[^>]*id="hold-reason"[^>]*name="reason"/);
    expect(texts(html, /<button[^>]*>(.*?)<\/button>/g)).toEqual(['Save the decision']);
    expect(html).not.toContain('There is a problem');

    // The errors of the act route (no JavaScript) at the fields, the decision first.
    const errors = renderToStaticMarkup(
      <HoldDecisionForm
        url={`/holds/kpsi26/${H2}/act`}
        token="T"
        serverErrors={['decision_required', 'reason_required']}
      />,
    );
    expect(errors).toContain('There are 2 problems');
    expect(texts(errors, /<li><a [^>]*>(.*?)<\/a><\/li>/g)).toEqual([
      'Select a decision',
      'Enter the reason',
    ]);
    expect(errors.indexOf('href="#decision"')).toBeLessThan(errors.indexOf('href="#hold-reason"'));
    expect(errors).toMatch(/<textarea[^>]*aria-invalid="true"/);
    const one = renderToStaticMarkup(
      <HoldDecisionForm
        url={`/holds/kpsi26/${H2}/act`}
        token="T"
        serverErrors={['reason_required']}
      />,
    );
    expect(one).toContain('There is a problem');
    expect(texts(one, /<li><a [^>]*>(.*?)<\/a><\/li>/g)).toEqual(['Enter the reason']);
  });

  it('TC-R1-68-80 (components) the notice has role status and its text from the closed list', () => {
    const expected: Record<(typeof HOLD_NOTICES)[number], [string, string]> = {
      released: ['success', 'The application is released. It is valid now.'],
      cancelled: ['success', 'The application is cancelled.'],
      'already-decided': [
        'warning',
        'This hold was already decided. The page shows the current decision.',
      ],
    };
    for (const notice of HOLD_NOTICES) {
      const html = renderToStaticMarkup(<HoldNotice notice={notice} />);
      const [tone, text] = expected[notice];
      expect(html, notice).toMatch(/^<div role="status" tabindex="-1"/);
      expect(html, notice).toContain(`rb-notice-${tone}`);
      expect(texts(html, /<p>(.*?)<\/p>/g), notice).toEqual([text]);
    }
  });
});
