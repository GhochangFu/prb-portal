// The pure functions of the held-application pages (R1-68 Task 12): the query of the list page, the
// links, the words, the form errors before the call, and the outcome of each answer of the admin
// group to a decision.
import { describe, expect, it } from 'vitest';
import {
  HOLD_DECISIONS,
  HOLD_ID,
  HOLD_NOTICES,
  decisionWordOf,
  holdFormErrorText,
  holdFormErrors,
  holdHref,
  holdListHref,
  holdOutcome,
  holdQuery,
  readHoldFormError,
  readHoldNotice,
} from '../lib/hold-view.js';
import { HOLD_TEXT } from '../lib/messages.js';

const RD = 'Same person: the first application stays valid';
const ID = '0B7F3C1E-2D4A-4B5C-8D6E-7F8091A2B3C4';

describe('the view functions of the held applications', () => {
  it('TC-R1-68-77 (view) the query, the links and the words of a hold', () => {
    expect(holdQuery({})).toEqual({ drive: null, cursor: null });
    expect(holdQuery({ drive: 't_nofee_2024' })).toEqual({ drive: 't_nofee_2024', cursor: null });
    expect(holdQuery({ drive: '' })).toEqual({ drive: null, cursor: null });
    const cursor = `${'a'.repeat(20)}.0123456789abcdef`;
    expect(holdQuery({ drive: 'kpsi26', cursor })).toEqual({ drive: 'kpsi26', cursor });
    for (const bad of [
      { drive: 'T_NOFEE' },
      { drive: ['a', 'b'] },
      { x: '1' },
      { drive: "kpsi26' OR '1'='1" },
      { drive: 'kpsi26', cursor: 'abc' },
      { cursor },
    ]) {
      expect(holdQuery(bad), JSON.stringify(bad)).toEqual({ error: true });
    }

    expect(holdListHref('t_nofee_2024', null)).toBe('/holds?drive=t_nofee_2024');
    expect(holdListHref('kpsi26', cursor)).toBe(`/holds?drive=kpsi26&cursor=${cursor}`);
    expect(holdHref('kpsi26', ID)).toBe(`/holds/kpsi26/${ID.toLowerCase()}`);
    expect(HOLD_ID.test(ID)).toBe(true);
    expect(HOLD_ID.test('abc')).toBe(false);
    expect(HOLD_DECISIONS).toEqual(['release', 'cancel']);

    expect(decisionWordOf('release')).toBe('Released');
    expect(decisionWordOf('cancel')).toBe('Cancelled');
    expect(decisionWordOf('lifted')).toBe('Lifted after an unlink');
    expect(decisionWordOf('merge')).toBe('Unknown');

    expect(HOLD_TEXT.listTitle).toBe('Held applications – WBPRB Admin Console');
    expect(HOLD_TEXT.holdTitle).toBe('Held application – WBPRB Admin Console');
    expect(HOLD_TEXT.heading).toBe('Held applications');
    expect(HOLD_TEXT.holdHeading).toBe('Held application');
    expect(HOLD_TEXT.viewLink('TN24000002')).toBe('View the hold of TN24000002');
    expect(HOLD_TEXT.empty).toBe('No held applications in this drive.');
  });

  it('TC-R1-68-78 (view) the form errors before the call', () => {
    expect(holdFormErrors('', '')).toEqual(['decision_required', 'reason_required']);
    expect(holdFormErrors('cancel', '')).toEqual(['reason_required']);
    expect(holdFormErrors('cancel', ' \t\n')).toEqual(['reason_required']);
    expect(holdFormErrors('cancel', 'a'.repeat(1001))).toEqual(['reason_too_long']);
    expect(holdFormErrors('cancel', 'কি'.repeat(500))).toEqual([]);
    expect(holdFormErrors('lift', RD)).toEqual(['decision_required']);
    expect(holdFormErrors('cancel', RD)).toEqual([]);
    expect(holdFormErrors('release', RD)).toEqual([]);

    expect(holdFormErrorText('decision_required')).toBe('Select a decision');
    expect(holdFormErrorText('reason_required')).toBe('Enter the reason');
    expect(holdFormErrorText('reason_too_long')).toBe(
      'The reason must be 1000 characters or fewer',
    );

    // The query of the page after the act route: form=decision and 1 or 2 different codes.
    expect(readHoldFormError({ form: 'decision', error: 'reason_required' })).toEqual([
      'reason_required',
    ]);
    expect(
      readHoldFormError({ form: 'decision', error: ['decision_required', 'reason_required'] }),
    ).toEqual(['decision_required', 'reason_required']);
    expect(readHoldFormError({ error: 'reason_required' })).toEqual([]);
    expect(readHoldFormError({ form: 'decision', error: 'drop_table' })).toEqual([]);
    expect(
      readHoldFormError({ form: 'decision', error: ['reason_required', 'reason_required'] }),
    ).toEqual([]);
    expect(readHoldFormError({ form: 'decision' })).toEqual([]);
  });

  it('TC-R1-68-80 (view) a 409 gives the notice already-decided', () => {
    expect(holdOutcome('release', { status: 200, body: { state: 'submitted' } })).toEqual({
      kind: 'notice',
      notice: 'released',
    });
    expect(holdOutcome('cancel', { status: 200, body: { state: 'cancelled' } })).toEqual({
      kind: 'notice',
      notice: 'cancelled',
    });
    expect(holdOutcome('cancel', { status: 409, body: { error: 'hold_already_decided' } })).toEqual(
      { kind: 'notice', notice: 'already-decided' },
    );
    expect(holdOutcome('cancel', { status: 422, body: { error: 'reason_required' } })).toEqual({
      kind: 'form-error',
      error: 'reason_required',
    });
    expect(holdOutcome('cancel', { status: 422, body: { error: 'reason_too_long' } })).toEqual({
      kind: 'form-error',
      error: 'reason_too_long',
    });
    expect(holdOutcome('cancel', { status: 401, body: null })).toEqual({ kind: 'session-ended' });
    expect(holdOutcome('cancel', { status: 403, body: null })).toEqual({ kind: 'no-access' });
    expect(holdOutcome('cancel', { status: 404, body: { error: 'hold_not_found' } })).toEqual({
      kind: 'not-found',
    });
    expect(holdOutcome('cancel', { status: 409, body: { error: 'other' } })).toEqual({
      kind: 'failed',
    });
    expect(holdOutcome('cancel', { status: 422, body: { error: 'x' } })).toEqual({
      kind: 'failed',
    });
    expect(holdOutcome('cancel', { status: 500, body: null })).toEqual({ kind: 'failed' });
    expect(holdOutcome('cancel', { network: true })).toEqual({ kind: 'failed' });

    // The notice of the page query: only a key of the closed list.
    expect(HOLD_NOTICES).toEqual(['released', 'cancelled', 'already-decided']);
    expect(readHoldNotice({ notice: 'already-decided' })).toBe('already-decided');
    expect(readHoldNotice({ notice: 'released' })).toBe('released');
    expect(readHoldNotice({ notice: '<script>' })).toBeUndefined();
    expect(readHoldNotice({ notice: ['released', 'cancelled'] })).toBeUndefined();
    expect(readHoldNotice({})).toBeUndefined();
    expect(HOLD_TEXT.notices['already-decided']).toBe(
      'This hold was already decided. The page shows the current decision.',
    );
    expect(HOLD_TEXT.notices.released).toBe('The application is released. It is valid now.');
    expect(HOLD_TEXT.notices.cancelled).toBe('The application is cancelled.');
  });
});
