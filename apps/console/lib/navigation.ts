// The functions of the console that a staff member sees (the table "Navigation" of the R1-24 test
// cases). The rules are allows() of @prb/staff: no second copy here. The console never decides a
// permission alone: the admin group checks each call again. No 'server-only': the sign-in forms
// use firstPath in the browser.
import { allows, type GrantView, type Target } from '@prb/staff/catalogue';
import { CONSOLE_FUNCTIONS, type ConsoleFunctionKey, consoleFunctionOf } from '@prb/ui';

/** The functions that have a page. Later items add their keys. */
export const BUILT_FUNCTIONS: readonly ConsoleFunctionKey[] = [
  'dashboard',
  'drives',
  'seats',
  'helpdesk',
  'duplicates',
  'holds',
  'contact-changes',
  'contact-requests',
  'messages',
  'masters',
  'staff',
  'audit',
];

export interface MeLike {
  role: string;
  permissions: readonly {
    code: string;
    driveCode: string | null;
    boardCode: string | null;
    venueCode: string | null;
    revokedAt?: string | null;
  }[];
}

/** The permission of each key, or the role `super_admin` for the keys with no code yet. */
const FUNCTION_RULE: Record<ConsoleFunctionKey, string | { role: 'super_admin' }> = {
  dashboard: 'dashboard.read',
  drives: 'config.read',
  seats: { role: 'super_admin' },
  helpdesk: 'helpdesk.search',
  payments: 'payment.reconcile',
  // R1-26: the read of the queue; allows() gives it to a PRB user through a grant of duplicate.check.
  duplicates: 'duplicate.read',
  // R1-68: the queue of the held applications of a drive and the decision (PRB admin, super admin).
  holds: 'hold.decide',
  // R1-105: the staff change of a lost contact value, and the review of the requests (super admin).
  'contact-changes': 'candidate.contact_change',
  'contact-requests': 'candidate.contact_change_review',
  // R1-114: the search of the sent messages (super admin, PRB admin, a PRB user with a grant).
  messages: 'message.search',
  templates: { role: 'super_admin' },
  // R1-107: the read of the area lists (PRB admin, super admin); master.manage is for the changes.
  masters: 'master.read',
  staff: 'staff.manage',
  audit: 'audit.read',
};

/** The grants of the /me answer in the form of allows() of @prb/staff. */
export function grantsOf(me: MeLike): GrantView[] {
  return me.permissions.map((p) => ({
    code: p.code,
    driveCode: p.driveCode,
    boardCode: p.boardCode,
    venueCode: p.venueCode,
    revokedAt: p.revokedAt == null ? null : new Date(p.revokedAt),
  }));
}

/** The target `all`, and 1 drive target for each drive of the permissions. */
function targetsOf(grants: readonly GrantView[]): Target[] {
  const drives = new Set<string>();
  for (const g of grants) if (g.driveCode !== null) drives.add(g.driveCode);
  return [
    { kind: 'all' },
    ...Array.from(drives, (driveCode): Target => ({ kind: 'drive', driveCode })),
  ];
}

/** The keys of `built` that the staff member can use, in the order of CONSOLE_FUNCTIONS. */
export function consoleNavigation(
  me: MeLike,
  built: readonly ConsoleFunctionKey[],
): ConsoleFunctionKey[] {
  const grants = grantsOf(me);
  const targets = targetsOf(grants);
  return CONSOLE_FUNCTIONS.map((f) => f.key).filter((key) => {
    if (!built.includes(key)) return false;
    const rule = FUNCTION_RULE[key];
    if (typeof rule !== 'string') return me.role === rule.role;
    return targets.some((target) => allows(me.role, grants, rule, target));
  });
}

/**
 * The key of the menu item of a page (R1-161): the function whose page holds the path, when the
 * staff member has it. /drives/<code> selects "Drive configuration".
 */
export function currentFunction(
  path: string,
  items: readonly ConsoleFunctionKey[] | undefined,
): ConsoleFunctionKey | undefined {
  const key = consoleFunctionOf(path)?.key;
  return key !== undefined && items?.includes(key) === true ? key : undefined;
}

/**
 * true when allows() of @prb/staff gives the permission in the drive. A page uses it only to
 * decide which controls it shows: the admin group checks each action again.
 */
export function allowsInDrive(me: MeLike, code: string, driveCode: string): boolean {
  return allows(me.role, grantsOf(me), code, { kind: 'drive', driveCode });
}

/** The same as allowsInDrive for a permission that is only for all drives. */
export function allowsAll(me: MeLike, code: string): boolean {
  return allows(me.role, grantsOf(me), code, { kind: 'all' });
}

const ROLE_LABELS: Readonly<Record<string, string>> = {
  super_admin: 'Super admin',
  prb_admin: 'PRB admin',
  prb_user: 'PRB user',
  vle_operator: 'VLE operator',
};

/**
 * The word of a role. A role that is not in the list (a new role of the admin group) shows its
 * code, and onUnknown is called: every page, /sign-out too, still works.
 */
export function roleLabel(role: string, onUnknown?: () => void): string {
  if (Object.hasOwn(ROLE_LABELS, role)) return ROLE_LABELS[role] as string;
  onUnknown?.();
  return role;
}

/** 'bn' when the text has a character of the Bengali block (U+0980 to U+09FF). */
export function langOf(text: string): 'bn' | undefined {
  return /[ঀ-৿]/u.test(text) ? 'bn' : undefined;
}

/** The first page after the sign-in. */
export function firstPath(me: MeLike & { passwordMustChange: boolean }, returnTo: string): string {
  if (me.passwordMustChange) return '/account/password';
  if (returnTo !== '/') return returnTo;
  const [first] = consoleNavigation(me, BUILT_FUNCTIONS);
  if (first === undefined) return '/';
  return CONSOLE_FUNCTIONS.find((f) => f.key === first)?.href ?? '/';
}
