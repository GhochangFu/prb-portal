// The paths of the account pages (R1-44). No browser and no CDN keeps their answers (design §7:
// shared computers; TC-R1-44-77). No import: proxy.ts uses this file and must not load @prb/ui.

const ACCOUNT_PAGES: ReadonlySet<string> = new Set([
  '/sign-up',
  '/sign-up/done',
  '/log-in',
  '/log-out',
  '/reset-password',
  '/account/change-mobile',
  '/account/change-email',
]);

/** True for /sign-up, /sign-up/done, /log-in, /log-out, /reset-password, /account/change-mobile,
 *  /account/change-email and the same paths under /bn. */
export function isAccountPath(pathname: string): boolean {
  const rest = pathname.startsWith('/bn/') ? pathname.slice('/bn'.length) : pathname;
  return ACCOUNT_PAGES.has(rest);
}
