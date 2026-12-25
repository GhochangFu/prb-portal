// The texts of the console. The console is English only (owner answer 9), so the texts are
// constants here and not keys of en.json, which must each have a Bengali value (decision D8).

/**
 * The functions of the console (design §11.2, and R1-68 "Held applications" of design §7 and owner
 * answer OQ10), in the order of the side navigation. R1-105: the 2 functions of the contact changes.
 * R1-107: the master data.
 */
export const CONSOLE_FUNCTIONS = [
  { key: 'dashboard', label: 'Dashboard', href: '/dashboard' },
  { key: 'drives', label: 'Drive configuration', href: '/drives' },
  { key: 'seats', label: 'Seat matrix', href: '/seat-matrix' },
  { key: 'helpdesk', label: 'Helpdesk search', href: '/helpdesk' },
  { key: 'payments', label: 'Payment reconciliation', href: '/payments' },
  { key: 'duplicates', label: 'Duplicate check', href: '/duplicates' },
  { key: 'holds', label: 'Held applications', href: '/holds' },
  { key: 'contact-changes', label: 'Contact changes', href: '/contact-changes' },
  {
    key: 'contact-requests',
    label: 'Contact change requests',
    href: '/contact-changes/requests',
  },
  { key: 'messages', label: 'Messages', href: '/messages' },
  { key: 'templates', label: 'Templates', href: '/templates' },
  { key: 'masters', label: 'Master data', href: '/master-data' },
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
 * is not one of the functions throws (legacy §5.3).
 */
export function consoleFunctionKeys(items: readonly string[]): ConsoleFunctionKey[] {
  return items.map((item) => {
    const found = CONSOLE_FUNCTIONS.find((f) => f.key === item);
    if (found === undefined) throw new Error(`Unknown console function: ${item}`);
    return found.key;
  });
}
