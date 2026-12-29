// The language, the path and the display settings of a request, for the root layout. The path
// comes from the header `x-prb-path` that proxy.ts sets (decision D6); the display settings come
// from 2 session cookies (proposal P6). Each value from the browser goes through a closed check.
import {
  type DisplaySettings,
  type Lang,
  type PortalNavKey,
  langOfPath,
  parseDisplaySettings,
  PORTAL_ROUTES,
  safePath,
  TEXT_SIZE_COOKIE,
  THEME_COOKIE,
} from '@prb/ui';
import { EDIT_STEP, SUBMITTED_STEP } from './drive-paths';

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

/** The application page of a drive (`/drives/<code>/apply`), in each language. */
const APPLY_PATH = /^(?:\/bn)?\/drives\/[^/]+\/apply$/;

/** The public page of 1 advertisement (`/drives/<code>`, R1-103), in each language. */
const ADVERT_PATH = /^(?:\/bn)?\/drives\/[^/]+$/;

/** The guide "How to apply" of a drive (`/drives/<code>/how-to-apply`, R1-144), in each language. */
const GUIDE_PATH = /^(?:\/bn)?\/drives\/[^/]+\/how-to-apply$/;

function pathnameOf(path: string): string {
  return path.split(/[?#]/, 1)[0] ?? '';
}

/** True on the public page of 1 advertisement (R1-103). */
export function isAdvertPath(path: string): boolean {
  return ADVERT_PATH.test(pathnameOf(path));
}

/** True on the guide "How to apply" of a drive (R1-144). */
export function isGuidePath(path: string): boolean {
  return GUIDE_PATH.test(pathnameOf(path));
}

/**
 * The marked item of the main menu, in each language: `home` on the home page; `applications`
 * (R1-23 P9), `dashboard`, `adverts` (R1-62 P9), `admit` (R1-62, owner answer OQ3 (b)) and
 * `profile` (R1-96) on their own page. The page of 1 advertisement (R1-103), its guide (R1-144) and the application page
 * of a drive are a part of `adverts`, and its submitted page and the edit page of a submitted
 * application are a part of `applications` (R1-96, the approved sample). Only the path decides: `/apply` with no section is `adverts`, also
 * when the application is submitted. No item elsewhere.
 */
export function currentNavOf(path: string): PortalNavKey | undefined {
  const pathname = pathnameOf(path);
  if (pathname === '/' || pathname === '/bn') return 'home';
  for (const key of ['applications', 'dashboard', 'adverts', 'admit', 'profile'] as const) {
    const route = PORTAL_ROUTES[key];
    if (pathname === route || pathname === `/bn${route}`) return key;
  }
  if (ADVERT_PATH.test(pathname) || GUIDE_PATH.test(pathname)) return 'adverts';
  if (!APPLY_PATH.test(pathname)) return undefined;
  const section = new URL(path, 'http://localhost').searchParams.get('section');
  return section === SUBMITTED_STEP || section === EDIT_STEP ? 'applications' : 'adverts';
}

/** `aria-current` of the marked item: `page` on its own page, `true` on a page that is a part. */
export function currentNavMatchOf(path: string): 'page' | 'true' {
  return APPLY_PATH.test(pathnameOf(path)) || isAdvertPath(path) || isGuidePath(path)
    ? 'true'
    : 'page';
}
