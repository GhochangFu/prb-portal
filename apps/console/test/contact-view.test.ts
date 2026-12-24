// The pure functions of the contact change pages (R1-105 Task 15): the checks of the forms, the
// outcome of each answer of the admin group, the words, the times and the queries. The copies of
// the rules of the server packages are compared with the source of these packages.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  cancelOutcome,
  contactErrorOf,
  createOutcome,
  EMAIL_PATTERN,
  endReasonWord,
  findOutcome,
  FIND_KINDS,
  formatFrom,
  lostWord,
  MOBILE_PATTERN,
  readContactNotice,
  REASON_MAX,
  proofWord,
  REFERENCE_MAX,
  renewOutcome,
  requestListHref,
  requestQuery,
  stateWord,
  validateCancel,
  validateContact,
  validateFind,
  type ContactInput,
} from '../lib/contact-view.js';
import { CONTACT_TEXT } from '../lib/messages.js';

const FORM: ContactInput = {
  lost: 'mobile',
  newMobile: '98765 11111',
  newEmail: '',
  proofKind: 'madhyamik_admit',
  proofReference: ' WB-REF-77812 ',
  reason: 'Phone lost, ticket 4411',
};
const OPEN = {
  id: '0b6f6c1e-7d0c-4a43-9d55-0a4c8e2f1b11',
  lost: 'mobile',
  requestedAt: '2026-12-28T06:30:00.000Z',
  expiresAt: '2026-12-31T06:30:00.000Z',
  requestedByName: 'ANITA ROY',
};

function source(path: string): string {
  return readFileSync(new URL(`../../../packages/${path}`, import.meta.url), 'utf8');
}

describe('the contact change form', () => {
  it('TC-R1-105-91 the texts say what to enter, and that the message is an e-mail', () => {
    expect(CONTACT_TEXT.proofReferenceHint).toContain('only the last 4 characters');
    expect(CONTACT_TEXT.reasonHint).toContain('Do not write the number of a document');
    expect(proofWord('driving_licence')).toBe('Driving licence');
    expect(proofWord('other')).toBe(CONTACT_TEXT.unknown);
    expect(CONTACT_TEXT.resultBody).toContain('an e-mail that tells');
    expect(CONTACT_TEXT.resultBody).not.toContain('new contact details got a message');
  });

  it('TC-R1-105-81 (rules) the copies have the rules of the server packages', () => {
    const recipient = source('notify/src/recipient.ts');
    expect(recipient).toContain(`const MOBILE_PATTERN = ${String(MOBILE_PATTERN)};`);
    expect(recipient).toContain(`const EMAIL_PATTERN = ${String(EMAIL_PATTERN)};`);
    const parse = source('contact-requests/src/parse.ts');
    expect(parse).toContain(`REFERENCE_MAX = ${String(REFERENCE_MAX)};`);
    expect(parse).toContain(`REASON_MAX = ${String(REASON_MAX)};`);
  });

  it('TC-R1-105-80 (form) the body has only the new values of the kind, in the normal form', () => {
    const common = {
      proofKind: 'madhyamik_admit',
      proofReference: 'WB-REF-77812',
      reason: 'Phone lost, ticket 4411',
    };
    expect(validateContact(FORM)).toEqual({
      ok: true,
      body: { lost: 'mobile', newMobile: '9876511111', ...common },
    });
    // A value that the person typed for another kind is not sent.
    const both = { ...FORM, newMobile: '+91 98765-11111', newEmail: ' New.A1@Example.Test ' };
    expect(validateContact({ ...both, lost: 'email' })).toEqual({
      ok: true,
      body: { lost: 'email', newEmail: 'new.a1@example.test', ...common },
    });
    expect(validateContact({ ...both, lost: 'both' })).toEqual({
      ok: true,
      body: { lost: 'both', newMobile: '9876511111', newEmail: 'new.a1@example.test', ...common },
    });
  });

  it('TC-R1-105-81 (form) each error names its field, in the order of the fields', () => {
    const errorsOf = (input: Partial<ContactInput>): string[] => {
      const checked = validateContact({ ...FORM, ...input });
      return checked.ok ? [] : checked.errors.map((error) => `${error.field}: ${error.message}`);
    };
    expect(
      errorsOf({ lost: '', newMobile: '', proofKind: '', proofReference: ' ', reason: '' }),
    ).toEqual([
      `contact-lost: ${CONTACT_TEXT.selectKind}`,
      `contact-proof-kind: ${CONTACT_TEXT.selectProof}`,
      `contact-proof-reference: ${CONTACT_TEXT.enterReference}`,
      `contact-reason: ${CONTACT_TEXT.enterReason}`,
    ]);
    expect(errorsOf({ lost: 'both', newMobile: '12345', newEmail: 'a@-b.test' })).toEqual([
      `contact-new-mobile: ${CONTACT_TEXT.badMobile}`,
      `contact-new-email: ${CONTACT_TEXT.badEmail}`,
    ]);
    // TC-R1-105-91: only the last 4 characters of the number of an ID document.
    for (const proofKind of ['aadhaar', 'voter_id', 'pan', 'driving_licence', 'passport']) {
      expect(errorsOf({ proofKind, proofReference: ' 234F ' })).toEqual([]);
      for (const proofReference of ['234567890123', '1234F', '34F', '3 4F']) {
        expect(errorsOf({ proofKind, proofReference })).toEqual([
          `contact-proof-reference: ${CONTACT_TEXT.lastFourOnly}`,
        ]);
      }
    }
    // Code points, after the trim: 100 and 1000 are right.
    expect(errorsOf({ proofReference: '😀'.repeat(100), reason: ` ${'আ'.repeat(1000)} ` })).toEqual(
      [],
    );
    expect(errorsOf({ proofReference: 'x'.repeat(101), reason: 'x'.repeat(1001) })).toEqual([
      `contact-proof-reference: ${CONTACT_TEXT.referenceTooLong}`,
      `contact-reason: ${CONTACT_TEXT.reasonTooLong}`,
    ]);
  });

  it('TC-R1-105-80 (finder) the finder has 4 kinds and the rules of the helpdesk search', () => {
    expect(FIND_KINDS).toEqual(['registration_no', 'mobile', 'email', 'name_dob']);
    const find = (kind: string, value: string, dateOfBirth = '') =>
      validateFind({ kind, value, dateOfBirth });
    expect(find('registration_no', ' wbprb26r0000001 ')).toEqual({
      ok: true,
      body: { kind: 'registration_no', value: 'WBPRB26R0000001' },
    });
    expect(find('application_no', 'KS26000001')).toMatchObject({
      errors: [{ field: 'contact-find-kind' }],
    });
    expect(find('mobile', '')).toMatchObject({ errors: [{ field: 'contact-find-value' }] });
    expect(find('name_dob', 'ANANYA MONDAL')).toMatchObject({
      errors: [{ field: 'contact-find-dob' }],
    });
  });
});

describe('the outcomes of the admin group', () => {
  const refused = (status: number, error: string, extra: object = {}) => ({
    status,
    body: { error, requestId: 'r', ...extra },
  });

  it('TC-R1-105-80 (outcome) a create gives the times of the request', () => {
    const body = {
      id: OPEN.id,
      state: 'waiting',
      completableFrom: '2026-12-28T06:30:00.000Z',
      expiresAt: '2026-12-31T06:30:00.000Z',
    };
    expect(createOutcome({ status: 201, body })).toEqual({
      kind: 'created',
      completableFrom: body.completableFrom,
      expiresAt: body.expiresAt,
    });
    expect(createOutcome({ status: 201, body: null })).toEqual({
      kind: 'error',
      code: 'unavailable',
    });
  });

  it('TC-R1-105-81 (outcome) a refusal is a closed code; second_factor_required is the code step', () => {
    expect(createOutcome(refused(403, 'second_factor_required'))).toEqual({ kind: 'renew' });
    expect(cancelOutcome(refused(403, 'second_factor_required'))).toEqual({ kind: 'renew' });
    expect(createOutcome(refused(403, 'forbidden'))).toEqual({ kind: 'no-access' });
    expect(createOutcome(refused(401, 'unauthorized'))).toEqual({ kind: 'ended' });
    expect(createOutcome(refused(404, 'candidate_not_found'))).toEqual({ kind: 'not-found' });
    expect(createOutcome(refused(409, 'request_open'))).toEqual({ kind: 'open', open: null });
    for (const field of ['mobile', 'email'] as const) {
      expect(createOutcome(refused(409, 'account_exists', { field }))).toEqual({
        kind: 'error',
        code: 'account_exists',
        field,
      });
    }
    for (const code of ['account_on_hold', 'account_linked', 'email_required', 'request_not_open'])
      expect(createOutcome(refused(409, code))).toEqual({ kind: 'error', code });
    expect(
      createOutcome({ ...refused(429, 'daily_limit_reached'), retryAfterSeconds: 60 }),
    ).toEqual({ kind: 'error', code: 'daily_limit_reached', retryAfterSeconds: 60 });
    expect(createOutcome(refused(503, 'notice_failed'))).toEqual({
      kind: 'error',
      code: 'notice_failed',
    });
    expect(createOutcome(refused(400, 'bad_request'))).toEqual({
      kind: 'error',
      code: 'bad_request',
    });
    // An unknown code, a status with no known code and no answer: no text of the answer.
    for (const answer of [refused(409, 'x_y'), refused(500, 'x'), { network: true } as const]) {
      expect(createOutcome(answer)).toEqual({ kind: 'error', code: 'unavailable' });
    }
  });

  it('TC-R1-105-81 (renew) a wrong code is not an ended session', () => {
    expect(renewOutcome({ status: 204, body: null })).toEqual({ kind: 'renewed' });
    expect(renewOutcome(refused(401, 'second_factor_invalid'))).toEqual({
      kind: 'error',
      code: 'second_factor_invalid',
    });
    expect(renewOutcome(refused(401, 'unauthorized'))).toEqual({ kind: 'ended' });
    expect(renewOutcome(refused(409, 'enrolment_required'))).toEqual({
      kind: 'error',
      code: 'enrolment_required',
    });
    expect(renewOutcome({ ...refused(429, 'too_many_requests'), retryAfterSeconds: 61 })).toEqual({
      kind: 'error',
      code: 'too_many_requests',
      retryAfterSeconds: 61,
    });
  });

  it('TC-R1-105-84 (outcome) the cancel and the finder', () => {
    expect(cancelOutcome({ status: 204, body: null })).toEqual({ kind: 'cancelled' });
    expect(cancelOutcome(refused(409, 'request_not_open'))).toEqual({
      kind: 'error',
      code: 'request_not_open',
    });
    expect(cancelOutcome(refused(404, 'request_not_found'))).toEqual({ kind: 'not-found' });
    expect(findOutcome({ status: 200, body: { items: [], more: false } })).toEqual({
      kind: 'found',
      items: [],
      more: false,
    });
    expect(findOutcome({ status: 200, body: { items: 1 } })).toEqual({
      kind: 'error',
      code: 'unavailable',
    });
  });

  it('TC-R1-105-81 (error text) a taken value names the field and no other candidate', () => {
    const mobile = contactErrorOf({ kind: 'error', code: 'account_exists', field: 'mobile' });
    expect(mobile).toEqual({ field: 'contact-new-mobile', message: CONTACT_TEXT.mobileTaken });
    const email = contactErrorOf({ kind: 'error', code: 'account_exists', field: 'email' });
    expect(email).toEqual({ field: 'contact-new-email', message: CONTACT_TEXT.emailTaken });
    // No field in the answer: a message for the whole form.
    expect(contactErrorOf({ kind: 'error', code: 'account_exists' }).field).toBeNull();
    expect(contactErrorOf({ kind: 'error', code: 'email_required' }).field).toBe('contact-lost');
    expect(contactErrorOf({ kind: 'error', code: 'second_factor_invalid' }).field).toBe(
      'contact-code',
    );
    expect(contactErrorOf({ kind: 'error', code: 'notice_failed' })).toEqual({
      field: null,
      message: CONTACT_TEXT.noticeFailed,
    });
    // The create that replaces a request ended the earlier one too: the text must say it.
    const replaced = contactErrorOf({ kind: 'error', code: 'notice_failed' }, true);
    expect(replaced).toEqual({ field: null, message: CONTACT_TEXT.noticeFailedReplace });
    expect(CONTACT_TEXT.noticeFailedReplace).toContain('The earlier request is also ended.');
    expect(CONTACT_TEXT.noticeFailedReplace).not.toContain('nothing changed');
  });
});

describe('the words, the times and the queries', () => {
  it('TC-R1-105-80 (words) the state words and the times in IST', () => {
    expect(stateWord('waiting')).toBe('Waiting');
    expect(stateWord('refused')).toBe('Refused by the candidate');
    expect(stateWord('__proto__')).toBe('Unknown');
    expect(endReasonWord('replaced')).toBe('Replaced by a new request');
    expect(endReasonWord(null)).toBeNull();
    // The start goes up to the next full minute, as in the messages to the candidate.
    expect(formatFrom('2026-12-29T06:30:00.000Z')).toBe('29 Dec 2026, 12:00 IST');
    expect(formatFrom('2026-12-29T06:30:00.001Z')).toBe('29 Dec 2026, 12:01 IST');
    expect(formatFrom(null)).toBe('Not set');
  });

  it('TC-R1-105-84 (list) the kind both is "Both lost"; the query is a closed list', () => {
    expect(lostWord('both')).toBe('Both lost');
    expect(lostWord('mobile')).toBe('Mobile number');
    expect(lostWord('email')).toBe('E-mail address');
    const cursor = `abc_-.${'0'.repeat(16)}`;
    expect(requestQuery({})).toEqual({ all: false, cursor: null });
    expect(requestQuery({ view: 'all', cursor })).toEqual({ all: true, cursor });
    for (const bad of [{ view: 'x' }, { cursor: 'x' }, { q: '1' }, { view: ['all', 'all'] }]) {
      expect(requestQuery(bad)).toBeNull();
    }
    expect(requestListHref(false, null)).toBe('/contact-changes/requests');
    expect(requestListHref(true, cursor)).toBe(
      `/contact-changes/requests?view=all&cursor=${cursor}`,
    );
  });

  it('TC-R1-105-84 (cancel) the cancel needs a reason and a confirmation', () => {
    expect(validateCancel({ reason: ' ', confirmed: false })).toEqual({
      ok: false,
      errors: [
        { field: 'contact-cancel-reason', message: CONTACT_TEXT.enterCancelReason },
        { field: 'confirm', message: CONTACT_TEXT.confirmCancel },
      ],
    });
    expect(validateCancel({ reason: ' Wrong candidate ', confirmed: true })).toEqual({
      ok: true,
      body: { reason: 'Wrong candidate' },
    });
    expect(readContactNotice({ notice: 'cancelled' })).toBe('cancelled');
    expect(readContactNotice({ notice: 'x' })).toBeUndefined();
    expect(readContactNotice({ notice: ['cancelled', 'cancelled'] })).toBeUndefined();
  });
});
