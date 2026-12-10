// The query returnTo of /sign-in: the page after the sign-in. Only a path of the console.
import { safePath } from '@prb/ui';

export const RETURN_TO_MAX = 2048;

/**
 * The value when it is a path of the console (safePath of @prb/ui: no open redirect), not longer
 * than RETURN_TO_MAX, and not a page of the sign-in, the sign-out or a status page. If not, `/`.
 */
export function readReturnTo(value: string | null | undefined): string {
  const path = safePath(value);
  if (path.length > RETURN_TO_MAX) return '/';
  const pathname = path.split(/[?#]/, 1)[0] as string;
  if (pathname === '/sign-out' || path.startsWith('/sign-in') || path.startsWith('/view/')) {
    return '/';
  }
  return path;
}
