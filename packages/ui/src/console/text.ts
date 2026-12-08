// The texts of the console. The console is English only (owner answer 9), so the texts are
// constants here and not keys of en.json, which must each have a Bengali value (decision D8).

/** The 9 functions of the console (design §11.2), in the order of the side navigation. */
export const CONSOLE_FUNCTIONS = [
  { key: 'dashboard', label: 'Dashboard', href: '/dashboard' },
  { key: 'drives', label: 'Drive configuration', href: '/drives' },
  { key: 'seats', label: 'Seat matrix', href: '/seat-matrix' },
  { key: 'helpdesk', label: 'Helpdesk search', href: '/helpdesk' },
  { key: 'payments', label: 'Payment reconciliation', href: '/payments' },
  { key: 'duplicates', label: 'Duplicate check', href: '/duplicates' },
  { key: 'templates', label: 'Templates', href: '/templates' },
  { key: 'staff', label: 'Staff accounts', href: '/staff' },
  { key: 'audit', label: 'Audit log', href: '/audit-log' },
] as const;

export type ConsoleFunctionKey = (typeof CONSOLE_FUNCTIONS)[number]['key'];

export const CONSOLE_TEXT = {
  appName: 'Admin console',
  drive: 'Drive',
  signOut: 'Sign out',
  signOutHref: '/sign-out',
  homeHref: '/',
  navLabel: 'Console',
  sideNote: 'You see only the functions of your role.',
  footerName: 'West Bengal Police Recruitment Board: admin console',
  footerSignedIn: 'Every action is written to the audit log',
  footerSignedOut: 'For staff of the Board only',
  today: 'today',
} as const;

/**
 * The function keys of a list from the host, in the given order. The list is closed: a key that
 * is not one of the 9 functions throws (legacy §5.3).
 */
export function consoleFunctionKeys(items: readonly string[]): ConsoleFunctionKey[] {
  return items.map((item) => {
    const found = CONSOLE_FUNCTIONS.find((f) => f.key === item);
    if (found === undefined) throw new Error(`Unknown console function: ${item}`);
    return found.key;
  });
}
