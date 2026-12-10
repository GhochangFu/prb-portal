import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  actionMessage,
  errorOf,
  formatChangeValue,
  formatFee,
  formatFeeDifference,
  formatIstDateTime,
  noticeOf,
  readNotice,
  reasonError,
  REASON_MAX,
  stateWord,
} from '../lib/drive-view.js';
import { TEXT } from '../lib/messages.js';

const GENERIC = 'The action cannot be done now. Try again later.';
const CHANGED =
  'This version changed while you looked at it. The page now shows its current state.';

describe('drive configuration texts and formats', () => {
  it('TC-R1-29-70 the message of each failure has no technical detail', () => {
    const cases: [Parameters<typeof actionMessage>[0], string][] = [
      [{ status: 409, error: 'invalid_state' }, CHANGED],
      [
        { status: 409, error: 'version_in_progress', version: 2 },
        'Version 2 of this drive is in progress. Finish or refuse it first.',
      ],
      [
        { status: 409, error: 'version_not_newer' },
        'Only a version higher than the published version can be published.',
      ],
      [{ status: 409, error: 'content_changed' }, CHANGED],
      [
        { status: 403, error: 'approver_is_preparer' },
        'You prepared this version. Another super admin must approve it.',
      ],
      [{ status: 422, error: 'reason_required' }, 'Enter the reason for the refusal'],
      [{ status: 422, error: 'reason_too_long' }, 'The reason must be 1000 characters or fewer'],
      [
        { status: 503, error: 'recheck_unavailable' },
        'The applications cannot be checked now. Nothing has changed. Try again later.',
      ],
      [{ status: 500, error: 'internal_error' }, GENERIC],
      [{ status: 418, error: 'x', detail: 'select * from t' } as { status: number }, GENERIC],
      [{ network: true }, GENERIC],
      [{ status: 409, error: 'version_in_progress', version: "2'--" }, GENERIC],
      [{ status: 409, error: 'version_in_progress', version: 1.5 }, GENERIC],
    ];
    for (const [failure, text] of cases) {
      const message = actionMessage(failure);
      expect(message, JSON.stringify(failure)).toBe(text);
      expect(message).not.toMatch(/select|ECONNREFUSED|\b[45]\d\d\b|_/);
    }
  });

  it('TC-R1-29-70 (texts) the other failures of the notes have a text', () => {
    expect(actionMessage({ status: 409, error: 'recheck_stale' })).toBe(
      'The applications changed after the list was made. A super admin must publish the version again to make a new list.',
    );
    expect(actionMessage({ status: 422, error: 'test_candidates_failed' })).toBe(
      'The test candidates do not pass with this version. It cannot be approved.',
    );
    expect(actionMessage({ status: 422, error: 'test_candidates_missing' })).toBe(
      'This version has no test candidates. Record it again with its test candidate file.',
    );
    expect(actionMessage({ status: 409, error: 'drive_not_ready' })).toBe(
      'This drive is not ready.',
    );
    expect(actionMessage({ status: 409, error: 'version_unreadable' })).toBe(
      'This version cannot be read. Tell the technical team.',
    );
    expect(TEXT.cutList).toBe('The first 1000 are shown.');
    expect(TEXT.changedObject).toBe('Changed (see the configuration file)');
  });

  it('TC-R1-29-70 (notice) an answer of the admin group maps to a notice of a page', () => {
    expect(noticeOf(409, errorOf({ error: 'invalid_state', state: 'refused' }))).toEqual({
      notice: 'changed',
    });
    expect(noticeOf(409, errorOf({ error: 'content_changed' }))).toEqual({ notice: 'changed' });
    expect(noticeOf(409, errorOf({ error: 'version_in_progress', version: 2 }))).toEqual({
      notice: 'in_progress',
      version: 2,
    });
    expect(noticeOf(409, errorOf({ error: 'version_in_progress', version: '2' }))).toBeNull();
    expect(noticeOf(409, errorOf({ error: 'version_not_newer' }))).toEqual({ notice: 'not_newer' });
    expect(noticeOf(403, errorOf({ error: 'approver_is_preparer' }))).toEqual({
      notice: 'own_version',
    });
    expect(noticeOf(422, errorOf({ error: 'reason_required' }))).toEqual({
      notice: 'reason_required',
    });
    expect(noticeOf(422, errorOf({ error: 'reason_too_long' }))).toEqual({
      notice: 'reason_too_long',
    });
    expect(noticeOf(409, errorOf({ error: 'recheck_stale' }))).toEqual({ notice: 'recheck_stale' });
    expect(noticeOf(422, errorOf({ error: 'test_candidates_missing' }))).toEqual({
      notice: 'candidates_missing',
    });
    expect(noticeOf(422, errorOf({ error: 'test_candidates_failed' }))).toEqual({
      notice: 'candidates_failed',
    });
    expect(noticeOf(409, errorOf({ error: 'drive_not_ready' }))).toEqual({ notice: 'not_ready' });
    expect(noticeOf(409, errorOf({ error: 'version_unreadable' }))).toEqual({
      notice: 'unreadable',
    });
    // Not a notice: the route shows a plain page.
    expect(noticeOf(500, errorOf({ error: 'internal_error' }))).toBeNull();
    expect(noticeOf(503, errorOf({ error: 'recheck_unavailable' }))).toBeNull();
    expect(noticeOf(403, errorOf({ error: 'forbidden' }))).toBeNull();
    expect(noticeOf(409, errorOf(null))).toBeNull();
    expect(noticeOf(409, errorOf('invalid_state'))).toBeNull();
    // The body is read 1 time: a code that is not a text is no code.
    expect(errorOf({ error: 7, version: 2 })).toBeUndefined();
    expect(errorOf({ error: 'version_in_progress', version: 2, state: 'x' })).toEqual({
      error: 'version_in_progress',
      version: 2,
    });
    expect(noticeOf(409, undefined)).toBeNull();
  });

  it('TC-R1-29-71 fees and dates are readable', () => {
    expect(formatFee(17000)).toBe('₹170');
    expect(formatFeeDifference(1000)).toBe('₹10 higher');
    expect(formatFeeDifference(-1000)).toBe('₹10 lower');
    expect(formatFeeDifference(0)).toBe('No change');
    expect(formatFee({ code: 'no_fee_rule' })).toBe('No fee rule applies');
    expect(formatFee({ code: 'no_esahaj_fee' })).toBe('No e-Sahaj fee applies');
    expect(formatFee({ code: 'other' })).toBe('No fee is shown');
    expect(formatFeeDifference(null)).toBe('Not shown');
    expect(formatIstDateTime('2024-03-31T23:59:59+05:30')).toBe('31 March 2024, 11:59:59 pm IST');
    expect(formatIstDateTime('2024-03-31T18:30:00Z')).toBe('1 April 2024, 12:00:00 am IST');
    expect(formatIstDateTime('2024-04-01T06:30:05Z')).toBe('1 April 2024, 12:00:05 pm IST');
    expect(formatIstDateTime(null)).toBe('Not set');
  });

  it('TC-R1-29-71 (source) drive-view.ts uses formatPaise of @prb/ui and has no money text', () => {
    const source = readFileSync(
      fileURLToPath(new URL('../lib/drive-view.ts', import.meta.url)),
      'utf8',
    );
    expect(source).toMatch(/import\s*\{[^}]*\bformatPaise\b[^}]*\}\s*from\s*'@prb\/ui'/);
    expect(source).not.toContain('₹');
    expect(source).not.toMatch(/\/\s*100/);
  });

  it('TC-R1-29-71 (values) a value of a change is a text, never raw JSON', () => {
    expect(formatChangeValue('GEN')).toEqual({ text: 'GEN' });
    expect(formatChangeValue('শ্রেণি')).toEqual({ text: 'শ্রেণি', lang: 'bn' });
    expect(formatChangeValue(12)).toEqual({ text: '12' });
    expect(formatChangeValue(true)).toEqual({ text: 'Yes' });
    expect(formatChangeValue(false)).toEqual({ text: 'No' });
    expect(formatChangeValue(null)).toEqual({ text: 'Not set' });
    expect(formatChangeValue(undefined)).toEqual({ text: 'Not set' });
    expect(formatChangeValue({ a: 1 })).toEqual({ text: 'Changed (see the configuration file)' });
    expect(formatChangeValue([1, 2])).toEqual({ text: 'Changed (see the configuration file)' });
  });

  it('TC-R1-29-71 (states) each state has a word', () => {
    expect(
      [
        'recorded',
        'prepared',
        'approved',
        'refused',
        'awaiting_recheck',
        'recheck_refused',
        'published',
        'superseded',
      ].map(stateWord),
    ).toEqual([
      'Recorded',
      'Prepared',
      'Approved',
      'Refused',
      'Waiting for re-check approval',
      'Re-check refused',
      'Published',
      'Replaced',
    ]);
    expect(stateWord('weird')).toBe('Unknown');
  });

  it('TC-R1-29-76 (reason) the reason is checked in code points', () => {
    expect(REASON_MAX).toBe(1000);
    expect(reasonError('')).toBe('reason_required');
    expect(reasonError(' \n')).toBe('reason_required');
    expect(reasonError('ক'.repeat(1000))).toBeNull();
    expect(reasonError('ক'.repeat(1001))).toBe('reason_too_long');
    expect(reasonError('😀'.repeat(1000))).toBeNull();
  });

  it('TC-R1-29-79 (page) the notice and the version of a page come from a closed list and a pattern', () => {
    expect(readNotice({ notice: 'changed' })).toEqual({ notice: 'changed' });
    expect(readNotice({ notice: 'published' })).toEqual({ notice: 'published' });
    expect(readNotice({ notice: ['approved', 'refused'] })).toEqual({ notice: 'approved' });
    expect(readNotice({ notice: 'in_progress', v: '2' })).toEqual({
      notice: 'in_progress',
      version: 2,
    });
    // A version that does not have the form of a version: the notice has no version.
    for (const v of ['0', '02', '1234567', '2x', '<b>', undefined]) {
      expect(readNotice({ notice: 'in_progress', v }), String(v)).toEqual({
        notice: 'in_progress',
      });
    }
    for (const notice of ['', 'Changed', 'toString', '__proto__', '<script>', 'internal_error']) {
      expect(readNotice({ notice, v: '2' }), notice).toBeUndefined();
    }
    expect(readNotice({})).toBeUndefined();
  });
});
