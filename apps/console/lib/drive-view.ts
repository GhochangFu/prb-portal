// The texts and the formats of the drive configuration screens (R1-29). It reads no setting and
// makes no call: the pages and the action route use these functions. The money format is
// formatPaise of @prb/ui (no second copy). No message shows a code of the API or a detail (§16).
import { formatPaise } from '@prb/ui';
import type { DriveAction, MeView, RecheckExportList, VersionView } from './admin-api.server';
import { DRIVE_TEXT, DRIVE_WORDS, TEXT, wordOf } from './messages';
import { allowsInDrive, langOf } from './navigation';
import { queryValue } from './search-params';

/** The notices that the pages show after an action. The query of the page has the closed list. */
export const DRIVE_NOTICES = [
  'prepared',
  'approved',
  'refused',
  'published',
  'awaiting_recheck',
  'recheck_approved',
  'recheck_refused',
  'changed',
  'in_progress',
  'not_newer',
  'own_version',
  'took_part',
  'changed_draft',
  'reason_required',
  'reason_too_long',
  'approval_reason_too_long',
  'recheck_stale',
  'recheck_started',
  'recheck_running',
  'recheck_too_many_late',
  'candidates_missing',
  'candidates_failed',
  'not_ready',
  'unreadable',
  'layout_overflow',
  'withdrawn',
  'withdrawal_reason_required',
] as const;

export type DriveNotice = (typeof DRIVE_NOTICES)[number];

/** The 2 notices of a reason that is not valid: the form shows them in its ErrorSummary. */
export type ReasonNotice = 'reason_required' | 'reason_too_long';

export function isReasonNotice(notice: DriveNotice): notice is ReasonNotice {
  return notice === 'reason_required' || notice === 'reason_too_long';
}

/** The error of a reason form of a page: the form that was sent and the notice of its field. */
export interface FormError {
  /**
   * `approve`: the approval of a re-check (an optional reason). `refuse`: a refusal. `withdraw`:
   * the withdraw of an approved version (R1-56).
   */
  form: 'approve' | 'refuse' | 'withdraw';
  error: ReasonNotice;
}

/**
 * The form error of the notice of a page. `approval_reason_too_long` is the error of the form
 * "Approve the re-check"; `withdrawal_reason_required` is the error of the withdraw form; the 2
 * other reason notices are the errors of a refusal form (the version page gives `reason_too_long`
 * to the withdraw form when it shows that form).
 */
export function formErrorOf(notice: DriveNotice | undefined): FormError | undefined {
  if (notice === 'approval_reason_too_long') return { form: 'approve', error: 'reason_too_long' };
  if (notice === 'withdrawal_reason_required') {
    return { form: 'withdraw', error: 'reason_required' };
  }
  return notice !== undefined && isReasonNotice(notice)
    ? { form: 'refuse', error: notice }
    : undefined;
}

// The states from which a super admin can prepare the version.
// A withdrawn version can be prepared again (R1-56, D13).
const PREPARE_FROM = ['recorded', 'refused', 'recheck_refused', 'withdrawn'];

/**
 * The controls of a version page for the staff member: `prepare`, `decide` (approve and refuse),
 * `own_version` (the text for the preparer), `changed_draft` (the text for a person who changed or
 * sent the draft, R1-108), `publish` (the link to the confirm page),
 * `recheck_link`, `recheck_and_publish` (the re-check link and the link to publish again, which
 * makes a new list after recheck_stale, planner decision P1), or undefined (no control). The
 * console decides only which controls it shows (allows() of @prb/staff); the admin group decides
 * what is allowed.
 */
export function versionControls(
  view: Pick<VersionView, 'state' | 'driveCode' | 'preparedBy' | 'decision'>,
  me: MeView | undefined,
):
  | 'prepare'
  | 'decide'
  | 'own_version'
  | 'changed_draft'
  | 'publish'
  | 'recheck_link'
  | 'recheck_and_publish'
  | undefined {
  const canPublish = me !== undefined && allowsInDrive(me, 'config.publish', view.driveCode);
  if (view.state === 'awaiting_recheck') return canPublish ? 'recheck_and_publish' : 'recheck_link';
  if (me === undefined || !canPublish) return undefined;
  if (PREPARE_FROM.includes(view.state)) return 'prepare';
  if (view.state === 'prepared') {
    if (view.preparedBy?.id === me.id) return 'own_version';
    return view.decision?.mine === 'writer' ? 'changed_draft' : 'decide';
  }
  return view.state === 'approved' ? 'publish' : undefined;
}

/** true when the re-check page shows the 2 decision forms (a PRB admin, a list that waits). */
export function canDecideRecheck(state: string, code: string, me: MeView | undefined): boolean {
  return (
    state === 'awaiting_approval' &&
    me !== undefined &&
    allowsInDrive(me, 'corrigendum.approve', code)
  );
}

const MESSAGE_OF_CODE: Readonly<Record<string, string>> = {
  invalid_state: TEXT.versionChanged,
  content_changed: TEXT.versionChanged,
  version_not_newer: TEXT.notNewer,
  approver_is_preparer: TEXT.ownVersion,
  approver_took_part: TEXT.tookPart,
  approver_changed_draft: TEXT.changedDraft,
  reason_required: TEXT.reasonRequired,
  reason_too_long: TEXT.reasonTooLong,
  recheck_unavailable: TEXT.recheckUnavailable,
  recheck_stale: TEXT.recheckStale,
  recheck_running: TEXT.recheckRunning,
  recheck_too_many_late: TEXT.recheckTooManyLate,
  test_candidates_failed: TEXT.candidatesFailed,
  test_candidates_missing: TEXT.candidatesMissing,
  drive_not_ready: TEXT.driveNotReady,
  version_unreadable: TEXT.versionUnreadable,
  legacy_layout_overflow: TEXT.layoutOverflow,
};

function isVersionNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 1 && value <= 999_999;
}

/**
 * The text of a failed action. The text depends only on the code of the error (and the version of
 * `version_in_progress`, when it is a whole number): never on the status or on other values of the
 * body. A network error and each other error give the general text.
 */
export function actionMessage(
  failure: { status: number; error?: unknown; version?: unknown } | { network: true },
): string {
  if (!('status' in failure)) return TEXT.actionFailed;
  const { error } = failure;
  if (typeof error !== 'string') return TEXT.actionFailed;
  if (error === 'version_in_progress') {
    return isVersionNumber(failure.version)
      ? DRIVE_TEXT.versionInProgress(failure.version)
      : TEXT.actionFailed;
  }
  return Object.hasOwn(MESSAGE_OF_CODE, error)
    ? (MESSAGE_OF_CODE[error] as string)
    : TEXT.actionFailed;
}

const NOTICE_OF_CODE: Readonly<Record<string, DriveNotice>> = {
  invalid_state: 'changed',
  content_changed: 'changed',
  version_not_newer: 'not_newer',
  approver_is_preparer: 'own_version',
  approver_took_part: 'took_part',
  approver_changed_draft: 'changed_draft',
  reason_required: 'reason_required',
  reason_too_long: 'reason_too_long',
  recheck_stale: 'recheck_stale',
  recheck_running: 'recheck_running',
  recheck_too_many_late: 'recheck_too_many_late',
  test_candidates_missing: 'candidates_missing',
  test_candidates_failed: 'candidates_failed',
  drive_not_ready: 'not_ready',
  version_unreadable: 'unreadable',
  legacy_layout_overflow: 'layout_overflow',
};

/** The error code of an error body of the admin group, and its version (only for 2 codes). */
export interface ErrorBody {
  error: string;
  version?: unknown;
}

/** The error code of the body of an answer, or undefined when the body has no code text. */
export function errorOf(body: unknown): ErrorBody | undefined {
  if (typeof body !== 'object' || body === null) return undefined;
  const { error, version } = body as { error?: unknown; version?: unknown };
  return typeof error === 'string' ? { error, version } : undefined;
}

/**
 * The notice of a page for the answer of the admin group (its status and the error of its body),
 * or null when the answer needs a plain page (status 500 or 503, a 401, each other 403, an answer
 * that is not known).
 */
export function noticeOf(
  status: number,
  failure: ErrorBody | undefined,
): { notice: DriveNotice; version?: number } | null {
  if (failure === undefined) return null;
  const { error, version } = failure;
  if (status === 409 && error === 'version_in_progress') {
    return isVersionNumber(version) ? { notice: 'in_progress', version } : null;
  }
  const known = [403, 409, 422].includes(status) && Object.hasOwn(NOTICE_OF_CODE, error);
  return known ? { notice: NOTICE_OF_CODE[error] as DriveNotice } : null;
}

/**
 * The notice of a page after a done action (status 200). A publish gives `awaiting_recheck` when
 * the answer has this state (a corrigendum waits for the re-check approval), `recheck_started` when
 * the check goes on after the answer (R1-92), else `published`.
 */
export function doneNotice(action: DriveAction, body: unknown): DriveNotice {
  switch (action) {
    case 'prepare':
      return 'prepared';
    case 'approve':
      return 'approved';
    case 'refuse':
      return 'refused';
    case 'publish': {
      const { state, recheckRunning } = (body ?? {}) as {
        state?: unknown;
        recheckRunning?: unknown;
      };
      if (recheckRunning === true) return 'recheck_started';
      return state === 'awaiting_recheck' ? 'awaiting_recheck' : 'published';
    }
    case 'recheck-approve':
      return 'recheck_approved';
    case 'recheck-refuse':
      return 'recheck_refused';
    case 'withdraw':
      return 'withdrawn';
  }
}

/** The path of the console route that downloads a full list of the re-check of a version. */
export function recheckExportHref(code: string, version: number, list: RecheckExportList): string {
  return `/drives/${code}/versions/${String(version)}/recheck/export?list=${list}`;
}

/** The 3 files of a version that the admin group gives for git (R1-108). */
export const VERSION_FILES = ['config', 'candidates', 'open-points'] as const;
export type VersionFile = (typeof VERSION_FILES)[number];

/** The name of the file in the folder `drives/`. open-points.json is for all drives. */
export function versionFileName(version: string, file: VersionFile): string {
  if (file === 'open-points') return 'open-points.json';
  return file === 'config' ? `v${version}.json` : `v${version}.candidates.json`;
}

/** The path of the console route that downloads a file of a recorded version (R1-108). */
export function versionFileHref(code: string, version: number, file: VersionFile): string {
  return `/drives/${code}/versions/${String(version)}/files/${file}`;
}

// The form of a version number in the query `v` (the pattern of the API contract).
const VERSION_TEXT = /^[1-9][0-9]{0,5}$/;

/**
 * The notice of the query of a page: `notice` only from the closed list DRIVE_NOTICES, and `v` (the
 * version of `in_progress`) only when it has the form of a version. Another value: no notice, or
 * no version.
 */
export function readNotice(
  params: Record<string, string | string[] | undefined>,
): { notice: DriveNotice; version?: number } | undefined {
  const value = queryValue(params, 'notice');
  const notice = DRIVE_NOTICES.find((known) => known === value);
  if (notice === undefined) return undefined;
  const v = queryValue(params, 'v');
  if (notice !== 'in_progress' || v === undefined || !VERSION_TEXT.test(v)) return { notice };
  return { notice, version: Number(v) };
}

/** The word of a publish state. A state that is not known shows "Unknown". */
export function stateWord(state: string): string {
  return wordOf(DRIVE_WORDS.versionState, state, TEXT.unknown);
}

/** A fee in paise as rupees, or the text of a fee code. */
export function formatFee(fee: number | { code: string }): string {
  if (typeof fee === 'number') return formatPaise(fee);
  if (fee.code === 'no_fee_rule') return TEXT.noFeeRule;
  if (fee.code === 'no_esahaj_fee') return TEXT.noEsahajFee;
  return TEXT.noFee;
}

/**
 * The difference of 2 fees: the amount of formatPaise and "higher" or "lower" (for 1000 paise the
 * text is the rupee sign, 10 and " higher"), or "No change". null (a fee is a code): "Not shown".
 */
export function formatFeeDifference(paise: number | null): string {
  if (paise === null) return TEXT.notShown;
  if (paise === 0) return TEXT.noChange;
  return DRIVE_TEXT.feeDifference(formatPaise(Math.abs(paise)), paise > 0);
}

const IST_DATE_TIME = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Asia/Kolkata',
  hour12: true,
  day: 'numeric',
  month: 'long',
  year: 'numeric',
  hour: 'numeric',
  minute: '2-digit',
  second: '2-digit',
});

/** '31 March 2024, 11:59:59 pm IST'. No value: "Not set". */
export function formatIstDateTime(value: string | null): string {
  if (value === null) return TEXT.notSet;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return TEXT.notSet;
  const parts = IST_DATE_TIME.formatToParts(date);
  const part = (type: Intl.DateTimeFormatPartTypes): string =>
    parts.find((p) => p.type === type)?.value ?? '';
  const period = part('dayPeriod').toLowerCase();
  return `${part('day')} ${part('month')} ${part('year')}, ${part('hour')}:${part('minute')}:${part('second')} ${period} IST`;
}

/** A value of a change as a text. An object or a list never shows as raw JSON. */
export function formatChangeValue(value: unknown): { text: string; lang?: 'bn' } {
  if (value === null || value === undefined) return { text: TEXT.notSet };
  if (typeof value === 'string') {
    const lang = langOf(value);
    return lang === undefined ? { text: value } : { text: value, lang };
  }
  if (typeof value === 'number') return { text: String(value) };
  if (typeof value === 'boolean') return { text: value ? TEXT.yes : TEXT.no };
  return { text: TEXT.changedObject };
}

/** The most code points of a reason (the admin group checks the same limit). */
export const REASON_MAX = 1000;

/** The error of a reason of a refusal: empty or only white space, or more than 1000 code points. */
export function reasonError(text: string): 'reason_required' | 'reason_too_long' | null {
  if (text.trim() === '') return 'reason_required';
  return Array.from(text).length > REASON_MAX ? 'reason_too_long' : null;
}
