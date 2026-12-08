// The language, the path and the display settings of a request, for the root layout. The path
// comes from the header `x-prb-path` that proxy.ts sets (decision D6); the display settings come
// from 2 session cookies (proposal P6). Each value from the browser goes through a closed check.
import {
  type DisplaySettings,
  type Lang,
  langOfPath,
  parseDisplaySettings,
  safePath,
  TEXT_SIZE_COOKIE,
  THEME_COOKIE,
} from '@prb/ui';

export interface ShellContext {
  lang: Lang;
  path: string;
  display: DisplaySettings;
}

export function readShellContext(
  header: (name: string) => string | null,
  cookie: (name: string) => string | undefined,
): ShellContext {
  const path = safePath(header('x-prb-path'));
  return {
    lang: langOfPath(path),
    path,
    display: parseDisplaySettings({
      [THEME_COOKIE]: cookie(THEME_COOKIE),
      [TEXT_SIZE_COOKIE]: cookie(TEXT_SIZE_COOKIE),
    }),
  };
}
