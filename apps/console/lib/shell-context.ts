// The values of the console shell for one request: the path (from the header x-prb-path of
// proxy.ts), the display settings (from 2 session cookies) and the size of the side menu (R1-161, from
// 1 cookie). The console is English only
// (owner answer 9), so the context has no language.
import {
  type DisplaySettings,
  MENU_SIZE_COOKIE,
  type MenuSize,
  parseDisplaySettings,
  parseMenuSize,
  safePath,
  TEXT_SIZE_COOKIE,
  THEME_COOKIE,
} from '@prb/ui';

export interface ShellContext {
  path: string;
  display: DisplaySettings;
  /** Undefined: no choice, so the width of the screen decides. */
  menuSize: MenuSize | undefined;
}

export function readShellContext(
  header: (name: string) => string | null,
  cookie: (name: string) => string | undefined,
): ShellContext {
  return {
    path: safePath(header('x-prb-path')),
    display: parseDisplaySettings({
      [THEME_COOKIE]: cookie(THEME_COOKIE),
      [TEXT_SIZE_COOKIE]: cookie(TEXT_SIZE_COOKIE),
    }),
    menuSize: parseMenuSize(cookie(MENU_SIZE_COOKIE)),
  };
}
