import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  actionMessage,
  canDecideRecheck,
  errorOf,
  formErrorOf,
  formatChangeValue,
  formatFee,
  formatFeeDifference,
  formatIstDateTime,
  noticeOf,
  readNotice,
  reasonError,
  recheckExportHref,
  REASON_MAX,
  stateWord,
  doneNotice,
  versionControls,
  versionFileHref,
  versionFileName,
} from '../lib/drive-view.js';
import type { MeView, VersionView } from '../lib/admin-api.server.js';
import { DRIVE_TEXT, DRIVE_WORDS, TEXT } from '../lib/messages.js';

const GENERIC = 'The action cannot be done now. Try again later.';
const CHANGED =
  'This version changed while you looked at it. The page now shows its current state.';

const CHANGED_DRAFT =
  'You changed or sent the draft of this version. Another person must approve it.';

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
      'Applications changed after the list was made, or a new list replaced it. Look at the list on this page. Then tick “Also check and approve the applications that changed after this list”, or ask a super admin to publish the version again.',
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

  it('TC-R1-90-18 (publish) legacy_layout_overflow has its own text and notice', () => {
    const text =
      'This version does not fit page 2 of the application PDF. Upload a new version with fewer or shorter PDF lines.';
    expect(actionMessage({ status: 422, error: 'legacy_layout_overflow' })).toBe(text);
    expect(noticeOf(422, errorOf({ error: 'legacy_layout_overflow' }))).toEqual({
      notice: 'layout_overflow',
    });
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

  it('TC-R1-108-136 (texts) a person of the version gets a clear text and its own notice', () => {
    const failure = { error: 'approver_took_part' };
    expect(actionMessage({ status: 403, ...failure })).toBe(
      'You prepared, approved or published this version. Another PRB admin must approve its re-check.',
    );
    expect(noticeOf(403, errorOf(failure))).toEqual({ notice: 'took_part' });
    expect(readNotice({ notice: 'took_part' })).toEqual({ notice: 'took_part' });
  });

  it('TC-R1-108-130 (console) a writer of the draft gets a clear text and its own notice', () => {
    const failure = { error: 'approver_changed_draft' };
    expect(actionMessage({ status: 403, ...failure })).toBe(CHANGED_DRAFT);
    expect(noticeOf(403, errorOf(failure))).toEqual({ notice: 'changed_draft' });
    expect(readNotice({ notice: 'changed_draft' })).toEqual({ notice: 'changed_draft' });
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
  it('TC-R1-29-77 (form) a reason notice names the form of the error', () => {
    expect(readNotice({ notice: 'approval_reason_too_long' })).toEqual({
      notice: 'approval_reason_too_long',
    });
    expect(formErrorOf('reason_required')).toEqual({ form: 'refuse', error: 'reason_required' });
    expect(formErrorOf('reason_too_long')).toEqual({ form: 'refuse', error: 'reason_too_long' });
    expect(formErrorOf('approval_reason_too_long')).toEqual({
      form: 'approve',
      error: 'reason_too_long',
    });
    for (const notice of ['approved', 'changed', 'in_progress'] as const) {
      expect(formErrorOf(notice), notice).toBeUndefined();
    }
    expect(formErrorOf(undefined)).toBeUndefined();
  });

  it('TC-R1-56-16 (texts) the state word and the notices of the withdraw', () => {
    expect(stateWord('withdrawn')).toBe('Withdrawn');
    expect(stateWord('weird')).toBe('Unknown');
    expect(DRIVE_WORDS.versionState.withdrawn).toBe('Withdrawn');
    expect(doneNotice('withdraw', { state: 'withdrawn' })).toBe('withdrawn');
    expect(readNotice({ notice: 'withdrawn' })).toEqual({ notice: 'withdrawn' });
    expect(readNotice({ notice: 'withdrawal_reason_required' })).toEqual({
      notice: 'withdrawal_reason_required',
    });
    expect(formErrorOf('withdrawal_reason_required')).toEqual({
      form: 'withdraw',
      error: 'reason_required',
    });
    // The 2 reason notices of R1-29 stay with the refusal form.
    expect(formErrorOf('reason_required')).toEqual({ form: 'refuse', error: 'reason_required' });
    expect(DRIVE_TEXT.withdrawVersion).toBe('Withdraw this version');
    expect(DRIVE_TEXT.withdrawalReason).toBe('Reason for the withdrawal');
    expect(DRIVE_TEXT.withdrawHint).toBe(
      'The version will not be published. You can prepare it again later.',
    );
    expect(DRIVE_TEXT.withdrawnDone).toBe('The version is withdrawn.');
    expect(DRIVE_TEXT.withdrawalReasonRequired).toBe('Enter the reason for the withdrawal');
    expect(DRIVE_TEXT.withdrawnBy).toBe('Withdrawn by');
    expect(DRIVE_TEXT.withdrawnAt).toBe('Withdrawn at');
    // The R1-29 texts that the withdraw uses do not change.
    expect(TEXT.reasonRequired).toBe('Enter the reason for the refusal');
    expect(TEXT.reasonTooLong).toBe('The reason must be 1000 characters or fewer');
    expect(reasonError('')).toBe('reason_required');
    expect(reasonError('ক'.repeat(1001))).toBe('reason_too_long');
  });

  it('TC-R1-55-15 (texts) the 2 link texts and the link path', () => {
    expect(DRIVE_TEXT.recheckDownloadNotEligible).toBe(
      'Download the full list of applications that are not eligible now (CSV)',
    );
    expect(DRIVE_TEXT.recheckDownloadFeeChanges).toBe(
      'Download the full list of fee differences (CSV)',
    );
    expect(recheckExportHref('kp_cons_2024', 2, 'fee_changes')).toBe(
      '/drives/kp_cons_2024/versions/2/recheck/export?list=fee_changes',
    );
    expect(recheckExportHref('kp_cons_2024', 999999, 'not_eligible')).toBe(
      '/drives/kp_cons_2024/versions/999999/recheck/export?list=not_eligible',
    );
  });
});

function me(id: string, role: string): MeView {
  return {
    id,
    email: `${id}@prb.example.test`,
    name: id,
    role,
    passwordMustChange: false,
    permissions: [],
  };
}

const SA1 = me('sa1', 'super_admin');
const SA2 = me('sa2', 'super_admin');
const PA1 = me('pa1', 'prb_admin');

function view(
  state: string,
  preparedBy: string | null = null,
  decision: VersionView['decision'] = null,
): Pick<VersionView, 'state' | 'driveCode' | 'preparedBy' | 'decision'> {
  return {
    state,
    driveCode: 'kp_cons_2024',
    preparedBy: preparedBy === null ? null : { id: preparedBy, name: preparedBy },
    decision,
  };
}

describe('the files of a version', () => {
  it('TC-R1-108-118 (links) each file has 1 route and the name of the folder drives/', () => {
    const files = ['config', 'candidates', 'open-points'] as const;
    expect(files.map((file) => versionFileHref('kp_cons_2024', 4, file))).toEqual([
      '/drives/kp_cons_2024/versions/4/files/config',
      '/drives/kp_cons_2024/versions/4/files/candidates',
      '/drives/kp_cons_2024/versions/4/files/open-points',
    ]);
    expect(files.map((file) => versionFileName('4', file))).toEqual([
      'v4.json',
      'v4.candidates.json',
      'open-points.json',
    ]);
  });
});

describe('the controls of a drive page', () => {
  it('TC-R1-29-74 (controls) the controls of a version follow the state and the permission', () => {
    for (const state of ['recorded', 'refused', 'recheck_refused']) {
      expect(versionControls(view(state), SA1), state).toBe('prepare');
    }
    expect(versionControls(view('prepared', 'sa1'), SA2)).toBe('decide');
    expect(versionControls(view('prepared', 'sa1'), SA1)).toBe('own_version');
    expect(versionControls(view('approved', 'sa1'), SA1)).toBe('publish');
    // A re-check link for each staff member that can read the version (TC-R1-29-86 (controls)).
    expect(versionControls(view('awaiting_recheck', 'sa1'), PA1)).toBe('recheck_link');
    expect(versionControls(view('awaiting_recheck', 'sa1'), undefined)).toBe('recheck_link');
    // No config.publish: no control.
    for (const state of ['recorded', 'prepared', 'approved', 'published', 'superseded']) {
      expect(versionControls(view(state, 'sa1'), PA1), state).toBeUndefined();
      expect(versionControls(view(state, 'sa1'), undefined), state).toBeUndefined();
    }
    expect(versionControls(view('published', 'sa1'), SA1)).toBeUndefined();
  });

  it('TC-R1-108-113 (controls) a writer of the draft has no decision', () => {
    const prepared = (mine: 'preparer' | 'writer' | null, anySuperAdminLeft = true) =>
      view('prepared', 'sa1', { mine, anySuperAdminLeft });
    expect(versionControls(prepared('writer'), SA2)).toBe('changed_draft');
    expect(versionControls(prepared('writer', false), SA2)).toBe('changed_draft');
    expect(versionControls(prepared(null), SA2)).toBe('decide');
    expect(versionControls(prepared('preparer'), SA1)).toBe('own_version');
    // A person with no config.publish has no control in each case.
    expect(versionControls(prepared('writer'), PA1)).toBeUndefined();
  });

  it('TC-R1-29-86 (controls) in awaiting_recheck config.publish also gives the link to publish again', () => {
    // A super admin publishes the version again to make a new list after recheck_stale (planner
    // decision P1): the re-check link and the link "Publish again".
    for (const staff of [SA1, SA2]) {
      expect(versionControls(view('awaiting_recheck', 'sa1'), staff), staff.id).toBe(
        'recheck_and_publish',
      );
    }
    // No config.publish: only the re-check link.
    expect(versionControls(view('awaiting_recheck', 'sa1'), PA1)).toBe('recheck_link');
    expect(versionControls(view('awaiting_recheck', 'sa1'), undefined)).toBe('recheck_link');
  });

  it('TC-R1-29-77 (controls) only a PRB admin decides a re-check that waits', () => {
    expect(canDecideRecheck('awaiting_approval', 'kp_cons_2024', PA1)).toBe(true);
    expect(canDecideRecheck('awaiting_approval', 'kp_cons_2024', SA1)).toBe(false);
    expect(canDecideRecheck('awaiting_approval', 'kp_cons_2024', undefined)).toBe(false);
    for (const state of ['approved', 'refused', 'stale']) {
      expect(canDecideRecheck(state, 'kp_cons_2024', PA1), state).toBe(false);
    }
  });
});
