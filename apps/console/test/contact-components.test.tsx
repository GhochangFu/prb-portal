// The components of the contact change pages (R1-105 Task 15), rendered on the server with no
// browser: the form, the text of a change of both values with the closing drives, and the tables.
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { BothWait } from '../components/contact/BothWait.js';
import { ContactForm } from '../components/contact/ContactForm.js';
import { HistoryTable } from '../components/contact/HistoryTable.js';
import { RenewStep } from '../components/contact/RenewStep.js';
import { RequestDetail } from '../components/contact/RequestDetail.js';
import { RequestTable } from '../components/contact/RequestTable.js';
import type { CandidateRequestView, RequestDetailView } from '../lib/contact-view.js';
import { CONTACT_TEXT } from '../lib/messages.js';

const CANDIDATE = '0b7f3c1e-2d4a-4b5c-8d6e-7f8091a2b3c4';
const REFUSED: CandidateRequestView = {
  id: '1c8a4d2f-3e5b-4c6d-9e7f-8091a2b3c4d5',
  lost: 'both',
  state: 'refused',
  endReason: null,
  requestedAt: '2026-12-28T06:30:00.000Z',
  completableFrom: '2026-12-29T06:30:00.000Z',
  expiresAt: '2026-12-31T06:30:00.000Z',
  endedAt: '2026-12-28T07:30:00.000Z',
  requestedByName: 'ANITA ROY',
};

describe('the contact change form', () => {
  it('TC-R1-105-80 (component) no file field, the 3 kinds, 1 kind of proof, the text about the code', () => {
    const html = renderToStaticMarkup(
      <ContactForm
        candidateId={CANDIDATE}
        token="t"
        hasEmail
        closingDrives={[]}
        requests={[]}
        history={null}
      />,
    );
    expect(html).not.toContain('type="file"');
    expect(html).toContain('Do not ask the candidate for a code.');
    for (const label of ['Mobile number', 'E-mail address', 'Both']) expect(html).toContain(label);
    for (const kind of ['madhyamik_admit', 'aadhaar', 'voter_id', 'pan', 'driving_licence']) {
      expect(html).toContain(`<option value="${kind}">`);
    }
    expect(html).toContain('<option value="passport">Passport</option>');
    // The form never goes by itself: with no script the button is disabled, and no value is in a URL.
    expect(html).toContain('method="post"');
    expect(html).toMatch(/<button[^>]*disabled/);
    expect(html).not.toContain(CONTACT_TEXT.noEmailHint);
  });

  it('TC-R1-105-81 (open request) an open request shows before the form', () => {
    const html = renderToStaticMarkup(
      <ContactForm
        candidateId={CANDIDATE}
        token="t"
        hasEmail={false}
        closingDrives={[]}
        requests={[{ ...REFUSED, state: 'waiting', endedAt: null }]}
        history={null}
      />,
    );
    expect(html).toContain(CONTACT_TEXT.openAtLoad);
    expect(html).toContain(CONTACT_TEXT.noEmailHint);
  });

  it('TC-R1-105-80 (both) shows the wait of 24 hours and each closing drive with no exception', () => {
    const html = renderToStaticMarkup(
      <BothWait
        drives={[
          { driveCode: 'kpsi26', name: 'KP SI 2026', closesAt: '2026-12-29T03:30:00.000Z' },
          { driveCode: 'wbpc26', name: 'WBP Constable 2026', closesAt: '2026-12-29T05:30:00.000Z' },
        ]}
      />,
    );
    expect(html).toContain('24 hours');
    expect(html).toContain('KP SI 2026: closes 29 Dec 2026, 09:00 IST');
    expect(html).toContain('WBP Constable 2026: closes 29 Dec 2026, 11:00 IST');
    expect(html).toContain('There is no exception');
    expect(renderToStaticMarkup(<BothWait drives={[]} />)).not.toContain('There is no exception');
  });

  it('TC-R1-105-81 (code step) the code field is a one-time code', () => {
    const html = renderToStaticMarkup(
      <RenewStep url="/x" token="t" page="/contact-changes" onRenewed={() => undefined} />,
    );
    expect(html).toContain('autoComplete="one-time-code"');
    expect(html).toContain('inputMode="numeric"');
  });

  it('TC-R1-105-55 (console) the history shows a refused request', () => {
    const html = renderToStaticMarkup(<HistoryTable requests={[REFUSED]} />);
    expect(html).toContain('Refused by the candidate');
    expect(html).toContain('Both lost');
    expect(html).toContain('ANITA ROY');
    expect(renderToStaticMarkup(<HistoryTable requests={[]} />)).toContain(CONTACT_TEXT.noHistory);
  });

  it('TC-R1-105-53 (component) the history has the kind, the state, the times, the staff name and no link', () => {
    const completed: CandidateRequestView = {
      ...REFUSED,
      id: '2d9b5e3a-4f6c-4d7e-8f90-91a2b3c4d5e6',
      lost: 'mobile',
      state: 'completed',
      requestedAt: '2026-12-27T06:30:00.000Z',
      completableFrom: '2026-12-27T06:30:00.000Z',
      expiresAt: '2026-12-30T06:30:00.000Z',
      endedAt: '2026-12-27T07:45:00.000Z',
    };
    const waiting: CandidateRequestView = { ...REFUSED, state: 'waiting', endedAt: null };
    const html = renderToStaticMarkup(<HistoryTable requests={[waiting, completed]} />);
    expect(html).toContain('Contact change requests of this candidate');
    expect(html).toContain('Ended at');
    expect(html).toContain('27 Dec 2026, 13:15 IST');
    expect(html).toContain('Not ended');
    // The order of the admin group stays: the newest request first.
    expect(html.indexOf('Waiting')).toBeLessThan(html.indexOf('Completed'));
    expect(html).not.toMatch(/<a |<button/);
    const empty = renderToStaticMarkup(<HistoryTable requests={[]} />);
    expect(empty).toContain('This candidate has no contact change requests.');
    expect(empty).not.toContain('<table');
  });
});

describe('a request that the disable of the staff account ended', () => {
  it('TC-R1-115-23 the list, the detail and the history show the reason in clear words', () => {
    const waiting: RequestDetailView = {
      ...REFUSED,
      state: 'waiting',
      endedAt: null,
      candidateId: CANDIDATE,
      registrationNo: 'WBPRB26R0000001',
      bothLost: true,
      oldMobile: '******0001',
      oldEmail: 'a***@example.test',
      newMobile: '******1111',
      newEmail: 'n***@example.test',
      proofKind: 'madhyamik_admit',
      proofReference: 'WB-REF-77812',
      reason: 'Phone lost, ticket 4411',
      endText: null,
      endedByName: null,
    };
    const ended: RequestDetailView = {
      ...waiting,
      state: 'invalid',
      endReason: 'staff_disabled',
      endedAt: '2026-12-28T07:30:00.000Z',
    };
    const views: [string, (request: RequestDetailView) => string][] = [
      [
        'the list',
        (request) =>
          renderToStaticMarkup(<RequestTable items={[request]} caption="All requests" />),
      ],
      ['the detail', (request) => renderToStaticMarkup(<RequestDetail request={request} />)],
      ['the history', (request) => renderToStaticMarkup(<HistoryTable requests={[request]} />)],
    ];
    for (const [name, render] of views) {
      const html = render(ended);
      expect(html, name).toContain('Not valid');
      expect(html, name).toContain('<small>The staff account was disabled</small>');
      expect(html, name).not.toMatch(/staff_disabled|Unknown/);
      const open = render(waiting);
      expect(open, name).toContain('Waiting');
      expect(open, name).not.toMatch(/<small>|Unknown|Not valid/);
    }
  });
});
