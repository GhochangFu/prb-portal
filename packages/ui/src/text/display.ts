// Display settings: the colour theme and the text size (proposal P6, decision D4).
// The state is in 2 session cookies with closed lists of values. The server renders it.
import { safePath } from './paths.js';

export type Theme = 'light' | 'dark' | 'contrast';
export type TextSize = 90 | 100 | 120;

export const THEMES: readonly Theme[] = ['light', 'dark', 'contrast'];
export const TEXT_SIZES: readonly TextSize[] = [90, 100, 120];

export const THEME_COOKIE = 'prb_theme';
export const TEXT_SIZE_COOKIE = 'prb_text_size';

export interface DisplaySettings {
  theme: Theme;
  textSize: TextSize;
}

function toTheme(value: string | null | undefined): Theme | undefined {
  return THEMES.find((theme) => theme === value);
}

/** Only the exact texts `90`, `100` and `120` are text sizes. */
function toTextSize(value: string | null | undefined): TextSize | undefined {
  return TEXT_SIZES.find((size) => String(size) === value);
}

/** The settings of the cookies; a value outside the closed lists gives the default. Never throws. */
export function parseDisplaySettings(
  cookies: Readonly<Record<string, string | undefined>>,
): DisplaySettings {
  return {
    theme: toTheme(cookies[THEME_COOKIE]) ?? 'light',
    textSize: toTextSize(cookies[TEXT_SIZE_COOKIE]) ?? 100,
  };
}

/** The attributes of the root `html` element; none for the defaults `light` and `100`. */
export function htmlDisplayAttributes(d: DisplaySettings): {
  'data-theme'?: 'dark' | 'contrast';
  'data-text-size'?: '90' | '120';
} {
  return {
    ...(d.theme === 'light' ? {} : { 'data-theme': d.theme }),
    ...(d.textSize === 100 ? {} : { 'data-text-size': d.textSize === 90 ? '90' : '120' }),
  };
}

/** With no `maxAge` (in seconds) it is a session cookie. */
export function cookieLine(name: string, value: string, secure: boolean, maxAge?: number): string {
  // Written by hand, so that `SameSite=Lax` has this exact case.
  const age = maxAge === undefined ? '' : `; Max-Age=${String(maxAge)}`;
  return `${name}=${value}; Path=/; HttpOnly; SameSite=Lax${secure ? '; Secure' : ''}${age}`;
}

/** The answer to `POST /display`: where to go back (on this site only) and the cookies to set. */
export function resolveDisplayPost(
  fields: { theme?: string | null; size?: string | null; returnTo?: string | null },
  options: { secure: boolean },
): { location: string; setCookies: string[] } {
  const setCookies: string[] = [];
  const theme = toTheme(fields.theme);
  if (theme !== undefined) setCookies.push(cookieLine(THEME_COOKIE, theme, options.secure));
  const size = toTextSize(fields.size);
  if (size !== undefined) {
    setCookies.push(cookieLine(TEXT_SIZE_COOKIE, String(size), options.secure));
  }
  return { location: safePath(fields.returnTo), setCookies };
}
