// The path of proxy.ts for a session that a page found ended (a 401 of the admin group after the
// check of the proxy): the proxy clears the session cookie and gives 303 to the sign-in page with
// the notice. A page cannot set a cookie itself.
import { readReturnTo } from './return-to';

export const ENDED_PATH = '/sign-in/ended';

/** The path /sign-in/ended with the returnTo of the page. */
export function endedPath(returnTo: string): string {
  return `${ENDED_PATH}?returnTo=${encodeURIComponent(readReturnTo(returnTo))}`;
}
