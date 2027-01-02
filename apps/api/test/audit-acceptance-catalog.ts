// The catalog of the audit acceptance test (R1-36): 1 entry for each function of the portal, that
// is each route of the 2 API groups and of the OTP service (CATALOG), and each job and command
// (PROCESSES). An entry says what the audit log shows for a successful call, or why it shows
// nothing. A new route, job or command fails TC-R1-36-01 or -02 until it has an entry here.
// This file is test support (no test).

/** The test file that runs the function. */
export type Area =
  | 'account'
  | 'contact'
  | 'profile'
  | 'application'
  | 'staff'
  | 'drives'
  | 'official-pdf'
  | 'console'
  | 'duplicates'
  | 'helpdesk'
  | 'dashboard'
  | 'view'
  | 'jobs'
  | 'recorder'
  | 'commands';

/** The user of the event. `staff`: a PRB user, a PRB admin or a super admin. */
export type Actor = 'candidate' | 'anonymous' | 'staff' | 'system';

interface EntryCommon {
  area: Area;
  /** The tables that a call changes: each one shows as a change of the audit log. */
  tables?: string[];
  /** The actions of a refused call that is still in the log, for example a wrong password. */
  refusals?: string[];
  /** Other actions that a call can write. This suite does not run them: another test does. */
  also?: string[];
}

export interface AuditedEntry extends EntryCommon {
  kind: 'audited';
  actor: Actor;
  /** Each successful call writes 1 or more of these actions. The test shows each action. */
  actions: string[];
  /** Actions that the system adds in the call of the person, as the automatic hold of R1-68. */
  bySystem?: string[];
  /** Why a successful call that changes nothing writes no event. */
  quiet?: string;
}

export interface UnloggedEntry extends EntryCommon {
  kind: 'unlogged';
  /** What the log misses, and why. */
  why: string;
  /** The place of the decision, or the owner answer in the report of R1-36. */
  decision: string;
}

/** A path that only answers 404 for a wrong method: there is no function. */
export interface RefusedEntry extends EntryCommon {
  kind: 'refused';
}

export type Entry = AuditedEntry | UnloggedEntry | RefusedEntry;

const C = '/candidate/v1';
const APPLICATION = `${C}/drives/:driveCode/application`;
const A = '/admin/v1';
const VERSION = `${A}/drives/:driveCode/versions/:version`;
const DRAFT = `${A}/drive-drafts/:id`;
const OFFICIAL_PDF = `${A}/drives/:driveCode/official-pdf`;

const SAME_VALUES = 'A save of the values that are already stored changes nothing.';

// The groups of misses. Each one is in the report.
const LOGIN: Pick<UnloggedEntry, 'why' | 'decision'> = {
  why: 'The log-in and the log out of a candidate write a line of the service log. An event comes only when the log-in renews an old password hash.',
  decision: 'README "Audit actions": owner decision of R1-06, sessions are in Redis',
};
const EXTEND: Pick<UnloggedEntry, 'why' | 'decision'> = {
  why: '"Stay signed in" of a candidate writes no event. The same step of staff has one.',
  decision: 'design §14.1 (a): owner answer Q1 of R1-36',
};
const OWN_READ: Pick<UnloggedEntry, 'why' | 'decision'> = {
  why: 'A candidate reads the own data. Each read of staff writes an event, this one does not.',
  decision: 'design §14.1 (a): owner answer Q1 of R1-36',
};
const OWN_FILE: Pick<UnloggedEntry, 'why' | 'decision'> = {
  why: 'A candidate opens an own uploaded file. The download of the application PDF has an event.',
  decision: 'R1-36 owner answer Q2: the event comes with R1-135',
};
const CODE_STEP: Pick<UnloggedEntry, 'why' | 'decision'> = {
  why: 'A step before the change (an OTP is sent, a code is checked). Only the last step is logged.',
  decision: 'design §14.1 (b): owner answer Q3 of R1-36',
};
const NO_DATA: Pick<UnloggedEntry, 'why' | 'decision'> = {
  why: 'The answer has no personal data, and the call changes nothing.',
  decision: 'no data of a person',
};
const OWN_ACCOUNT: Pick<UnloggedEntry, 'why' | 'decision'> = {
  why: 'The console reads the own session, name and permissions of the staff member.',
  decision: 'R1-07 item plan: no audit event',
};

type Miss = Pick<UnloggedEntry, 'why' | 'decision'>;

// `tables`: the change rows that show although there is no event.
function unlogged(area: Area, miss: Miss, tables: string[] = []): UnloggedEntry {
  return { kind: 'unlogged', area, ...miss, tables };
}

function audited(
  area: Area,
  actor: Actor,
  actions: string | string[],
  more: Partial<Omit<AuditedEntry, 'kind' | 'area' | 'actor' | 'actions'>> = {},
): AuditedEntry {
  return { kind: 'audited', area, actor, actions: [actions].flat(), ...more };
}

// The paths that answer each wrong method with 404: the methods that have a function.
const GUARDED: Record<string, string[]> = {
  [`${C}/applications`]: ['GET'],
  [`${C}/drives`]: ['GET'],
  [`${C}/public/advertisements`]: ['GET'],
  [`${C}/public/drives`]: ['GET'],
  [APPLICATION]: ['GET', 'POST'],
  [`${APPLICATION}/declarations/:declarationId`]: ['PUT'],
  [`${APPLICATION}/draft-pdf`]: ['POST'],
  [`${APPLICATION}/draft-pdf/:draftPdfId`]: ['GET'],
  [`${APPLICATION}/draft-pdf/:draftPdfId/confirm`]: ['POST'],
  [`${APPLICATION}/draft-pdf/:draftPdfId/open`]: ['POST'],
  [`${APPLICATION}/edit`]: ['GET', 'POST'],
  [`${APPLICATION}/edit/files`]: ['POST'],
  [`${APPLICATION}/edit/files/:uploadId/confirm`]: ['POST'],
  [`${APPLICATION}/edit/otp`]: ['POST'],
  [`${APPLICATION}/edit/otp/verify`]: ['POST'],
  [`${APPLICATION}/pdf`]: ['GET'],
  [`${APPLICATION}/sections/:sectionId`]: ['PUT'],
  [`${APPLICATION}/submit`]: ['POST'],
};

function refusedEntries(): Record<string, RefusedEntry> {
  const entries: Record<string, RefusedEntry> = {};
  for (const [path, methods] of Object.entries(GUARDED)) {
    for (const method of ['GET', 'POST', 'PUT', 'PATCH', 'DELETE']) {
      if (methods.includes(method)) continue;
      entries[`${method} ${path}`] = { kind: 'refused', area: 'application' };
    }
  }
  return entries;
}

const ACCOUNT_ROUTES: Record<string, Entry> = {
  'GET /health': unlogged('account', NO_DATA),
  [`GET ${C}/meta`]: unlogged('account', NO_DATA),
  [`POST ${C}/bot-check/challenge`]: unlogged('account', NO_DATA),
  [`POST ${C}/otp/request`]: unlogged('account', CODE_STEP),
  [`POST ${C}/otp/verify`]: unlogged('account', CODE_STEP),
  [`POST ${C}/registration/start`]: unlogged('account', CODE_STEP),
  [`POST ${C}/registration/email`]: unlogged('account', CODE_STEP),
  [`POST ${C}/registration/complete`]: audited('account', 'anonymous', 'account.register', {
    tables: ['candidate_account'],
  }),
  [`POST ${C}/session`]: {
    ...unlogged('account', LOGIN),
    refusals: ['account.login_locked'],
    also: ['account.password_rehash'],
  },
  [`GET ${C}/session`]: unlogged('account', NO_DATA),
  [`POST ${C}/session/extend`]: unlogged('account', EXTEND),
  [`DELETE ${C}/session`]: unlogged('account', LOGIN),
  [`GET ${C}/account`]: unlogged('account', OWN_READ),
  [`PUT ${C}/account/password`]: audited('account', 'candidate', 'account.password_change', {
    tables: ['candidate_account'],
    also: ['account.login_locked'],
  }),
  [`POST ${C}/password-reset/otp`]: unlogged('account', CODE_STEP),
  [`POST ${C}/password-reset/verify`]: unlogged('account', CODE_STEP),
  [`POST ${C}/password-reset/complete`]: audited(
    'account',
    'anonymous',
    ['account.password_reset', 'account.login_unlock'],
    { tables: ['candidate_account'] },
  ),
  [`POST ${C}/account/contact-change/otp`]: unlogged('account', CODE_STEP),
  [`POST ${C}/account/contact-change/verify`]: unlogged('account', CODE_STEP),
  [`POST ${C}/account/contact-change`]: audited('account', 'candidate', 'account.contact_change', {
    tables: ['candidate_account'],
  }),
  [`GET ${C}/account/contact-request`]: unlogged('contact', OWN_READ),
  [`POST ${C}/account/contact-request/refuse`]: audited(
    'contact',
    'candidate',
    'contact_request.refuse',
    { tables: ['contact_request'] },
  ),
  [`POST ${C}/contact-request/codes`]: unlogged('contact', CODE_STEP),
  // A complete that a hold or a link refuses ends the request: that is in the log too.
  [`POST ${C}/contact-request/complete`]: audited(
    'contact',
    'anonymous',
    'account.contact_change',
    { tables: ['candidate_account', 'contact_request'], refusals: ['contact_request.invalidate'] },
  ),
};

const PROFILE_ROUTES: Record<string, Entry> = {
  [`GET ${C}/profile`]: unlogged('profile', OWN_READ),
  [`PUT ${C}/profile/personal`]: audited(
    'profile',
    'candidate',
    // R1-152: a save that changes the name or the date of birth has its own action.
    ['profile.personal_update', 'account.identity_change'],
    {
      tables: ['candidate_profile', 'candidate_account', 'duplicate_check_work'],
      quiet: SAME_VALUES,
    },
  ),
  [`PUT ${C}/profile/address`]: audited('profile', 'candidate', 'profile.address_update', {
    tables: ['candidate_profile'],
    quiet: SAME_VALUES,
  }),
  [`PUT ${C}/profile/education`]: audited('profile', 'candidate', 'profile.education_update', {
    tables: ['candidate_profile'],
    quiet: SAME_VALUES,
  }),
  [`PUT ${C}/profile/languages`]: audited('profile', 'candidate', 'profile.languages_update', {
    tables: ['candidate_profile'],
    quiet: SAME_VALUES,
  }),
  [`PUT ${C}/profile/aadhaar`]: audited(
    'profile',
    'candidate',
    ['profile.aadhaar_set', 'profile.aadhaar_remove'],
    { tables: ['candidate_profile'], quiet: SAME_VALUES },
  ),
  [`GET ${C}/masters/states`]: unlogged('profile', NO_DATA),
  [`GET ${C}/masters/districts`]: unlogged('profile', NO_DATA),
  [`GET ${C}/masters/districts/:code/police-stations`]: unlogged('profile', NO_DATA),
  [`GET ${C}/public/drives`]: unlogged('profile', NO_DATA),
  [`GET ${C}/public/advertisements`]: unlogged('profile', NO_DATA),
};

const APPLICATION_ROUTES: Record<string, Entry> = {
  [`GET ${C}/public/advertisements/:driveCode/official-pdf`]: unlogged('application', NO_DATA),
  [`GET ${C}/drives`]: unlogged('application', OWN_READ),
  [`GET ${C}/applications`]: unlogged('application', OWN_READ),
  [`GET ${APPLICATION}`]: unlogged('application', OWN_READ),
  [`POST ${APPLICATION}`]: audited('application', 'candidate', 'application.draft_started', {
    tables: ['application_draft', 'summary_outbox'],
    quiet: 'A second start gives the draft that is there.',
  }),
  [`PUT ${APPLICATION}/sections/:sectionId`]: audited(
    'application',
    'candidate',
    'application.draft_saved',
    { tables: ['application_draft'], quiet: SAME_VALUES },
  ),
  [`PUT ${APPLICATION}/declarations/:declarationId`]: audited(
    'application',
    'candidate',
    ['application.declaration_ticked', 'application.declaration_unticked'],
    { tables: ['application_draft'], quiet: SAME_VALUES },
  ),
  [`POST ${APPLICATION}/files`]: audited(
    'application',
    'candidate',
    'application.file_link_issued',
    { tables: ['application_file'] },
  ),
  [`POST ${APPLICATION}/files/:uploadId/confirm`]: audited(
    'application',
    'candidate',
    'application.file_added',
    {
      tables: ['application_draft', 'application_file'],
      refusals: ['application.file_refused'],
      quiet: 'A second confirm of the same upload changes nothing.',
    },
  ),
  [`GET ${APPLICATION}/files/:slot/link`]: unlogged('application', OWN_FILE),
  [`GET ${APPLICATION}/earlier-documents`]: unlogged('application', OWN_READ),
  [`GET ${APPLICATION}/earlier-documents/:slot/link`]: unlogged('application', OWN_FILE),
  [`POST ${APPLICATION}/earlier-documents/:slot/use`]: audited(
    'application',
    'candidate',
    ['application.file_link_issued', 'application.file_added'],
    { tables: ['application_draft', 'application_file'] },
  ),
  [`POST ${APPLICATION}/submit`]: audited('application', 'candidate', 'application.submitted', {
    tables: ['application', 'document_todo', 'summary_outbox', 'application_draft'],
    bySystem: ['application.held'],
    quiet: 'A second submit gives the stored result.',
  }),
  [`POST ${APPLICATION}/draft-pdf`]: audited(
    'application',
    'candidate',
    'application.draft_pdf_requested',
    { tables: ['application_draft_pdf'], quiet: 'The same content gives the same draft PDF.' },
  ),
  [`GET ${APPLICATION}/draft-pdf/:draftPdfId`]: unlogged('application', OWN_READ),
  [`POST ${APPLICATION}/draft-pdf/:draftPdfId/open`]: audited(
    'application',
    'candidate',
    'application.draft_pdf_opened',
    { tables: ['application_draft_pdf'] },
  ),
  [`POST ${APPLICATION}/draft-pdf/:draftPdfId/confirm`]: audited(
    'application',
    'candidate',
    'application.draft_pdf_confirmed',
    {
      tables: ['application_draft_pdf'],
      quiet: 'A second confirmation of the same draft PDF changes nothing.',
    },
  ),
  [`GET ${APPLICATION}/pdf`]: audited('application', 'candidate', 'application.pdf_downloaded'),
  [`GET ${APPLICATION}/edit`]: unlogged('application', OWN_READ),
  [`POST ${APPLICATION}/edit/otp`]: unlogged('application', CODE_STEP),
  [`POST ${APPLICATION}/edit/otp/verify`]: unlogged('application', CODE_STEP),
  [`POST ${APPLICATION}/edit/files`]: audited(
    'application',
    'candidate',
    'application.file_link_issued',
    { tables: ['application_file'] },
  ),
  [`POST ${APPLICATION}/edit/files/:uploadId/confirm`]: audited(
    'application',
    'candidate',
    'application.file_added',
    {
      tables: ['application_file'],
      also: ['application.file_refused'],
      quiet: 'A second confirm of the same upload changes nothing.',
    },
  ),
  [`POST ${APPLICATION}/edit`]: audited('application', 'candidate', 'application.edited', {
    bySystem: ['application.held'],
    tables: ['application', 'document_todo', 'summary_outbox', 'application_edit'],
  }),
};

const STAFF_ROUTES: Record<string, Entry> = {
  [`GET ${A}/meta`]: unlogged('staff', NO_DATA),
  [`POST ${A}/session`]: {
    kind: 'unlogged',
    area: 'staff',
    why: 'A right password opens no session. The second factor does, and it writes staff.login.',
    decision: 'R1-07 item plan: the event is at the end of the log-in',
    refusals: ['staff.login_failed', 'staff.login_locked'],
    also: ['staff.password_rehash'],
  },
  [`GET ${A}/session`]: unlogged('staff', OWN_ACCOUNT),
  [`POST ${A}/session/second-factor`]: audited(
    'staff',
    'staff',
    ['staff.login', 'staff.recovery_code_used'],
    {
      refusals: ['staff.second_factor_failed'],
      also: ['staff.login_locked'],
      tables: ['staff_recovery_code'],
    },
  ),
  [`POST ${A}/session/second-factor/renew`]: audited(
    'staff',
    'staff',
    'staff.second_factor_renewed',
    { refusals: ['staff.second_factor_failed'], also: ['staff.login_locked'] },
  ),
  [`POST ${A}/session/enrol`]: audited('staff', 'staff', 'staff.totp_enrol_started', {
    tables: ['staff_account'],
  }),
  [`POST ${A}/session/enrol/verify`]: audited('staff', 'staff', 'staff.totp_enrolled', {
    tables: ['staff_account', 'staff_recovery_code'],
    refusals: ['staff.second_factor_failed'],
  }),
  [`POST ${A}/session/extend`]: audited('staff', 'staff', 'staff.session_extended'),
  [`DELETE ${A}/session`]: audited('staff', 'staff', 'staff.logout'),
  [`GET ${A}/me`]: unlogged('staff', OWN_ACCOUNT),
  [`PUT ${A}/me/password`]: audited('staff', 'staff', 'staff.password_change', {
    tables: ['staff_account'],
    refusals: ['staff.password_change_failed'],
    also: ['staff.login_locked'],
  }),
  [`POST ${A}/password-reset/otp`]: audited('staff', 'anonymous', 'staff.password_reset_requested'),
  [`POST ${A}/password-reset/verify`]: unlogged('staff', CODE_STEP),
  [`POST ${A}/password-reset/complete`]: audited('staff', 'anonymous', 'staff.password_reset', {
    tables: ['staff_account'],
    also: ['staff.login_unlock'],
  }),
  [`GET ${A}/staff`]: audited('staff', 'staff', 'staff.list_read'),
  [`GET ${A}/staff/:id`]: audited('staff', 'staff', 'staff.read'),
  [`POST ${A}/staff`]: audited('staff', 'staff', 'staff.create', { tables: ['staff_account'] }),
  [`PUT ${A}/staff/:id/role`]: audited('staff', 'staff', 'staff.role_change', {
    tables: ['staff_account'],
  }),
  [`POST ${A}/staff/:id/disable`]: audited('staff', 'staff', 'staff.disable', {
    tables: ['staff_account'],
  }),
  [`POST ${A}/staff/:id/enable`]: audited('staff', 'staff', 'staff.enable', {
    tables: ['staff_account'],
  }),
  [`POST ${A}/staff/:id/totp-reset`]: audited('staff', 'staff', 'staff.totp_reset', {
    tables: ['staff_account'],
    also: ['staff.login_unlock'],
  }),
  [`POST ${A}/staff/:id/login-unlock`]: audited('staff', 'staff', 'staff.login_unlock'),
  [`POST ${A}/staff/:id/permissions`]: audited('staff', 'staff', 'staff.permission_grant', {
    tables: ['staff_permission_grant'],
  }),
  [`DELETE ${A}/staff/:id/permissions/:grantId`]: audited(
    'staff',
    'staff',
    'staff.permission_revoke',
    { tables: ['staff_permission_grant'] },
  ),
};

const DRIVE_ROUTES: Record<string, Entry> = {
  [`GET ${A}/drives`]: audited('drives', 'staff', 'drive_config.drives_read'),
  [`GET ${A}/drives/:driveCode/versions`]: audited('drives', 'staff', 'drive_config.versions_read'),
  [`GET ${VERSION}`]: audited('drives', 'staff', 'drive_config.version_read'),
  [`GET ${VERSION}/files/:name`]: audited('drives', 'staff', 'drive_config.file_downloaded'),
  [`GET ${A}/drives/:driveCode/compare`]: audited('drives', 'staff', 'drive_config.compared'),
  [`POST ${VERSION}/prepare`]: audited('drives', 'staff', 'drive_config.prepared', {
    tables: ['drive_config_publish'],
  }),
  [`POST ${VERSION}/approve`]: audited('drives', 'staff', 'drive_config.approved', {
    tables: ['drive_config_publish'],
  }),
  [`POST ${VERSION}/refuse`]: audited('drives', 'staff', 'drive_config.refused', {
    tables: ['drive_config_publish'],
  }),
  [`POST ${VERSION}/withdraw`]: audited('drives', 'staff', 'drive_config.withdrawn', {
    tables: ['drive_config_publish'],
  }),
  [`POST ${VERSION}/publish`]: audited('drives', 'staff', 'drive_config.published', {
    tables: [
      'drive_config_publish',
      'drive_config_alert',
      'drive_config_recheck',
      'drive_config_recheck_item',
      'drive_config_recheck_mark',
    ],
    also: ['drive_config.recheck_started', 'drive_config.recheck_failed'],
  }),
  [`GET ${VERSION}/recheck`]: audited('drives', 'staff', 'drive_config.recheck_read'),
  [`GET ${VERSION}/recheck/export`]: audited('drives', 'staff', 'drive_config.recheck_exported'),
  [`POST ${VERSION}/recheck/approve`]: audited('drives', 'staff', 'drive_config.recheck_approved', {
    tables: [
      'drive_config_recheck',
      'drive_config_recheck_item',
      'drive_config_recheck_mark',
      'drive_config_publish',
      'drive_config_alert',
    ],
  }),
  [`POST ${VERSION}/recheck/refuse`]: audited('drives', 'staff', 'drive_config.recheck_refused', {
    tables: ['drive_config_recheck', 'drive_config_publish'],
  }),
  [`GET ${A}/drive-drafts`]: audited('drives', 'staff', 'drive_config_draft.list_read'),
  [`GET ${DRAFT}`]: audited('drives', 'staff', 'drive_config_draft.read'),
  [`GET ${DRAFT}/seat-matrix`]: audited('drives', 'staff', 'drive_config_draft.read'),
  [`GET ${DRAFT}/check`]: audited('drives', 'staff', 'drive_config_draft.checked'),
  [`GET ${DRAFT}/results`]: audited('drives', 'staff', 'drive_config_draft.results_read'),
  [`POST ${A}/drive-drafts`]: audited('drives', 'staff', 'drive_config_draft.started', {
    tables: ['drive_config_draft', 'drive_config_draft_writer', 'drive_config_draft_test_set'],
  }),
  [`POST ${DRAFT}/basic`]: audited('drives', 'staff', 'drive_config_draft.saved', {
    tables: ['drive_config_draft'],
  }),
  [`POST ${DRAFT}/seat-matrix`]: audited('drives', 'staff', 'drive_config_draft.saved', {
    tables: ['drive_config_draft'],
  }),
  [`POST ${DRAFT}/results/accept`]: audited(
    'drives',
    'staff',
    'drive_config_draft.results_accepted',
    { tables: ['drive_config_draft', 'drive_config_draft_test_set'] },
  ),
  [`POST ${DRAFT}/send`]: audited('drives', 'staff', 'drive_config_draft.sent', {
    tables: ['drive_config_draft', 'drive_config_record_request'],
  }),
  [`POST ${DRAFT}/send/cancel`]: audited('drives', 'staff', 'drive_config_draft.send_cancelled', {
    tables: ['drive_config_draft', 'drive_config_record_request'],
  }),
  [`POST ${DRAFT}/next-version`]: audited('drives', 'staff', 'drive_config_draft.version_moved', {
    tables: ['drive_config_draft', 'drive_config_draft_test_set'],
  }),
  [`POST ${DRAFT}/discard`]: audited('drives', 'staff', 'drive_config_draft.discarded', {
    tables: ['drive_config_draft'],
  }),
};

const PDF_TABLE = ['drive_official_pdf'];

const CONSOLE_ROUTES: Record<string, Entry> = {
  [`GET ${OFFICIAL_PDF}`]: audited('official-pdf', 'staff', 'official_pdf.read'),
  [`GET ${OFFICIAL_PDF}/:uploadId/link`]: audited(
    'official-pdf',
    'staff',
    'official_pdf.file_read',
  ),
  [`POST ${OFFICIAL_PDF}/uploads`]: audited('official-pdf', 'staff', 'official_pdf.link_issued', {
    tables: PDF_TABLE,
  }),
  [`POST ${OFFICIAL_PDF}/:uploadId/confirm`]: audited(
    'official-pdf',
    'staff',
    'official_pdf.uploaded',
    {
      tables: PDF_TABLE,
      refusals: ['official_pdf.refused'],
      quiet: 'A second confirm of the same upload changes nothing.',
    },
  ),
  [`POST ${OFFICIAL_PDF}/:uploadId/approve`]: audited(
    'official-pdf',
    'staff',
    'official_pdf.approved',
    { tables: PDF_TABLE },
  ),
  [`POST ${OFFICIAL_PDF}/:uploadId/remove`]: audited(
    'official-pdf',
    'staff',
    'official_pdf.removed',
    { tables: PDF_TABLE },
  ),
  [`POST ${A}/messages/search`]: audited('contact', 'staff', 'message.search'),
  [`GET ${A}/master-data/export`]: audited('console', 'staff', 'master.export'),
  [`GET ${A}/master-data/:list`]: audited('console', 'staff', 'master.list_read'),
  [`GET ${A}/master-data/:list/:code`]: audited('console', 'staff', 'master.read'),
  [`POST ${A}/master-data/:list`]: audited('console', 'staff', 'master.add', {
    tables: ['district'],
  }),
  [`POST ${A}/master-data/:list/:code/names`]: audited('console', 'staff', 'master.rename', {
    tables: ['district'],
  }),
  [`POST ${A}/master-data/:list/:code/active`]: audited('console', 'staff', 'master.set_active', {
    tables: ['subdivision'],
  }),
  [`POST ${A}/master-data/police-stations/:code/unit`]: audited(
    'console',
    'staff',
    'master.set_unit',
    { tables: ['police_station'] },
  ),
  [`GET ${A}/contact-requests`]: audited('contact', 'staff', 'contact_request.list'),
  [`GET ${A}/contact-requests/:id`]: audited('contact', 'staff', 'contact_request.read'),
  [`GET ${A}/contact-requests/candidates/:candidateId`]: audited(
    'contact',
    'staff',
    'contact_request.candidate_read',
  ),
  [`POST ${A}/contact-requests/find`]: audited('contact', 'staff', 'contact_request.find'),
  [`POST ${A}/contact-requests`]: audited(
    'contact',
    'staff',
    ['contact_request.create', 'contact_request.warn'],
    { tables: ['contact_request'] },
  ),
  [`POST ${A}/contact-requests/:id/cancel`]: audited('contact', 'staff', 'contact_request.cancel', {
    tables: ['contact_request'],
  }),
  [`GET ${A}/candidate-locks/:candidateId`]: audited('contact', 'staff', 'account.staff_lock_read'),
  [`POST ${A}/candidate-locks/:candidateId/lock`]: audited(
    'contact',
    'staff',
    'account.staff_lock',
    { tables: ['candidate_account'] },
  ),
  [`POST ${A}/candidate-locks/:candidateId/unlock`]: audited(
    'contact',
    'staff',
    'account.staff_unlock',
    { tables: ['candidate_account'] },
  ),
  [`GET ${A}/duplicates`]: audited('duplicates', 'staff', 'duplicate.list_read'),
  [`GET ${A}/duplicates/:id`]: audited('duplicates', 'staff', 'duplicate.read'),
  [`POST ${A}/duplicates/:id/decision`]: audited('duplicates', 'staff', 'duplicate.decide', {
    tables: ['duplicate_entry', 'candidate_link', 'hold_check_work'],
  }),
  [`POST ${A}/duplicates/:id/unlink`]: audited('duplicates', 'staff', 'duplicate.unlink', {
    tables: ['duplicate_entry', 'candidate_link', 'hold_check_work'],
  }),
  [`GET ${A}/drives/:driveCode/holds`]: audited('console', 'staff', 'application_hold.list_read'),
  [`GET ${A}/drives/:driveCode/holds/:id`]: audited('console', 'staff', 'application_hold.read'),
  [`POST ${A}/drives/:driveCode/holds/:id/decision`]: audited(
    'console',
    'staff',
    'application.hold_decided',
    { tables: ['application', 'application_hold', 'summary_outbox'] },
  ),
  [`POST ${A}/helpdesk/search`]: audited('helpdesk', 'staff', 'helpdesk.search'),
  [`GET ${A}/helpdesk/candidates/:candidateId`]: audited(
    'helpdesk',
    'staff',
    'helpdesk.candidate_read',
  ),
  [`GET ${A}/helpdesk/candidates/:candidateId/files/:driveCode/:slot/link`]: audited(
    'helpdesk',
    'staff',
    'helpdesk.file_link_issued',
    // R1-173: the virus scan of the file is not clean.
    { refusals: ['helpdesk.file_link_refused'] },
  ),
  [`GET ${A}/dashboard/drives`]: audited('dashboard', 'staff', 'dashboard.drive_list_read'),
  [`GET ${A}/dashboard/drives/:driveCode/statistics`]: audited(
    'dashboard',
    'staff',
    'dashboard.statistics_read',
  ),
};

const VIEW_ROUTES: Record<string, Entry> = {
  [`GET ${A}/audit/events`]: audited('view', 'staff', 'audit.list_read'),
  [`GET ${A}/audit/events/:id`]: audited('view', 'staff', 'audit.event_read'),
  [`GET ${A}/audit/export`]: audited('view', 'staff', 'audit.export'),
  [`GET ${A}/audit/chains`]: audited('view', 'staff', 'audit.chain_status_read'),
};

export const CATALOG: Record<string, Entry> = {
  ...refusedEntries(),
  ...ACCOUNT_ROUTES,
  ...PROFILE_ROUTES,
  ...APPLICATION_ROUTES,
  ...STAFF_ROUTES,
  ...DRIVE_ROUTES,
  ...CONSOLE_ROUTES,
  ...VIEW_ROUTES,
};

// The work of the jobs. The queue job and the function that the worker calls have the same name.
const job = (
  actions: string | string[],
  tables: string[] = [],
  also: string[] = [],
): AuditedEntry => audited('jobs', 'system', actions, { tables, also });

const ADDS_JOBS: Miss = {
  why: 'It only finds the work that is left and adds jobs. Each of these jobs has its own event.',
  decision: 'no change of data',
};
const TECHNICAL: Miss = {
  why: 'It has no person and changes no data table with an audit trigger.',
  decision: 'no data of a person',
};
const MESSAGE_LOG: Miss = {
  why: 'The sender writes notification_log. This table is a log and has no audit trigger.',
  decision: 'R1-05 owner decision O5; the trigger for UPDATE and DELETE comes with R1-137',
};
const SYSTEM_MARK: Miss = {
  why: 'The change shows as a change row of the role system, with no event.',
  decision: 'R1-36 owner answer Q4: the change row is enough',
};
const DATABASE_WORK: Miss = {
  why: 'The change of drive_database shows as a change row of prb_migrator, with no event.',
  decision: 'R1-36 owner answer Q4: the event comes with R1-136',
};

export const PROCESSES: Record<string, Entry> = {
  'job audit-link': unlogged('jobs', TECHNICAL),
  'job audit-chain-check': job('audit.chain_check', ['audit_chain_check']),
  'job audit-daily-copy': job('audit.copy', ['audit_copy']),
  'job audit-anchor': job('audit.anchor_run', ['audit_anchor_run']),
  'job summary-copy': job(
    ['summary.copy', 'summary.outbox_processed'],
    ['candidate_summary', 'summary_outbox'],
  ),
  'job drive-statistics': job('drive_statistics.calculate', [
    'drive_statistic_run',
    'drive_statistic',
  ]),
  'job summary-rebuild': job(
    ['summary.rebuild', 'drive_statistics.calculate'],
    ['drive_statistic_run'],
  ),
  'job duplicate-check': job('duplicate.check', ['duplicate_entry', 'duplicate_check_work']),
  'job hold-check': job(
    ['hold.check', 'application.held'],
    ['application', 'application_hold', 'hold_check_work', 'summary_outbox'],
    ['application.hold_lifted', 'application.hold_changed'],
  ),
  'job print-copy': job(
    'application.file_print_copy_made',
    ['application_file'],
    ['application.file_print_copy_skipped', 'application.file_print_copy_failed'],
  ),
  'job file-print-sweep': unlogged('jobs', ADDS_JOBS),
  'job application-pdf': job('application.pdf_made', ['application_document', 'document_todo']),
  'job draft-pdf': job(
    'application.draft_pdf_made',
    ['application_draft_pdf'],
    ['application.draft_pdf_failed'],
  ),
  'job draft-pdf-sweep': job(
    'application.draft_pdf_removed',
    ['application_draft_pdf'],
    ['application.draft_pdf_failed'],
  ),
  'job confirmation': job('application.confirmation_queued', [
    'application_message',
    'document_todo',
  ]),
  'job edit-notice': job('application.edit_notice_queued', [
    'application_message',
    'document_todo',
  ]),
  'job documents-sweep': unlogged('jobs', ADDS_JOBS),
  'job drive-alert': unlogged('jobs', SYSTEM_MARK, ['drive_config_alert']),
  'job notification-send': unlogged('jobs', MESSAGE_LOG),
  'job system-ping': unlogged('jobs', TECHNICAL),
  'job recorder': audited(
    'recorder',
    'system',
    ['drive_config.recorded', 'drive_config_draft.recorded'],
    {
      tables: [
        'drive_config_record_request',
        'drive_config_version',
        'drive_config_draft',
        'drive_config_alert',
        'drive_config_test_set',
      ],
      also: ['drive_config_draft.record_refused'],
    },
  ),
  'command db bootstrap': unlogged('commands', TECHNICAL),
  'command db migrate': unlogged('commands', DATABASE_WORK, ['drive_database']),
  'command db create-drive': unlogged('commands', DATABASE_WORK, [
    'drive_database',
    'schema_migration',
  ]),
  'command drive-config check': unlogged('commands', TECHNICAL),
  'command drive-config open-points': unlogged('commands', TECHNICAL),
  'command drive-config record': audited('commands', 'system', 'drive_config.recorded', {
    tables: ['drive_config_version', 'drive_config_test_set', 'drive_config_alert'],
    also: ['drive_config.test_set_recorded'],
  }),
  'command notify send-test-email': audited('commands', 'system', 'notification.test_email'),
  'command notify send-test-sms': audited('commands', 'system', 'notification.test_sms'),
  'command notify check-sms-templates': unlogged('commands', TECHNICAL),
  'command profile masters load': audited('commands', 'system', 'master.load', {
    tables: ['district', 'state', 'commissionerate', 'subdivision', 'police_station'],
  }),
  'command staff create-super-admin': audited('commands', 'system', 'staff.bootstrap_super_admin', {
    tables: ['staff_account'],
  }),
  'command staff reset-super-admin-2fa': audited('commands', 'system', 'staff.totp_reset_cli', {
    tables: ['staff_account'],
  }),
};
