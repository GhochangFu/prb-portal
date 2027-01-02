// The texts of the console screens (English only) and the messages for the answers of the admin
// group. No message shows a code of the API or a technical detail (spec §16).

export const TEXT = {
  credentials: 'The e-mail address or the password is not correct.',
  code: 'The code is not correct. Enter the 6-digit code from your authenticator app.',
  unavailableSignIn: 'The sign-in service is not available now. Try again later.',
  pendingEnded: 'The time to enter the code has ended. Sign in again.',
  enrolmentStarted: 'The set-up has already started. Sign in again to start again.',
  sessionEnded: 'Your session has ended. Sign in again.',
  signedOut: 'You have signed out.',
  unavailable: 'The console is not available now. Try again later.',
  tooManyLater: 'Too many tries. Try again later.',
  codesOnce: 'The recovery codes are shown only 1 time',
  noAccess: 'You do not have access to this page',
  noFunction: 'Your account has no function in the console now. Ask a super admin.',
  noReadyDrive: 'No drive is ready yet.',
  emptyTitle: 'No figures yet',
  emptyBody: 'The figures show here after the first calculation. The calculation runs each minute.',
  figuresError: 'The figures cannot be shown now. Try again in a minute.',
  driveNotFound: 'Drive not found',
  notGiven: 'Not given',
  enterEmail: 'Enter your e-mail address',
  enterPassword: 'Enter your password',
  enterCode: 'Enter the 6-digit code',
  codeFormat: 'Enter the 6-digit code from your authenticator app',
  passwordsDiffer: 'The 2 new passwords are not the same.',
  actionFailed: 'The action cannot be done now. Try again later.',
  versionChanged:
    'This version changed while you looked at it. The page now shows its current state.',
  ownVersion: 'You prepared this version. Another super admin must approve it.',
  tookPart:
    'You prepared, approved or published this version. Another PRB admin must approve its re-check.',
  // An approval and the approval of a re-check have this refusal (R1-108).
  changedDraft: 'You changed or sent the draft of this version. Another person must approve it.',
  noApproverLeft:
    'No active super admin can approve this version, because each one prepared it or changed its draft. Another super admin account is necessary.',
  notNewer: 'Only a version higher than the published version can be published.',
  reasonRequired: 'Enter the reason for the refusal',
  reasonTooLong: 'The reason must be 1000 characters or fewer',
  recheckUnavailable:
    'The applications cannot be checked now. Nothing has changed. Try again later.',
  recheckStale:
    'Applications changed after the list was made, or a new list replaced it. Look at the list on this page. Then tick “Also check and approve the applications that changed after this list”, or ask a super admin to publish the version again.',
  recheckTooManyLate:
    'Too many applications changed after the list was made, or the check of them took too long. Nothing has changed. A super admin must publish the version again to make a new list.',
  recheckRunning:
    'The applications are checked now. The version cannot be published again before the check ends.',
  candidatesFailed: 'The test candidates do not pass with this version. It cannot be approved.',
  candidatesMissing:
    'This version has no test candidates. Record it again with its test candidate file.',
  driveNotReady: 'This drive is not ready.',
  versionUnreadable: 'This version cannot be read. Tell the technical team.',
  layoutOverflow:
    'This version does not fit page 2 of the application PDF. Upload a new version with fewer or shorter PDF lines.',
  changedObject: 'Changed (see the configuration file)',
  cutList: 'The first 1000 are shown.',
  notSet: 'Not set',
  noFeeRule: 'No fee rule applies',
  noEsahajFee: 'No e-Sahaj fee applies',
  noFee: 'No fee is shown',
  noChange: 'No change',
  notShown: 'Not shown',
  yes: 'Yes',
  no: 'No',
  unknown: 'Unknown',
  noticePrepared: 'The version is prepared. Another super admin must approve it.',
  noticeApproved: 'The version is approved.',
  noticeRefused: 'The version is refused.',
  noticeAwaitingRecheck:
    'The version is published. The list of applications waits for the approval of a PRB admin.',
  noticeRecheckStarted:
    'The check of the applications started and needs some time. This page shows its progress.',
  noticeRecheckApproved: 'The re-check is approved. The version is published.',
  noticeRecheckRefused: 'The re-check is refused.',
  noticePublished: 'The version is published.',
  actionFailedTitle: 'The action cannot be done now',
  recheckUnavailableTitle: 'The applications cannot be checked now',
  actionsHeading: 'Actions',
  preparePublish: 'Prepare for publish',
  approve: 'Approve',
  refuse: 'Refuse',
  publish: 'Publish',
  // A version that waits for the re-check approval: publish again to make a new list.
  publishAgain: 'Publish again',
  recheckLink: 'Re-check of the applications',
  decisionHeading: 'Decision of the PRB admin',
  approveRecheck: 'Approve the re-check',
  refuseRecheck: 'Refuse the re-check',
  refusalReason: 'Reason for the refusal',
  approvalReason: 'Reason for the approval',
  contentHashOfVersion: 'Content hash of this version:',
  publishExplain:
    'If the drive has a published version, the applications are checked again. The new version is published when a PRB admin approves the list.',
  publishAgainExplain:
    'The applications are checked again and a new list replaces the list that waits. The new version is published when a PRB admin approves the new list.',
  publishNotNow:
    'This version cannot be published now. Only an approved version, or a version that waits for the re-check approval, can be published.',
  // The staff password reset (R1-45).
  forgotLink: 'Forgot your password?',
  resetTitle: 'Reset your password',
  resetLead: 'We send a 6-digit code to your staff e-mail address.',
  resetSendCode: 'Send code',
  resetCodeSent:
    'If this e-mail address belongs to a staff account that can reset its password, we sent a code to it. The code is valid for 10 minutes.',
  resetCodeTitle: 'Enter the code and a new password',
  resetChange: 'Change password',
  resetCodeInvalid: 'The code is not correct or has ended. Check the e-mail or ask for a new code.',
  resetVerificationEnded: 'The time to change the password has ended. Ask for a new code.',
  resetConfirmMismatch: 'The 2 passwords are not the same.',
  resetEmailForm: 'Enter an e-mail address in the correct form, like name@example.com',
  resetCodeRequired: 'Enter the 6-digit code from the e-mail',
  resetPasswordRequired: 'Enter a new password',
  resetUnavailable: 'The service is not available now. Try again later.',
  noticePasswordReset:
    'Your password is changed. Sign in with your new password and your authenticator app.',
  // The warning before the end of the staff session (R1-52). <time> is the text of
  // warningTimeText (lib/session-warning.ts).
  warningTitle: 'Your session will end soon',
  warningText:
    'You did nothing in the console for some time. For your security, your session ends in <time>.',
  warningAbsolute:
    'Your session reaches its time limit in <time>. Save your work. Then sign in again.',
  warningStay: 'Stay signed in',
  warningSignOut: 'Sign out',
} as const;

// A version that waits for the re-check approval, and its re-check: the 2 pages show 1 text.
const AWAITING_RECHECK = 'Waiting for re-check approval';

// The words of the values of the drive configuration pages (R1-29). A value that is not in a list
// shows TEXT.unknown (a state) or TEXT.notShown (another value). "Unknown" is the 1 word for a
// value that the admin group does not know.
export const DRIVE_WORDS = {
  /** The publish state of a version. */
  versionState: {
    recorded: 'Recorded',
    prepared: 'Prepared',
    approved: 'Approved',
    refused: 'Refused',
    awaiting_recheck: AWAITING_RECHECK,
    recheck_refused: 'Re-check refused',
    published: 'Published',
    superseded: 'Replaced',
    withdrawn: 'Withdrawn',
  },
  /** The state of a re-check of the applications. */
  recheckState: {
    awaiting_approval: AWAITING_RECHECK,
    approved: 'Approved',
    refused: 'Refused',
    stale: 'Replaced by a new list',
  },
  /** Why a re-check made no list (R1-92), and what to do. */
  recheckFailure: {
    source_unavailable:
      'The applications of the drive cannot be read. Publish again later. If it fails again, tell the technical team.',
    application_unreadable:
      'The data of one or more applications cannot be read. Tell the technical team.',
    version_unreadable: 'An older version of the drive cannot be read. Tell the technical team.',
    version_changed: 'The version or the drive changed during the check. Publish again.',
    interrupted: 'The check stopped before its end. Publish again.',
    internal: 'The check failed. Tell the technical team.',
  },
  /** The sections of the compare view, in the order of the page. */
  section: {
    dates: 'Dates and edit window',
    eligibility: 'Eligibility rules',
    form: 'Form fields',
    fees: 'Fees',
    other: 'Other changes',
  },
  /** The kind of a change of the compare view. */
  change: { added: 'Added', removed: 'Removed', changed: 'Changed' },
  /** The result of a test candidate. */
  candidateResult: { eligible: 'Eligible', not_eligible: 'Not eligible', unknown: 'Unknown' },
  /** The status of an application. */
  applicationStatus: { draft: 'Draft', submitted: 'Submitted' },
  /** The channel of an application. */
  channel: { online: 'Online', esahaj: 'e-Sahaj' },
  /** The result of the age check of an application. */
  age: {
    meets: 'Meets the age limit',
    over_age: 'Over the age limit',
    under_age: 'Under the age limit',
    no_band: 'No age limit applies',
    unknown: 'Unknown',
  },
} as const satisfies Record<string, Readonly<Record<string, string>>>;

/** The word of the value in the list, or `other` when the value is not in the list. */
export function wordOf(
  words: Readonly<Record<string, string>>,
  value: unknown,
  other: string,
): string {
  return typeof value === 'string' && Object.hasOwn(words, value)
    ? (words[value] as string)
    : other;
}

// The other texts of the drive configuration pages (R1-29). The texts of the actions and the
// errors are in TEXT. A function gives a text with a value.
export const DRIVE_TEXT = {
  // The titles of the pages (the browser tab). A page with a form error adds errorPrefix.
  listTitle: 'Drive configuration – WBPRB Admin Console',
  versionsTitle: 'Drive versions – WBPRB Admin Console',
  compareTitle: 'Compare 2 versions – WBPRB Admin Console',
  versionTitle: 'Configuration version – WBPRB Admin Console',
  publishTitle: 'Publish a configuration version – WBPRB Admin Console',
  recheckTitle: 'Re-check of the applications – WBPRB Admin Console',
  // The titles of the not-found pages: the heading of the page with the console title.
  driveNotFoundTitle: 'Drive not found – WBPRB Admin Console',
  versionNotFoundTitle: 'Version not found – WBPRB Admin Console',
  recheckNotFoundTitle: 'Re-check not found – WBPRB Admin Console',
  errorPrefix: 'Error: ',
  // The drive list.
  listHeading: 'Drive configuration',
  noDriveInScope: 'No drive is in your scope.',
  drivesCaption: 'Drives',
  driveColumn: 'Drive',
  nameColumn: 'Name',
  publishedVersionColumn: 'Published version',
  inProgressColumn: 'Version in progress',
  noVersionRecorded: 'No version recorded',
  notPublished: 'Not published',
  none: 'None',
  inProgress: (version: number, state: string) => `Version ${String(version)}: ${state}`,
  // The versions of 1 drive.
  driveMeta: (code: string) => `Drive ${code}`,
  publishedVersion: (version: number | null) =>
    `Published version: ${version === null ? 'Not published' : String(version)}`,
  versionsCaption: 'Versions of the configuration',
  versionColumn: 'Version',
  stateColumn: 'State',
  preparedByColumn: 'Prepared by',
  decidedByColumn: 'Approved or refused by',
  publishRequestedColumn: 'Publish requested',
  wentLiveColumn: 'Went live',
  viewVersion: (version: number) => `View version ${String(version)}`,
  compareHeading: 'Compare 2 versions',
  fromVersion: 'From version',
  toVersion: 'To version',
  compareButton: 'Compare',
  version: (version: number) => `Version ${String(version)}`,
  sameVersion: 'Select 2 different versions',
  driveLink: 'Go to the drive configuration',
  // The compare view.
  changesHeading: (from: string, to: string) => `Changes from version ${from} to version ${to}`,
  allVersions: 'All versions of this drive',
  sameContent: 'The 2 versions have the same content.',
  changesCaption: (section: string, from: number, to: number) =>
    `${section}: the changes from version ${String(from)} to version ${String(to)}`,
  itemColumn: 'Item',
  changeColumn: 'Change',
  beforeColumn: 'Before',
  afterColumn: 'After',
  // 1 version.
  versionNotFound: 'Version not found',
  detailsTitle: 'Version details',
  partsLabel: 'Parts of this page',
  stateLabel: 'State',
  recordedLabel: 'Recorded',
  preparedByLabel: 'Prepared by',
  decidedByLabel: 'Approved or refused by',
  publishRequestedByLabel: 'Publish requested by',
  wentLiveLabel: 'Went live',
  contentHashLabel: 'Content hash',
  candidatesHeading: 'Test candidates',
  recheckHeading: 'Re-check of the applications',
  recheckSummary: (state: string, madeAt: string) => `State: ${state}. Checked at ${madeAt}.`,
  viewRecheck: 'View the re-check of the applications',
  // The test candidates of a version.
  candidatesCaption: 'Results of the test candidates',
  candidateColumn: 'Candidate',
  resultColumn: 'Result',
  feeColumn: 'Fee',
  fieldsColumn: 'Fields shown',
  documentsColumn: 'Documents required',
  candidate: (position: number) => `Candidate ${String(position)}`,
  // The fold of a long list of test candidates (a details element).
  otherCandidates: (count: number, text: string) =>
    count === 1 ? 'Show the other test candidate' : `Show the other ${text} test candidates`,
  otherCandidatesCaption: (from: string, to: string) =>
    from === to ? `Test candidate ${from}` : `Test candidates ${from} to ${to}`,
  onlineFee: (fee: string) => `${fee} online`,
  onlineAndEsahajFee: (online: string, esahaj: string) => `${online} online, ${esahaj} e-Sahaj`,
  noCandidates: 'This version has no test candidates.',
  oneCandidatePasses: 'The test candidate passes with this version.',
  candidatesPass: (total: string) => `The ${total} test candidates pass with this version.`,
  candidatesFail: (failed: string, total: string) =>
    `Test candidates that do not pass with this version: ${failed} of ${total}.`,
  // The seat matrix of a version (R1-11).
  seatMatrixHeading: 'Seat matrix',
  noSeatMatrix: 'This version has no seat matrix.',
  seatVerticalCaption: 'Vertical seats',
  seatHorizontalCaption: 'Horizontal seats',
  seatGenderCaption: 'Seats by gender',
  seatPostCaption: (name: string) => `Seats of ${name} by category`,
  seatPostColumn: 'Post',
  seatCategoryColumn: 'Category',
  seatSeatsColumn: 'Seats',
  seatTotal: 'Total',
  seatMale: 'Male',
  seatFemale: 'Female',
  seatThirdGender: 'Third gender',
  seatNotGiven: 'Not given',
  noGenderSplit: (names: string) => `No gender split: ${names}`,
  // The publish of 1 version.
  publishQuestion: (version: number, name: string) =>
    `Publish version ${String(version)} of ${name}?`,
  goBackToVersion: (version: number) => `Go back to version ${String(version)}`,
  // The re-check of the applications.
  recheckNotFound: 'Re-check not found',
  recheckPageHeading: (version: number) =>
    `Re-check of the applications for version ${String(version)}`,
  recheckMeta: (code: string, from: number, to: number) =>
    `Drive ${code}: from version ${String(from)} to version ${String(to)}`,
  checkedAt: (madeAt: string) => `Checked at ${madeAt}`,
  recheckState: (state: string) => `State: ${state}`,
  applicationsChecked: (count: string) => `Applications checked: ${count}`,
  // R1-92: the counts of a list and the run that makes it.
  applicationsTotal: (count: string) => `Submitted applications in the drive: ${count}`,
  totalUnknown:
    'Submitted applications in the drive: Unknown (this list is from before the portal counted them)',
  applicationsCancelled: (count: string) => `Cancelled by PRB (not checked): ${count}`,
  undecided: (count: string) =>
    `Applications with no clear result: ${count}. The new version asks for a value or a document that they do not have. The lists below do not show them.`,
  applicationsLate: (count: string) =>
    `Checked at the approval, because they changed after the list: ${count}`,
  changedSince: (count: string) =>
    `Changes under an older version after this list (submitted, edited or cancelled): ${count}`,
  changedSinceUnknown:
    'Changes under an older version after this list: Unknown now. Load the page again.',
  comparedWith:
    'Each application is compared with the version that it was submitted under, also when that version is older.',
  includeLateLegend: 'Applications that changed after this list',
  includeLate: 'Also check and approve the applications that changed after this list',
  includeLateHint:
    'They are checked when you approve. You see their results only after the approval, in the lists of this page.',
  runProgress: (checked: string, total: string, startedAt: string) =>
    `The check started at ${startedAt}. ${checked} of ${total} applications are checked.`,
  runReload: 'Load this page again',
  runFailed: (startedAt: string) => `The check that started at ${startedAt} did not end.`,
  runNoList: 'It made no list, and the published version did not change.',
  goToVersion: (version: number) => `Go to version ${String(version)}`,
  listHeadingCount: (title: string, count: string) => `${title} (${count})`,
  notEligibleHeading: 'Applications that are not eligible now',
  notEligibleCaption: 'Applications that are not eligible with the new version',
  feeDifferencesHeading: 'Fee differences',
  feeDifferencesCaption: 'Applications with another fee in the new version',
  applicationColumn: 'Application',
  statusColumn: 'Status',
  ageColumn: 'Age',
  rulesColumn: 'Rules not met',
  channelColumn: 'Channel',
  oldFeeColumn: 'Old fee',
  newFeeColumn: 'New fee',
  differenceColumn: 'Difference',
  otherVersionCount: (count: string) =>
    `Applications of another configuration version (not checked): ${count}`,
  // The texts of the formats of drive-view.ts.
  versionInProgress: (version: number) =>
    `Version ${String(version)} of this drive is in progress. Finish or refuse it first.`,
  feeDifference: (amount: string, higher: boolean) => `${amount} ${higher ? 'higher' : 'lower'}`,
  // The download of a full re-check list (R1-55).
  recheckDownloadNotEligible:
    'Download the full list of applications that are not eligible now (CSV)',
  recheckDownloadFeeChanges: 'Download the full list of fee differences (CSV)',
  recheckDownloadBadLink: 'The download link is not valid',
  // The withdraw of an approved version (R1-56). withdrawVersion: the heading and the button.
  withdrawVersion: 'Withdraw this version',
  withdrawalReason: 'Reason for the withdrawal',
  withdrawHint: 'The version will not be published. You can prepare it again later.',
  withdrawnDone: 'The version is withdrawn.',
  withdrawalReasonRequired: 'Enter the reason for the withdrawal',
  withdrawnBy: 'Withdrawn by',
  withdrawnAt: 'Withdrawn at',
  // The source of a version from a draft (R1-108).
  origin: (version: number, code: string) =>
    `This version comes from version ${String(version)} of ${code}.`,
  notContained: (from: number, to: number) =>
    `It does not contain the changes of ${
      from === to ? `version ${String(to)}` : `versions ${String(from)} to ${String(to)}`
    }.`,
  // The files of a version for git (R1-108, owner answer Q3). The page does not say that a file is
  // in git: the system does not know it.
  filesHeading: 'Files of this version',
  downloadFile: (name: string) => `Download ${name}`,
  filesGit:
    'The technical team adds these files to git after the publish. The publish does not wait for it.',
  filesOpenPoints:
    'open-points.json is for all drives. Do not replace newer points in git with it. A version with no open points does not have this file.',
  filesFormat: 'Before you add the files to git, format them with this command:',
  fileNotFoundTitle: 'File not found',
  fileNotFound: 'This version does not have this file.',
} as const;

/** The message of a 429: the wait in minutes, rounded up. It does not say what is locked. */
export function tooManyTriesMessage(retryAfterSeconds: number | undefined): string {
  if (retryAfterSeconds === undefined || !Number.isFinite(retryAfterSeconds)) {
    return TEXT.tooManyLater;
  }
  const minutes = Math.max(1, Math.ceil(retryAfterSeconds / 60));
  return `Too many tries. Try again after ${minutes === 1 ? '1 minute' : `${minutes} minutes`}.`;
}

/** The message of an answer of the sign-in, code and enrolment routes. */
export function signInMessage(
  status: number,
  code: string | undefined,
  retryAfterSeconds?: number,
): string {
  if (status === 401 && (code === undefined || code === 'unauthorized')) return TEXT.credentials;
  switch (code) {
    case 'second_factor_invalid':
      return TEXT.code;
    case 'enrolment_started':
      return TEXT.enrolmentStarted;
    case 'too_many_requests':
      return tooManyTriesMessage(retryAfterSeconds);
    case 'enrolment_required':
    case 'already_enrolled':
    case 'password_change_required':
      // The flow starts again.
      return TEXT.pendingEnded;
    default:
      return TEXT.unavailable;
  }
}

const PASSWORD_MESSAGES: Readonly<Record<string, string>> = {
  password_too_short: 'Enter a password of 12 characters or more.',
  password_too_long: 'Enter a password of 256 characters or fewer.',
  password_same: 'Enter a password that is not the same as the current password.',
  password_personal_data: 'Do not use your name or your e-mail address in the password.',
  current_password_wrong: 'The current password is not correct.',
};

/** The message of an error code of PUT /admin/v1/me/password. */
export function passwordMessage(code: string): string {
  return Object.hasOwn(PASSWORD_MESSAGES, code)
    ? (PASSWORD_MESSAGES[code] as string)
    : 'The password cannot be changed now. Try again.';
}

// The password codes of the reset complete (R1-45): the texts of the password change page.
const RESET_PASSWORD_CODES = new Set([
  'password_too_short',
  'password_too_long',
  'password_personal_data',
  'password_same',
]);

/** A failed call of lib/admin-api.client.ts (the failure of Call). */
export type CallFailure =
  | {
      status: 'error';
      http: number;
      code: string | undefined;
      retryAfterSeconds: number | undefined;
    }
  | { status: 'failed' };

/**
 * The message of a failed call of the reset pages (R1-45). No message says if an account or an
 * e-mail address exists; each other answer gives 1 general text.
 */
export function resetMessage(result: CallFailure): string {
  if (result.status === 'failed') return TEXT.resetUnavailable;
  if (result.http === 429) return tooManyTriesMessage(result.retryAfterSeconds);
  if (result.http === 422 && result.code !== undefined) {
    if (result.code === 'otp_invalid') return TEXT.resetCodeInvalid;
    if (result.code === 'verification_invalid') return TEXT.resetVerificationEnded;
    if (RESET_PASSWORD_CODES.has(result.code)) return passwordMessage(result.code);
  }
  return TEXT.resetUnavailable;
}

export type NoticeKey = 'session-ended' | 'signed-out' | 'pending-ended' | 'password-reset';

const NOTICES: Readonly<Record<NoticeKey, string>> = {
  'session-ended': TEXT.sessionEnded,
  'signed-out': TEXT.signedOut,
  'pending-ended': TEXT.pendingEnded,
  'password-reset': TEXT.noticePasswordReset,
};

/** The text of the query `notice` of /sign-in (planner decision D3). Another value: no notice. */
export function noticeText(value: string | undefined): string | undefined {
  return value !== undefined && Object.hasOwn(NOTICES, value)
    ? NOTICES[value as NoticeKey]
    : undefined;
}

/** The texts of the audit log pages (R1-28, the "Screen texts" of the test-case file). */
export const AUDIT_TEXT = {
  listTitle: 'Audit log – WBPRB Admin Console',
  errorPrefix: 'Error: ',
  heading: 'Audit log',
  filtersHeading: 'Filters',
  resultsHeading: 'Results',
  database: 'Database',
  central: 'Central',
  fromIst: 'From (IST)',
  toIst: 'To (IST)',
  actorId: 'Actor ID',
  actorRole: 'Actor role',
  anyRole: 'Any role',
  action: 'Action',
  objectType: 'Object type',
  objectId: 'Object ID',
  source: 'Source',
  events: 'Events',
  changes: 'Database changes',
  sourceHint:
    'For database changes: Action is the operation (INSERT, UPDATE, DELETE or TRUNCATE), Object type is the table name and Object ID is the value of the row key.',
  apply: 'Apply filters',
  clear: 'Clear filters',
  exportCsv: 'Export CSV',
  chainStatus: 'Chain status',
  nextPage: 'Next page',
  firstPage: 'First page',
  paging: 'Pages',
  eventsCaption: 'Audit events',
  changesCaption: 'Database changes',
  time: 'Time',
  actor: 'Actor',
  role: 'Role',
  object: 'Object',
  ip: 'IP address',
  reason: 'Reason',
  details: 'Details',
  dbUser: 'Database user',
  table: 'Table',
  operation: 'Operation',
  rowKey: 'Row key',
  view: 'View',
  viewEvent: (id: string) => `View event ${id}`,
  viewChange: (id: string) => `View change ${id}`,
  shown: (count: number, source: 'event' | 'change') => {
    const [one, many] =
      source === 'change' ? ['database change', 'database changes'] : ['event', 'events'];
    return `${String(count)} ${count === 1 ? one : many} shown.`;
  },
  emptyTitle: 'No audit events',
  emptyBody: 'No audit events match these filters.',
  cannotShow: 'The audit log cannot be shown now. Try again later.',
  cannotExport: 'The audit log cannot be exported now. Try again later.',
  driveUnavailable: (code: string) =>
    `The database of drive ${code} is not reachable now. Try again later.`,
  badFilter: 'The filter is not valid. Check the values and try again.',
  startBeforeEnd: 'The start time must be before the end time.',
  rangeTooLong: 'The time range can be 31 days or less.',
  bothTimes: 'Enter both a start time and an end time, or neither.',
  objectTypeFirst: 'Enter an object type with the object ID.',
  tooLong: (label: string, max: number) => `Enter ${label} of ${String(max)} characters or fewer.`,
  exportTooLarge:
    'The export has more than 1,00,000 rows. Make the time range shorter or add a filter.',
  redacted: 'Redacted',
  redactedChanged: 'Redacted (changed)',
  none: 'None',
  value: 'Value',
  noData: 'No data',
  notRecorded: 'Not recorded',
  driveNotFound: 'Drive not found',
  driveNotFoundTitle: 'Drive not found – WBPRB Admin Console',
  eventNotFound: 'Audit event not found',
  requestId: (id: string) => `Request ID: ${id}`,
  // The detail of 1 event (Task 11).
  eventTitle: (id: string) => `Audit event ${id} – WBPRB Admin Console`,
  eventHeading: (id: string) => `Audit event ${id}`,
  eventNotFoundTitle: 'Audit event not found – WBPRB Admin Console',
  recordHeading: 'Record',
  device: 'Device',
  orderNo: 'Order number',
  requestIdLabel: 'Request ID',
  seq: 'Sequence',
  hash: 'Hash',
  prevHash: 'Hash of the record before',
  linkedAt: 'Linked at',
  txid: 'Transaction',
  valuesHeading: 'Old and new values',
  // The caption of the value table (visually hidden): the heading of the page names the table.
  valuesCaption: 'Each field with its old value, its new value and whether it changed',
  field: 'Field',
  oldValue: 'Old value',
  newValue: 'New value',
  changed: 'Changed',
  yes: 'Yes',
  no: 'No',
  backToList: 'Back to the list',
  // The chain status (Task 11, lead decision Q2).
  chainsTitle: 'Audit chain status – WBPRB Admin Console',
  chainsHeading: 'Audit chain status',
  chainsCaption: 'Audit chains',
  lastAnchor: 'Last anchor',
  lastCheck: 'Last check',
  result: 'Result',
  firstBroken: (seq: string) => ` (first broken sequence ${seq})`,
  backToLog: 'Back to the audit log',
} as const;

/** The texts of the duplicate-check pages (R1-26, the "Screen texts" of the test-case file). */
export const DUPLICATE_TEXT = {
  listTitle: 'Duplicate check – WBPRB Admin Console',
  pairTitle: 'Duplicate pair – WBPRB Admin Console',
  notFoundTitle: 'Duplicate pair not found – WBPRB Admin Console',
  errorPrefix: 'Error: ',
  heading: 'Duplicate check',
  pairHeading: 'Duplicate pair',
  filtersHeading: 'Filters',
  resultsHeading: 'Results',
  accountsHeading: 'The 2 candidate accounts',
  decisionHeading: 'Decision',
  unlinkHeading: 'Unlink',
  decideHeading: 'Decide this pair',
  unlinkFormHeading: 'Unlink the 2 accounts',
  // The filter form.
  state: 'State',
  drive: 'Drive',
  allDrives: 'All drives',
  age: 'Age of the pair',
  anyAge: 'Any age',
  olderThan7: 'Older than 7 days',
  olderThan30: 'Older than 30 days',
  apply: 'Apply filters',
  clear: 'Clear filters',
  nextPage: 'Next page',
  firstPage: 'First page',
  paging: 'Pages',
  view: 'View',
  viewPair: (reg1: string, reg2: string) => `View the pair of ${reg1} and ${reg2}`,
  backToQueue: 'Back to the queue',
  confirm: 'Confirm: same person',
  refuse: 'Refuse: not the same person',
  unlink: 'Unlink the 2 accounts',
  // The count, with the number in the Indian digit groups.
  count: (number: string, one: boolean) =>
    one ? `${number} pair matches these filters.` : `${number} pairs match these filters.`,
  emptyTitle: 'No duplicate pairs',
  emptyBody: 'No duplicate pairs match these filters.',
  // The list table.
  listCaption: 'Duplicate pairs',
  detected: 'Detected',
  candidate1: 'Candidate 1',
  candidate2: 'Candidate 2',
  score: 'Score',
  pair: 'Pair',
  // The pair table.
  pairCaption: 'The 2 candidate accounts',
  field: 'Field',
  match: 'Match',
  registrationNo: 'Registration number',
  name: 'Name',
  dateOfBirth: 'Date of birth',
  fatherName: "Father's name",
  motherName: "Mother's name",
  yes: 'Yes',
  no: 'No',
  notCompared: 'Not compared',
  notGiven: 'Not given',
  scoreOf: (score: string) => `${score} of 100`,
  // The decision and the unlink.
  decision: 'Decision',
  decidedBy: 'Decided by',
  decidedAt: 'Decided at',
  reason: 'Reason',
  unlinkedBy: 'Unlinked by',
  unlinkedAt: 'Unlinked at',
  reasonCode: 'Reason code',
  noDecision: 'No decision yet.',
  reopened:
    'Staff decided before that these are 2 different persons. The pair is open again because a candidate changed the name or the date of birth. The audit log has the earlier decision.',
  // The form fields.
  reasonConfirm: 'Reason for the confirm',
  reasonRefuse: 'Reason for the refusal',
  selectReasonCode: 'Select a reason code',
  reasonUnlink: 'Reason for the unlink',
  // The errors.
  problem: 'There is a problem',
  enterReason: 'Enter the reason',
  reasonTooLong: 'The reason must be 1000 characters or fewer',
  badFilter: 'The filter is not valid. Check the values and try again.',
  listError: 'The duplicate queue cannot be shown now. Try again later.',
  actionFailedTitle: 'The action cannot be done now',
  actionFailed: 'The action cannot be done now. Try again later.',
  noAccess: 'You do not have access to this page',
  notFound: 'Duplicate pair not found',
  unknown: 'Unknown',
  requestId: (id: string) => `Request ID: ${id}`,
  // The words of the values. A value that is not in a list shows "Unknown".
  /** The state of a pair. */
  stateWords: {
    open: 'Open',
    duplicate: 'Same person (linked)',
    not_duplicate: 'Not the same person',
  },
  /** The state of a pair with the status not_duplicate after an unlink. */
  unlinkedWord: 'Not the same person (unlinked)',
  /** The decision of a pair. */
  decisionWords: { duplicate: 'Same person', not_duplicate: 'Not the same person' },
  /** The reason code of an unlink. */
  reasonCodeWords: {
    different_person: 'Different persons',
    wrong_decision: 'Wrong decision',
    data_entry_error: 'Data entry error',
    other: 'Other',
  },
  /** The notices of the pair page after an action. */
  notices: {
    confirmed: 'The 2 accounts are linked.',
    refused: 'The pair is saved as not the same person.',
    unlinked: 'The 2 accounts are unlinked.',
    'unlinked-still-linked':
      'The 2 accounts are unlinked. They are still linked through other confirmed pairs.',
    'already-decided': 'This pair was already decided. The page shows the current decision.',
    'not-linked': 'This pair is not linked now. The page shows the current state.',
  },
} as const;

/** The texts of the helpdesk search pages (R1-25, the "Screen texts" of the test-case file). */
export const HELPDESK_TEXT = {
  title: 'Helpdesk search – WBPRB Admin Console',
  candidateTitle: (registrationNo: string) => `Candidate ${registrationNo} – WBPRB Admin Console`,
  notFoundTitle: 'Candidate not found – WBPRB Admin Console',
  errorPrefix: 'Error: ',
  heading: 'Helpdesk search',
  searchHeading: 'Search',
  resultsHeading: 'Results',
  profileHeading: 'Profile',
  applicationsHeading: 'Applications',
  filesHeading: (driveCode: string) => `Files of ${driveCode}`,
  lead: 'Find a candidate and see the state of each application. You cannot change data here. We write each search to the audit log.',
  readOnly: 'Read only',
  newSearch: 'New search',
  // The search form.
  kindLabel: 'Search by',
  kindOptions: {
    application_no: 'Application number',
    registration_no: 'Registration number',
    mobile: 'Mobile number',
    email: 'E-mail address',
    name_dob: 'Name and date of birth',
  },
  valueLabel: 'Search text',
  dobLabel: 'Date of birth (only for a name search)',
  searchButton: 'Search',
  errorSummaryTitle: 'There is a problem',
  // The result.
  count: (n: string, one: boolean) => (one ? `${n} candidate found` : `${n} candidates found`),
  columns: {
    registrationNo: 'Registration number',
    name: 'Name',
    dateOfBirth: 'Date of birth',
    mobile: 'Mobile',
    email: 'E-mail',
    applications: 'Applications',
    lastActivity: 'Last activity',
  },
  viewLink: (registrationNo: string) => `View ${registrationNo}`,
  emptyTitle: 'No candidate found',
  emptyBody: 'No candidate matches this search. Check the value and try again.',
  more: 'More than 20 candidates match. Only the first 20 show. Add more details to the search.',
  // The input errors.
  enterText: 'Enter a search text.',
  chooseKind: 'Choose what to search by.',
  applicationNo: 'Enter the full application number, for example KS260000001.',
  registrationNo: 'Enter the full registration number, for example WBPRB26R0000001.',
  mobile: 'Enter the full mobile number of 10 digits.',
  email: 'Enter a full e-mail address.',
  nameShort: 'Enter the name of the candidate, at least 2 letters.',
  nameLong: 'Enter the name with 100 characters or fewer.',
  nameInvalid: 'Enter the name with letters only. Do not use control characters.',
  dobRequired: 'Enter the date of birth for a name search.',
  dobInvalid: 'Enter a real date of birth.',
  searchFailed: 'The search cannot be done now. Try again later.',
  requestId: (id: string) => `Request ID: ${id}`,
  // The detail.
  applicationColumns: {
    drive: 'Drive',
    applicationNo: 'Application number',
    applicationState: 'Application state',
    paymentState: 'Payment state',
    changedAt: 'Last change',
  },
  applicationNoNone: 'Not given yet',
  notGiven: 'Not given',
  overview: 'Overview',
  yes: 'Yes',
  no: 'No',
  noFiles: 'No files',
  noApplications: 'No applications',
  filesUnavailable: (driveCode: string) =>
    `The files of drive ${driveCode} cannot be shown now. Try again later.`,
  openPhoto: 'Open the photo',
  openSignature: 'Open the signature',
  download: (name: string) => `Download ${name}`,
  fileUnavailable: 'The file cannot be opened now. Try again later.',
  // The pages of the file route (Task 12): a path part of a bad form (400), 404.
  fileAddressInvalid: 'The file address is not valid',
  fileNotFound: 'File not found',
  fileDriveNotFound: 'Drive not found',
  forbidden: 'You do not have access to this page',
  notFound: 'Candidate not found',
  // The words of the values. A value that is not in a list shows as it is.
  applicationStates: { draft: 'Draft', submitted: 'Submitted' },
  paymentStates: { not_required: 'Not required', pending: 'Pending', paid: 'Paid' },
  aadhaarUnreadable: 'Cannot be read',
  /** The labels of the keys of the profile view. A key that is not here shows its own text. */
  profileLabels: {
    version: 'Profile version',
    personal: 'Personal details',
    name: 'Name',
    dateOfBirth: 'Date of birth',
    fatherName: "Father's name",
    motherName: "Mother's name",
    gender: 'Gender',
    category: 'Category',
    contact: 'Contact',
    mobile: 'Mobile',
    email: 'E-mail',
    aadhaar: 'Aadhaar number',
    address: 'Address',
    permanent: 'Permanent address',
    communication: 'Communication address',
    communicationSameAsPermanent: 'Communication address is the permanent address',
    state: 'State',
    line: 'Address line',
    district: 'District',
    districtName: 'District name',
    subdivision: 'Subdivision',
    policeStation: 'Police station',
    policeStationName: 'Police station name',
    postOffice: 'Post office',
    pinCode: 'PIN code',
    railwayStation: 'Railway station',
    code: 'Code',
    nameEn: 'Name in English',
    nameBn: 'Name in Bengali',
    active: 'Active',
    education: 'Education',
    level: 'Level',
    board: 'Board',
    year: 'Year',
    rollNumber: 'Roll number',
    languages: 'Languages',
    language: 'Language',
    ability: 'Ability',
    completeSections: 'Complete sections',
  },
  // The pages of a file that has no clean virus scan (R1-173), by the code of the admin group.
  fileScan: {
    file_scan_pending: {
      title: 'The virus scan is not finished',
      text: 'Wait some minutes, then open the file again. If you still see this page after 1 hour, tell the technical team.',
    },
    file_scan_threat: {
      title: 'This file is dangerous and is blocked',
      text: 'The virus scan found a threat in this file. You cannot open it. Tell the technical team.',
    },
    file_not_scanned: {
      title: 'The virus scan could not check this file',
      text: 'You cannot open it. The file can have a password, or the scan did not work. Tell the technical team.',
    },
  },
} as const;

/**
 * The texts of the held-application pages (R1-68, the part "Console (proposed value)" of the
 * test-case file). The texts of a failed load and a failed action have the words of the same keys
 * of DUPLICATE_TEXT.
 */
export const HOLD_TEXT = {
  listTitle: 'Held applications – WBPRB Admin Console',
  holdTitle: 'Held application – WBPRB Admin Console',
  notFoundTitle: 'Held application not found – WBPRB Admin Console',
  errorPrefix: 'Error: ',
  heading: 'Held applications',
  holdHeading: 'Held application',
  // The drive form.
  driveHeading: 'Drive',
  drive: 'Drive',
  selectDrive: 'Select a drive',
  show: 'Show',
  badQuery: 'The drive is not valid. Select a drive and try again.',
  noDrive: 'This drive is not ready or does not exist. Select another drive.',
  // The list.
  resultsHeading: 'Results',
  listCaption: 'Held applications',
  heldAt: 'Held at',
  heldApplication: 'Held application',
  validApplication: 'Valid application',
  hold: 'Hold',
  view: 'View',
  viewLink: (applicationNo: string) => `View the hold of ${applicationNo}`,
  emptyTitle: 'No held applications',
  empty: 'No held applications in this drive.',
  count: (number: string, one: boolean) =>
    one
      ? `${number} held application in this drive.`
      : `${number} held applications in this drive.`,
  nextPage: 'Next page',
  firstPage: 'First page',
  paging: 'Pages',
  backToList: 'Back to the list',
  // The hold page.
  holdDetails: 'The hold',
  trigger: 'Reason of the hold',
  triggerWords: {
    submit: 'Submitted after a linked account',
    link: 'Linked after the submit',
  },
  applicationNo: 'Application number',
  name: 'Name',
  registrationNo: 'Registration number',
  submittedAt: 'Submitted at',
  decisionHeading: 'Decision',
  decision: 'Decision',
  decidedBy: 'Decided by',
  decidedAt: 'Decided at',
  reason: 'Reason',
  notGiven: 'Not given',
  // The words of a decision.
  decisionWords: {
    release: 'Released',
    cancel: 'Cancelled',
    lifted: 'Lifted after an unlink',
  },
  // The decision form.
  formHeading: 'Decide this hold',
  legend: 'Decision',
  release: 'Release: the application becomes valid',
  cancel: 'Cancel the application',
  reasonField: 'Reason for the decision',
  save: 'Save the decision',
  // The notices after a decision.
  notices: {
    released: 'The application is released. It is valid now.',
    cancelled: 'The application is cancelled.',
    'already-decided': 'This hold was already decided. The page shows the current decision.',
  },
  // The errors.
  problem: 'There is a problem',
  selectDecision: 'Select a decision',
  enterReason: 'Enter the reason',
  reasonTooLong: 'The reason must be 1000 characters or fewer',
  listError: 'The held applications cannot be shown now. Try again later.',
  actionFailedTitle: 'The action cannot be done now',
  actionFailed: 'The action cannot be done now. Try again later.',
  noAccess: 'You do not have access to this page',
  notFound: 'Held application not found',
  unknown: 'Unknown',
  requestId: (id: string) => `Request ID: ${id}`,
} as const;

/** The texts of the contact change pages (R1-105 Task 15, planner decision P8: English only). */
export const CONTACT_TEXT = {
  findTitle: 'Contact changes – WBPRB Admin Console',
  candidateTitle: 'Change contact details – WBPRB Admin Console',
  listTitle: 'Contact change requests – WBPRB Admin Console',
  requestTitle: 'Contact change request – WBPRB Admin Console',
  candidateNotFoundTitle: 'Candidate not found – WBPRB Admin Console',
  requestNotFoundTitle: 'Contact change request not found – WBPRB Admin Console',
  // The finder.
  findHeading: 'Contact changes',
  findLead:
    'Find a candidate who lost the mobile number or the e-mail address of the account. We write each search to the audit log.',
  searchHeading: 'Search',
  resultsHeading: 'Results',
  chooseKind: 'Choose what to search by.',
  action: 'Action',
  change: 'Change',
  changeLink: (registrationNo: string) => `Change contact details of ${registrationNo}`,
  noEmail: 'No e-mail address',
  // The candidate page.
  candidateHeading: 'Change contact details',
  candidateSection: 'Candidate',
  name: 'Name',
  dateOfBirth: 'Date of birth',
  registrationNo: 'Registration number',
  presentMobile: 'Present mobile number',
  presentEmail: 'Present e-mail address',
  backToFind: 'Back to the search',
  // The form.
  formHeading: 'New contact details',
  noCode:
    'Do not ask the candidate for a code. The candidate enters the codes only in the candidate portal.',
  kindLegend: 'What did the candidate lose?',
  kinds: { mobile: 'Mobile number', email: 'E-mail address', both: 'Both' },
  noEmailHint:
    'This account has no e-mail address. For a lost mobile number, select Both and enter an e-mail address.',
  newMobile: 'New mobile number',
  newMobileHint: '10 digits',
  newEmail: 'New e-mail address',
  proofKind: 'Proof that you checked',
  proofPlaceholder: 'Select the proof',
  proofReference: 'Reference of the proof',
  proofReferenceHint:
    'For the Madhyamik admit card, the number on the card. For each other document, only the last 4 characters of its number. Do not enter a full ID number. Do not add a file.',
  reason: 'Reason',
  reasonHint:
    'Why the change is necessary, for example the ticket number. Do not write the number of a document.',
  send: 'Open the request',
  bothTitle: 'Both values: a wait of 24 hours',
  bothBody:
    'The candidate must wait 24 hours after the warning. Before that time the candidate cannot confirm the change.',
  drivesLead: 'These drives of the candidate close in the next 24 hours:',
  driveLine: (name: string, time: string) => `${name}: closes ${time}`,
  noException:
    'The candidate cannot use the new contact details before these drives close. There is no exception.',
  // The errors of the form.
  selectKind: 'Select what the candidate lost',
  badMobile: 'Enter a mobile number of 10 digits',
  badEmail: 'Enter a full e-mail address',
  selectProof: 'Select the proof that you checked',
  enterReference: 'Enter the reference of the proof',
  referenceTooLong: 'The reference must be 100 characters or fewer',
  lastFourOnly: 'Enter only the last 4 characters of the document number',
  enterReason: 'Enter the reason',
  reasonTooLong: 'The reason must be 1000 characters or fewer',
  mobileTaken: 'Another account has this mobile number. Enter a different number.',
  emailTaken: 'Another account has this e-mail address. Enter a different address.',
  valueTaken: 'Another account has one of the new values. Enter a different value.',
  // The refusals of the admin group.
  badRequest:
    'The request cannot be opened. Check each value. A new value must not be the same as the present value.',
  onHold:
    'This candidate has a held application. A PRB admin must decide the hold before you can change the contact details.',
  linked: 'This account is linked to another account. You cannot change its contact details here.',
  emailRequired: 'This account has no e-mail address. Select Both and enter an e-mail address.',
  notOpen: 'The request is not open now. Load the page again to see its state.',
  replaceEnded: 'The earlier request is not open now. Open the request again.',
  dailyLimit: 'You opened the maximum number of requests for today. Try again tomorrow.',
  noticeFailed:
    'The warning to the present contact details could not be sent. The request is ended and nothing changed. Try again later.',
  noticeFailedReplace:
    'The warning to the present contact details could not be sent. The new request is ended and the contact details did not change. The earlier request is also ended. Try again later.',
  unavailable: 'The action cannot be done now. Try again later.',
  forbidden: 'You do not have access to this action. Load the page again.',
  candidateGone: 'This candidate is not found.',
  requestGone: 'This request is not found.',
  requestId: (id: string) => `Request ID: ${id}`,
  // The code step.
  renewHeading: 'Enter the code of your authenticator app',
  renewLead:
    'For this action the last code must not be older than 5 minutes. Your entries stay on this page.',
  code: 'Code',
  codeHint: 'The 6-digit code from your own authenticator app, not a code of the candidate.',
  checkCode: 'Check the code',
  enrolment: 'Your account has no authenticator app. Sign in again to set it up.',
  renewedCreate: 'The code is correct. Open the request again.',
  renewedCancel: 'The code is correct. Cancel the request again.',
  // An open request.
  openAtLoad: 'This candidate has an open request.',
  openAtLoadBody: 'A new request replaces it. You must confirm that before the new request opens.',
  openUnknown:
    'This candidate has an open request, but it cannot be shown now. Open the request again.',
  replaceHeading: 'Replace the open request?',
  replaceBody:
    'The open request ends when you continue. The candidate then gets a new warning and a new e-mail.',
  replace: 'Replace the open request',
  keep: 'Keep the open request',
  // The result.
  resultHeading: 'The request is open',
  resultBody:
    'The present contact details got a warning. The candidate gets an e-mail that tells how to confirm the change. It goes to the new e-mail address, or to the present one when only the mobile number is lost.',
  showRequests: 'Show the requests of this candidate',
  // The history and the list.
  historyHeading: 'Contact change requests of this candidate',
  historyCaption: 'The newest request first',
  noHistory: 'This candidate has no contact change requests.',
  listHeading: 'Contact change requests',
  openCaption: 'Open requests',
  allCaption: 'All requests',
  showAll: 'Show all requests',
  showOpen: 'Show only the open requests',
  noOpen: 'There are no open requests.',
  noRequests: 'There are no requests.',
  emptyTitle: 'No requests',
  badQuery: 'The address of this list is not valid. Use the links of the page.',
  listError: 'The requests cannot be shown now. Try again later.',
  viewLink: (registrationNo: string) => `View the request of ${registrationNo}`,
  paging: 'Pages',
  firstPage: 'First page',
  nextPage: 'Next page',
  backToList: 'Back to the list',
  request: 'Request',
  lost: 'Lost',
  lostWords: { mobile: 'Mobile number', email: 'E-mail address', both: 'Both lost' },
  state: 'State',
  stateWords: {
    waiting: 'Waiting',
    completed: 'Completed',
    cancelled: 'Cancelled',
    refused: 'Refused by the candidate',
    expired: 'Expired',
    invalid: 'Not valid',
  },
  endReasonWords: {
    replaced: 'Replaced by a new request',
    value_changed: 'The contact details changed',
    value_taken: 'Another account has the new value',
    on_hold: 'The candidate has a held application',
    linked: 'The account is linked to another account',
    notice_failed: 'The warning could not be sent',
    staff_disabled: 'The staff account was disabled',
  },
  requestedBy: 'Requested by',
  requestedAt: 'Requested at',
  completableFrom: 'Can be confirmed from',
  expiresAt: 'The request ends at',
  endedAt: 'Ended at',
  notEnded: 'Not ended',
  endedBy: 'Ended by',
  notSet: 'Not set',
  unknown: 'Unknown',
  // 1 request.
  requestHeading: 'Contact change request',
  requestSection: 'The request',
  valuesSection: 'Contact details',
  proofSection: 'Proof and reason',
  oldMobile: 'Mobile number before the change',
  oldEmail: 'E-mail address before the change',
  noChange: 'No change',
  requestReason: 'Reason of the request',
  candidateNotFound: 'Candidate not found',
  requestNotFound: 'Contact change request not found',
  // The cancel.
  cancelHeading: 'Cancel this request',
  cancelLead: 'After the cancel the candidate cannot confirm the change. The contact details stay.',
  cancelReason: 'Reason of the cancel',
  enterCancelReason: 'Enter the reason of the cancel',
  confirmLegend: 'Confirm the cancel',
  confirmLabel: 'I want to cancel this request',
  confirmCancel: 'Confirm that you want to cancel this request',
  cancel: 'Cancel this request',
  notices: {
    cancelled: 'The request is cancelled.',
    'not-open': 'The request was not open any more. The page shows its current state.',
  },
} as const;

// The staff lock of a candidate account (R1-116). It is not the sign-in delay of R1-46.
export const LOCK_TEXT = {
  title: 'Account lock – WBPRB Admin Console',
  heading: 'Account lock',
  backToCandidate: 'Back to the candidate',
  state: 'Lock state',
  locked: 'Locked',
  notLocked: 'Not locked',
  lockedAt: 'Locked since',
  lockedBy: 'Locked by',
  lockReason: 'Reason of the lock',
  unreadable: 'The lock state cannot be shown now. Load the page again.',
  drivesTitle: 'A drive closes soon',
  drivesLead:
    'A candidate with a locked account cannot submit an application. These drives close in the next 72 hours:',
  reason: 'Reason',
  reasonHint:
    'For example the ticket number. Do not write a contact value or the number of a document.',
  confirmLegend: 'Confirm',
  lock: {
    heading: 'Lock this account',
    lead: [
      'The candidate is logged out on each device. The candidate cannot log in, reset the password, change a contact value, save, submit or edit until a super admin unlocks the account.',
      'Submitted applications do not change, and staff can continue to work on them. A contact change request stays possible. The candidate gets no message.',
    ],
    enterReason: 'Enter the reason of the lock',
    confirmLabel: 'I want to lock this account',
    confirmError: 'Confirm that you want to lock this account',
    submit: 'Lock this account',
    renewed: 'The code is correct. Lock the account again.',
  },
  unlock: {
    heading: 'Unlock this account',
    lead: [
      'Unlock the account only when the contact values are the values of the candidate: the password reset sends its codes to them.',
      'The old password does not work after the unlock. The candidate must set a new password with the password reset. The candidate gets no message.',
    ],
    enterReason: 'Enter the reason of the unlock',
    confirmLabel: 'I want to unlock this account',
    confirmError: 'Confirm that you want to unlock this account',
    submit: 'Unlock this account',
    renewed: 'The code is correct. Unlock the account again.',
  },
  notices: {
    locked: 'The account is locked. The candidate gets no message.',
    unlocked:
      'The account is not locked now. The old password does not work. The candidate must set a new password with the password reset. The candidate gets no message.',
    'already-locked': 'The account was locked before. The page shows its current state.',
    'not-locked': 'The account was not locked any more. The page shows its current state.',
  },
} as const;

// The texts of the master data pages (R1-107).
export const MASTER_TEXT = {
  title: 'Master data – WBPRB Admin Console',
  heading: 'Master data',
  lead: 'The states and the areas that the candidates and the drives use.',
  errorPrefix: 'Error: ',
  pageTitle: (name: string) => `${name} – WBPRB Admin Console`,
  listsHeading: 'Lists',
  exportHeading: 'Masters file',
  exportRule: 'Export first, then change the file, then load.',
  exportLink: 'Download the file of the loader (JSON)',
  loadError: 'The master data cannot be shown now. Try again later.',
  requestId: (id: string) => `Request ID: ${id}`,
  lists: {
    states: 'States',
    commissionerates: 'Commissionerates',
    districts: 'Districts',
    subdivisions: 'Subdivisions',
    'police-stations': 'Police stations',
  },
  rows: {
    states: 'state',
    commissionerates: 'commissionerate',
    districts: 'district',
    subdivisions: 'subdivision',
    'police-stations': 'police station',
  },
  // A list.
  filtersHeading: 'Filters',
  search: 'Search text',
  searchHint: 'A part of the code, the English name or the Bengali name',
  status: 'Status',
  all: 'All',
  active: 'Active',
  inactive: 'Inactive',
  apply: 'Apply filters',
  clear: 'Clear filters',
  badFilter: 'The filters are not valid. Correct them and apply them again.',
  resultsHeading: 'Results',
  code: 'Code',
  nameEn: 'English name',
  nameBn: 'Bengali name',
  commissionerate: 'Commissionerate',
  row: 'Row',
  openWord: 'Open',
  open: (code: string) => `Open ${code}`,
  none: 'None',
  emptyTitle: 'No rows',
  emptyBody: 'No row matches the filters.',
  paging: 'Pages',
  firstPage: 'First page',
  nextPage: 'Next page',
  addLink: (row: string) => `Add a ${row}`,
  // The links back.
  backToMasters: 'Back to the master data',
  backToList: (list: string) => `Back to the ${list}`,
  backToRow: 'Back to the row',
  // The forms.
  codeOf: (label: string) => `${label} code`,
  codeHint: '1 to 16 capital letters and digits. The code never changes.',
  stateCodeHint: 'IN- and 2 capital letters or digits. The code never changes.',
  parentHint: 'The parent never changes after you add the row.',
  selectParent: (row: string) => `Select a ${row}`,
  reason: 'Reason for the change',
  addButton: (row: string) => `Add ${row}`,
  namesHeading: 'Correct the names',
  namesButton: 'Save the names',
  unitHeading: 'Change the commissionerate',
  unitButton: 'Save the commissionerate',
  confirmHeading: 'Confirm the change',
  makeInactive: 'Make inactive',
  makeActive: 'Make active again',
  statusTitle: (action: string, row: string) => `${action}: ${row}`,
  inactiveLead:
    'Candidates cannot select an inactive row in an address. The rows below it do not change. You can make the row active again.',
  activeLead: 'Candidates can select the row in an address again.',
  // No candidate selects a commissionerate: only a police station names it.
  inactiveCommissionerateLead:
    'A police station cannot name an inactive commissionerate. You can make the row active again.',
  activeCommissionerateLead: 'A police station can name the commissionerate again.',
  activeParentLead:
    'A parent of this row is inactive. Candidates cannot select this row in an address until the parent is active too.',
  notPossibleTitle: 'This row must stay active',
  // A row and its use.
  parentInactive:
    'A parent of this row is inactive. Candidates cannot select this row in an address.',
  useHeading: 'Where the row is in use',
  profiles: (count: string) => `Profiles that name this row: ${count}`,
  doesNotApply: 'Does not apply',
  childCount: (rows: string, active: string) => `${rows}, ${active} active`,
  residents: (count: string) => `Candidates whose state of residence is this state: ${count}`,
  residentsRule:
    'A candidate whose state of residence is this state cannot save an address while the state is inactive.',
  versionsHeading: 'Drive versions that name this row',
  version: (drive: string, version: number, state: string) =>
    `${drive} version ${String(version)}, ${state}`,
  noVersions: 'No drive version names this row.',
  newCodeRule:
    'A new row with a new code is not in these versions. Record a new version of the drive.',
  notFoundTitle: 'Row not found – WBPRB Admin Console',
  // The notices after an action or an export.
  notices: {
    added: 'The row is added.',
    renamed: 'The names are changed.',
    inactive: 'The row is inactive now.',
    active: 'The row is active now.',
    unit: 'The commissionerate is changed.',
    changed: 'This row changed after you opened the page. The page shows the new values.',
    'no-change': 'The row already has these values. Nothing changed.',
    'load-first': 'Load the masters file first.',
    'export-failed': 'The file cannot be made now. Try again later.',
  },
  // The errors of the forms.
  formErrors: {
    master_code_invalid: 'Enter a code in the form of this list',
    master_duplicate: 'A row with this code already exists. Enter another code',
    master_name_invalid: 'Enter the 2 names, each with 1 to 100 characters',
    name_en_invalid: 'Enter the English name, with 1 to 100 characters',
    name_bn_invalid: 'Enter the Bengali name, with 1 to 100 characters',
    master_parent_unknown: 'Give the parent of the row: a row that is in the list',
    master_commissionerate_unknown: 'Give a commissionerate that is in the list',
    master_commissionerate_inactive: 'This commissionerate is inactive. Give an active one',
    reason_required: 'Enter the reason',
    reason_too_long: 'The reason must be 1000 characters or fewer',
    master_in_use: 'A police station names this commissionerate, so it must stay active',
    master_wb_required: 'West Bengal must stay active',
  },
  badRequest: 'The form is not valid. Open the page again.',
  badExport: 'The address of the file is not valid.',
  noAccess: 'You do not have access to this page',
  notFound: 'Row not found',
  actionFailedTitle: 'The action cannot be done now',
  actionFailed: 'The action cannot be done now. Try again later.',
} as const;
