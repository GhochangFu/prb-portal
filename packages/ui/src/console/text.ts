// The texts of the console. The console is English only (owner answer 9), so the texts are
// constants here and not keys of en.json, which must each have a Bengali value (decision D8).

/**
 * The functions of the console (design §11.2), in the order of the side menu. R1-161: the order is
 * the order of the groups, and each function has a group and an icon. `payments` and `templates`
 * have no page yet: the app gives no such key, so the menu does not show them.
 */
export const CONSOLE_FUNCTIONS = [
  {
    key: 'dashboard',
    label: 'Dashboard',
    href: '/dashboard',
    group: 'overview',
    icon: 'dashboard',
  },
  {
    key: 'drives',
    label: 'Drive configuration',
    href: '/drives',
    group: 'recruitment',
    icon: 'sliders',
  },
  { key: 'seats', label: 'Seat matrix', href: '/seat-matrix', group: 'recruitment', icon: 'grid' },
  {
    key: 'masters',
    label: 'Master data',
    href: '/master-data',
    group: 'recruitment',
    icon: 'database',
  },
  {
    key: 'helpdesk',
    label: 'Helpdesk search',
    href: '/helpdesk',
    group: 'applications',
    icon: 'search',
  },
  {
    key: 'duplicates',
    label: 'Duplicate check',
    href: '/duplicates',
    group: 'applications',
    icon: 'copy',
  },
  {
    key: 'holds',
    label: 'Held applications',
    href: '/holds',
    group: 'applications',
    icon: 'pause',
  },
  {
    key: 'payments',
    label: 'Payment reconciliation',
    href: '/payments',
    group: 'applications',
    icon: 'card',
  },
  {
    key: 'contact-changes',
    label: 'Contact changes',
    href: '/contact-changes',
    group: 'contact',
    icon: 'phone',
  },
  {
    key: 'contact-requests',
    label: 'Contact change requests',
    href: '/contact-changes/requests',
    group: 'contact',
    icon: 'inbox',
  },
  { key: 'messages', label: 'Messages', href: '/messages', group: 'contact', icon: 'mail' },
  { key: 'templates', label: 'Templates', href: '/templates', group: 'contact', icon: 'file' },
  { key: 'staff', label: 'Staff accounts', href: '/staff', group: 'administration', icon: 'users' },
  { key: 'audit', label: 'Audit log', href: '/audit-log', group: 'administration', icon: 'log' },
] as const;

/** The groups of the side menu and of the coloured bar, in their order (R1-161). */
export const CONSOLE_GROUPS = [
  { key: 'overview', label: 'Overview' },
  { key: 'recruitment', label: 'Recruitment' },
  { key: 'applications', label: 'Applications' },
  { key: 'contact', label: 'Candidate contact' },
  { key: 'administration', label: 'Administration' },
] as const;

export type ConsoleFunction = (typeof CONSOLE_FUNCTIONS)[number];
export type ConsoleFunctionKey = ConsoleFunction['key'];

export const CONSOLE_TEXT = {
  appName: 'Admin console',
  drive: 'Drive',
  signOut: 'Sign out',
  signOutHref: '/sign-out',
  homeHref: '/',
  navLabel: 'Console',
  groupsLabel: 'Menu groups',
  trailLabel: 'Breadcrumb',
  menu: 'Menu',
  menuClose: 'Close the menu',
  menuFull: 'Show the full menu',
  menuSmall: 'Make the menu small',
  displaySettings: 'Display settings',
  sideNote: 'You see only the functions of your role.',
  footerName: 'West Bengal Police Recruitment Board: admin console',
  footerSignedIn: 'Every action is written to the audit log',
  footerSignedOut: 'For staff of the Board only',
  today: 'today',
  filters: 'Filters',
  filtersInUse: (count: number) => `${String(count)} in use`,
} as const;

/**
 * The function keys of a list from the host, in the given order. The list is closed: a key that
 * is not one of the functions throws (legacy §5.3).
 */
export function consoleFunctionKeys(items: readonly string[]): ConsoleFunctionKey[] {
  return items.map((item) => {
    const found = CONSOLE_FUNCTIONS.find((f) => f.key === item);
    if (found === undefined) throw new Error(`Unknown console function: ${item}`);
    return found.key;
  });
}

/** A group with the functions that the staff member can use. */
export interface ConsoleGroup {
  key: string;
  label: string;
  functions: readonly ConsoleFunction[];
}

/** The groups with 1 function or more of the list: a group with none has no title (R1-161). */
export function consoleGroups(items: readonly ConsoleFunctionKey[]): ConsoleGroup[] {
  return CONSOLE_GROUPS.map((group) => ({
    ...group,
    functions: CONSOLE_FUNCTIONS.filter((f) => f.group === group.key && items.includes(f.key)),
  })).filter((group) => group.functions.length > 0);
}

/**
 * The function whose page holds the path: the path of the function, or a path below it. The longest
 * path wins: /contact-changes/requests/1 is a page of the requests, not of the contact changes.
 */
export function consoleFunctionOf(path: string): ConsoleFunction | undefined {
  const pathname = path.split(/[?#]/, 1)[0] ?? '';
  return CONSOLE_FUNCTIONS.filter(
    (f) => pathname === f.href || pathname.startsWith(`${f.href}/`),
  ).toSorted((a, b) => b.href.length - a.href.length)[0];
}
