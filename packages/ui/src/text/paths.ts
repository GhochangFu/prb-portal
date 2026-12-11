// Paths of the portal: the language is in the path (owner answer 14: Bengali pages at /bn/...).
import { t, type Lang } from './i18n.js';

/** A character that is not printable ASCII: a control character or U+007F and above. */
function hasNonPrintable(value: string): boolean {
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    if (code < 0x20 || code >= 0x7f) return true;
  }
  return false;
}

/**
 * The value when it is a path of this site: it starts with one `/`, the second character is not
 * `/`, and it has only printable ASCII and no `\`. If not, `/`. This stops an open redirect, and
 * the value can go into a Location header (a browser sends a non-ASCII path percent-encoded).
 */
export function safePath(value: string | null | undefined): string {
  if (typeof value !== 'string') return '/';
  if (!value.startsWith('/') || value.startsWith('//')) return '/';
  if (value.includes('\\') || hasNonPrintable(value)) return '/';
  return value;
}

/** `bn` for `/bn` and the paths under it; if not, `en`. */
export function langOfPath(path: string): Lang {
  const p = safePath(path);
  if (p === '/bn' || p.startsWith('/bn/') || p.startsWith('/bn?') || p.startsWith('/bn#')) {
    return 'bn';
  }
  return 'en';
}

/** The same page in the other language: `/profile` ⇄ `/bn/profile`. */
export function languageHref(path: string, target: Lang): string {
  const p = safePath(path);
  let rest = langOfPath(p) === 'bn' ? p.slice('/bn'.length) : p;
  // Now rest is '', a path, or a query or fragment only. Make it a path.
  if (!rest.startsWith('/')) rest = `/${rest}`;
  if (target === 'en') return safePath(rest);
  const bnPath =
    rest === '/' || rest.startsWith('/?') || rest.startsWith('/#')
      ? `/bn${rest.slice(1)}`
      : `/bn${rest}`;
  return safePath(bnPath);
}

/**
 * `<part> – <part> – WBPRB` (en dash, owner answer 11). With an error the title starts with the
 * error word of the language of the page (English when no language is given).
 */
export function pageTitle(
  parts: readonly string[],
  options: { app?: 'portal' | 'console'; error?: boolean; lang?: Lang } = {},
): string {
  const end = options.app === 'console' ? 'WBPRB admin console' : 'WBPRB';
  const title = [...parts, end].join(' – ');
  return options.error === true ? t(options.lang ?? 'en', 'title.error', { title }) : title;
}
