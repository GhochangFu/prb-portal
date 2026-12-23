// The paths of the account screens (R1-44) and the log-in URL with its return path and notice.
// The 1 list of the account pages: the layout (brand-only header) and the return path of the
// log-in use it. proxy.ts keeps its own copy of the paths (a test keeps the 2 lists equal).
import type { Lang } from '@prb/ui';

export const ACCOUNT_ROUTES = {
  signUp: '/sign-up',
  signUpDone: '/sign-up/done',
  logIn: '/log-in',
  logOut: '/log-out',
  resetPassword: '/reset-password',
  changeMobile: '/account/change-mobile',
  changeEmail: '/account/change-email',
  // R1-105: the public page of a contact change that a staff member opened.
  contactRequest: '/contact-request',
} as const;

const ACCOUNT_PAGES: ReadonlySet<string> = new Set(Object.values(ACCOUNT_ROUTES));

/** The pages that the log-in never returns to (no loop): each account page but the contact
 *  change pages. */
export const NO_RETURN_PAGES: readonly string[] = [
  ACCOUNT_ROUTES.logIn,
  ACCOUNT_ROUTES.logOut,
  ACCOUNT_ROUTES.signUp,
  ACCOUNT_ROUTES.resetPassword,
  ACCOUNT_ROUTES.contactRequest,
];

// The pages with only the brand in the header (planner decision P3, ux §7).
const FLOW_PAGES: ReadonlySet<string> = new Set([
  ACCOUNT_ROUTES.signUp,
  ACCOUNT_ROUTES.logIn,
  ACCOUNT_ROUTES.resetPassword,
  ACCOUNT_ROUTES.contactRequest,
]);

function pathnameOf(path: string): string {
  return path.split(/[?#]/, 1)[0] ?? '';
}

/** True for the 8 pages of ACCOUNT_ROUTES and the same paths under /bn. No browser and no CDN
 *  keeps their answers (design §7: shared computers; TC-R1-44-77). */
export function isAccountPath(pathname: string): boolean {
  const rest = pathname.startsWith('/bn/') ? pathname.slice('/bn'.length) : pathname;
  return ACCOUNT_PAGES.has(rest);
}

/** True for /sign-up, /log-in, /reset-password, /contact-request and the same under /bn (with or
 *  without a query). */
export function isFlowPath(path: string): boolean {
  const pathname = pathnameOf(path);
  const rest = pathname.startsWith('/bn/') ? pathname.slice('/bn'.length) : pathname;
  return FLOW_PAGES.has(rest);
}

export type LogInNotice = 'logged-out' | 'session-ended';

/** The notice of the log-in page from the query (planner decision P7): a closed list. */
export function parseNotice(value: string | string[] | undefined): LogInNotice | undefined {
  return value === 'logged-out' || value === 'session-ended' ? value : undefined;
}

/** /log-in or /bn/log-in, with returnTo (encoded) and notice when given. */
export function logInHrefFor(
  lang: Lang,
  options: { returnTo?: string; notice?: LogInNotice } = {},
): string {
  const base = lang === 'bn' ? `/bn${ACCOUNT_ROUTES.logIn}` : ACCOUNT_ROUTES.logIn;
  const query = new URLSearchParams();
  if (options.returnTo !== undefined) query.set('returnTo', options.returnTo);
  if (options.notice !== undefined) query.set('notice', options.notice);
  const text = query.toString();
  return text === '' ? base : `${base}?${text}`;
}
