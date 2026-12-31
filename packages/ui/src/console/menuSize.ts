// The size of the side menu of the console (R1-161, owner answer Q3): full or a strip of icons. The
// choice is in 1 cookie with a closed list of values, so that the server renders the correct frame
// at once. With no choice the CSS takes the size from the width of the screen: the server does not
// know the width.
import { cookieLine } from '../text/display.js';
import { safePath } from '../text/paths.js';

export type MenuSize = 'full' | 'small';

export const MENU_SIZES: readonly MenuSize[] = ['full', 'small'];
export const MENU_SIZE_COOKIE = 'prb_console_menu';
/** The choice stays 1 year. */
const MENU_SIZE_AGE_SECONDS = 31_536_000;

/** Only the exact words of the list are a size; each other value counts as no choice. */
export function parseMenuSize(value: string | null | undefined): MenuSize | undefined {
  return MENU_SIZES.find((size) => size === value);
}

/** The answer to `POST /menu-size`: where to go back (on this site only) and the cookie to set. */
export function resolveMenuSizePost(
  fields: { size?: string | null; returnTo?: string | null },
  options: { secure: boolean },
): { location: string; setCookies: string[] } {
  const size = parseMenuSize(fields.size);
  return {
    location: safePath(fields.returnTo),
    setCookies:
      size === undefined
        ? []
        : [cookieLine(MENU_SIZE_COOKIE, size, options.secure, MENU_SIZE_AGE_SECONDS)],
  };
}
