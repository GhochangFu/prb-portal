// The texts of the staff account pages (R1-106, English only), and the plain text of each
// permission (decision L4). No text shows a code of the API or a technical detail (spec §16).
import type { NewStaffField } from './staff-new';
import type {
  StaffAction,
  StaffFormError,
  StaffNoticeKey,
  StaffRefusalKey,
  StaffWhy,
} from './staff-view';

/**
 * 1 text for each code of PERMISSIONS of @prb/staff. TC-R1-106-03 fails when a code has no text;
 * the page then shows the code (permissionText).
 */
export const PERMISSION_TEXT: Readonly<Record<string, string>> = {
  'staff.manage': 'Manage staff accounts',
  'audit.read': 'Read the audit log',
  'audit.export': 'Export the audit log',
  'dashboard.read': 'See the dashboard',
  'results.confirm': 'Confirm results',
  'helpdesk.search': 'Search for a candidate (helpdesk)',
  'message.search': 'Search the sent messages',
  'verification.work': 'Verify applications',
  'document.check': 'Check documents',
  'interview.marks': 'Enter interview marks',
  'payment.reconcile': 'Reconcile payments',
  'caste_change.review': 'Review caste change requests',
  'duplicate.review': 'Review duplicates of a drive',
  'duplicate.check': 'Work the duplicate-check queue',
  'duplicate.unlink': 'Remove a wrong link of 2 accounts',
  'duplicate.read': 'Read the duplicate-check queue',
  'hold.decide': 'Decide held applications',
  'esahaj.kiosk': 'Use the e-Sahaj kiosk',
  'config.publish': 'Publish the configuration of a drive',
  'config.read': 'Read the configuration of a drive',
  'corrigendum.approve': 'Approve a corrigendum',
  'candidate.contact_change': 'Open a request to change lost contact details',
  'candidate.contact_change_review': 'See and cancel contact change requests',
  'candidate.account_lock': 'Lock and unlock a candidate account',
  'master.read': 'Read the master data',
  'master.manage': 'Change the master data',
};

const TWO_SUPER_ADMINS =
  'A publish of a drive needs 2 super admins. Make or enable a second super admin account.';

/** Why an action is not offered. The refusals of the admin group have the same words. */
const WHY = {
  own_account: 'This is your account. Another super admin must make a change to it.',
  last_super_admin:
    'This is the last super admin that can sign in. You cannot disable it or change its role.',
  grants_exist: 'Remove the permissions first. Then you can change the role.',
  no_second_factor: 'This account has no second factor to reset.',
  no_login_lock: 'This account has no login lock and no failed tries to clear.',
  role_takes_no_grants: 'This role gets no permissions of its own. Its role gives its access.',
} as const satisfies Record<StaffWhy, string>;

// The time of a login lock: the seconds below 1 minute, else the minutes, rounded up.
function durationText(seconds: number): string {
  if (seconds < 60) return seconds === 1 ? '1 second' : `${String(seconds)} seconds`;
  const minutes = Math.ceil(seconds / 60);
  return minutes === 1 ? '1 minute' : `${String(minutes)} minutes`;
}

function failedText(failures: number): string {
  return failures === 1 ? '1 failed try.' : `${String(failures)} failed tries.`;
}

export const STAFF_TEXT = {
  // The list.
  listTitle: 'Staff accounts – WBPRB Admin Console',
  heading: 'Staff accounts',
  newAccount: 'New account',
  fewSuperAdmins: (count: number) =>
    count === 0
      ? `No super admin can sign in now. ${TWO_SUPER_ADMINS}`
      : `Only ${String(count)} super admin can sign in now. ${TWO_SUPER_ADMINS}`,
  /** The page of the disable: the requests that it ends (R1-115). */
  openRequests: (count: number) => {
    if (count === 0) return 'This account has no open contact change requests.';
    return count === 1
      ? '1 open contact change request of this account ends now.'
      : `${String(count)} open contact change requests of this account end now.`;
  },
  badQuery: 'The filter is not valid. Select a role or a state and try again.',
  anyRole: 'Any role',
  anyState: 'Any state',
  applyFilters: 'Apply the filters',
  emptyFiltered: 'No account has this role and state.',
  clearFilters: 'Clear the filters',
  searchLabel: 'Search by name or e-mail',
  searchCount: (shown: number, all: number) => `${String(shown)} of ${String(all)} accounts shown.`,
  // The names of the columns and of the fields.
  fields: {
    name: 'Name',
    email: 'E-mail',
    role: 'Role',
    state: 'State',
    secondFactor: 'Second factor',
    firstPassword: 'First password',
    loginLock: 'Login lock',
    permission: 'Permission',
    scope: 'Scope',
    drive: 'Drive',
    board: 'Board code (optional)',
    venue: 'Venue code (optional)',
  },
  // The values.
  stateWords: { active: 'Active', disabled: 'Disabled' },
  unknown: 'Unknown',
  secondFactorOn: 'On',
  secondFactorOff: 'Off',
  firstPassword: {
    none: 'Changed',
    pending: (time: string) => `First password not changed yet. It ends at ${time}.`,
    ended: (time: string) => `The first password ended at ${time}. It was not changed.`,
  },
  lock: (lockedSeconds: number, failures: number) =>
    lockedSeconds > 0
      ? `Login locked for ${durationText(lockedSeconds)}. ${failedText(failures)}`
      : `Not locked. ${failedText(failures)}`,
  // 1 account.
  accountTitle: 'Staff account – WBPRB Admin Console',
  accountHeading: 'Staff account',
  actionsHeading: 'Changes',
  permissionsHeading: 'Permissions',
  noPermissions: 'This account has no permissions.',
  scope: {
    all: 'All drives',
    drive: (drive: string) => `Drive ${drive}`,
    board: (drive: string, board: string) => `Drive ${drive}, board ${board}`,
    venue: (drive: string, venue: string) => `Drive ${drive}, venue ${venue}`,
  },
  revokeLink: (text: string, scope: string) => `Remove ${text} (${scope})`,
  backToList: 'Back to the list',
  backToAccount: 'Back to the account',
  why: WHY,
  // The confirmation pages. `who` is the name and the e-mail address of the account.
  actions: {
    disable: {
      link: 'Disable the account',
      heading: 'Disable the account',
      button: 'Disable the account',
      effect: (who: string) =>
        `${who} cannot sign in after this. All sessions of this account end now. The permissions stay.`,
    },
    enable: {
      link: 'Enable the account',
      heading: 'Enable the account',
      button: 'Enable the account',
      effect: (who: string) => `${who} can sign in again, if the first password has not ended.`,
    },
    role: {
      link: 'Change the role',
      heading: 'Change the role',
      button: 'Change the role',
      effect: (who: string) =>
        `The role of ${who} changes. A change to VLE operator ends all sessions of this account.`,
    },
    'totp-reset': {
      link: 'Reset the second factor',
      heading: 'Reset the second factor',
      button: 'Reset the second factor',
      effect: (who: string) =>
        `The second factor of ${who} stops. All sessions of this account end now.`,
    },
    'login-unlock': {
      link: 'Unlock the login',
      heading: 'Unlock the login',
      button: 'Unlock the login',
      effect: (who: string) =>
        `The login lock and the count of failed tries of ${who} are cleared.`,
    },
    grant: {
      link: 'Give a permission',
      heading: 'Give a permission',
      button: 'Give the permission',
      effect: (who: string, text: string) => `${who} gets this permission: ${text}.`,
    },
    revoke: {
      link: 'Remove the permission',
      heading: 'Remove the permission',
      button: 'Remove the permission',
      effect: (who: string, text: string, scope: string) =>
        `${who} loses this permission: ${text} (${scope}).`,
    },
  } satisfies Record<
    StaffAction,
    {
      link: string;
      heading: string;
      button: string;
      effect: (who: string, text: string, scope: string) => string;
    }
  >,
  // The page of a disable or a reset that is already there: a second send ends the sessions again.
  already: {
    disable: 'This account is already disabled.',
    'totp-reset': 'The second factor of this account is already off.',
  },
  sendAgain:
    'If the last try showed an error, send this form again. This ends the sessions of the account.',
  selectRole: 'Select a role',
  selectDrive: 'Select a drive',
  selectPermission: 'Select a permission',
  reasonField: 'Reason for this change',
  reasonHint:
    'For example, the order number. The reason goes into the audit log. Do not type a password here.',
  cancel: 'Cancel',
  continue: 'Continue',
  noReadyDrive: 'No drive is ready. You cannot give this permission now.',
  // The errors of a form.
  errorPrefix: 'Error: ',
  formErrors: {
    reason_required: 'Enter a reason',
    reason_too_long: 'The reason must be 1000 characters or fewer',
    role_invalid: 'Select a role',
    drive_required: 'Select a drive',
    drive_invalid: 'Select a drive from the list',
    drive_unknown: 'This drive is not ready. Select another drive',
    board_invalid: 'The board code must be 1 to 32 letters, digits, hyphens or underscores',
    venue_invalid: 'The venue code must be 1 to 32 letters, digits, hyphens or underscores',
    board_and_venue: 'Enter a board code or a venue code, not the two',
    scope_invalid: 'This permission cannot have this scope',
    permission_unknown: 'Select a permission from the list',
    permission_not_allowed: 'This role cannot get this permission',
  } satisfies Record<StaffFormError, string>,
  // The notices after a change.
  notices: {
    disabled: 'The account is disabled. Its sessions ended.',
    enabled: 'The account is enabled.',
    'role-changed': 'The role is changed.',
    'second-factor-reset': 'The second factor is reset. The sessions of the account ended.',
    'login-unlocked': 'The login is unlocked.',
    'permission-given': 'The permission is given.',
    'permission-removed': 'The permission is removed.',
  } satisfies Record<StaffNoticeKey, string>,
  // The refusals of the admin group.
  refusals: {
    'own-account': WHY.own_account,
    'last-super-admin': WHY.last_super_admin,
    'grants-exist': WHY.grants_exist,
    'role-takes-no-grants': WHY.role_takes_no_grants,
    'already-disabled': 'No change: the account is already disabled. Its sessions ended.',
    'already-enabled': 'No change: the account is already enabled.',
    'same-role': 'No change: the account already has this role.',
    'no-second-factor': 'No change: the account has no second factor. Its sessions ended.',
    'no-login-lock': WHY.no_login_lock,
    'grant-exists': 'No change: the account already has this permission in this scope.',
    'permission-gone': 'No change: the account does not have this permission now.',
    'email-taken':
      'Another active account has this e-mail address. You cannot enable this account.',
  } satisfies Record<StaffRefusalKey, string>,
  actionFailedTitle: 'The change may not be saved',
  actionFailed: 'Look at the account before you try again.',
  actionFailedAgain:
    'Look at the account before you try again. If the change is already there, go back and send the form again. This ends the sessions of the account.',
  notFoundTitle: 'Staff account not found – WBPRB Admin Console',
  notFound: 'Staff account not found',
  noAccess: 'You do not have access to this page',
  // The new account. No text has a place for a value of the form or for the first password.
  new: {
    title: 'New staff account – WBPRB Admin Console',
    heading: 'New staff account',
    needsJs: 'This page needs JavaScript. Switch it on and load the page again.',
    errors: {
      name: 'Enter a name of 1 to 200 characters',
      email: 'Enter a correct e-mail address',
      role: 'Select a role',
    } satisfies Record<Exclude<NewStaffField, 'reason'>, string>,
    emailTaken: 'An active account has this e-mail address. Its first password cannot show again.',
    check: 'Check the name and the e-mail address.',
    notCreated: 'The account was not made. Try again.',
    maybeTitle: 'The account may exist',
    maybe: 'The answer did not arrive. Look in the list before you try again.',
    toList: 'Open the list of staff accounts',
    createdHeading: 'The account is made',
    warning:
      'The first password shows only now. You cannot see it again. Copy it before you load the page again or change the display settings. Give it to the staff member in a safe way.',
    ends: (time: string) =>
      `The first password ends at ${time}. The staff member must sign in and change it before that time.`,
    copy: 'Copy the first password',
    copied: 'The first password is in the clipboard.',
    copyFailed: 'The copy did not work. Select the password and copy it by hand.',
    submit: 'Make the account',
    another: 'Make another account',
    open: 'Open the account',
  },
} as const;
