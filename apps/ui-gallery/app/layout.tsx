import '@prb/ui/styles.css';
import '@prb/ui/fonts.css';
import '@prb/ui/console.css';
import type { Metadata } from 'next';
import { headers } from 'next/headers';
import type { ReactNode } from 'react';

// Each page is made for each request, so that Next.js puts the nonce of the
// Content-Security-Policy (proxy.ts) on its scripts.
export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'WBPRB UI gallery',
};

const LANGS = ['en', 'bn'] as const;
const THEMES = ['light', 'dark', 'contrast'] as const;
const SIZES = ['90', '100', '120'] as const;

function pick<T extends string>(list: readonly T[], value: string | null, fallback: T): T {
  return list.find((item) => item === value) ?? fallback;
}

export default async function RootLayout({ children }: { children: ReactNode }) {
  // The proxy puts the path and the query of the request in x-prb-path.
  const path = (await headers()).get('x-prb-path') ?? '/';
  const query = new URL(path, 'http://gallery.invalid').searchParams;
  const lang = pick(LANGS, query.get('lang'), 'en');
  const theme = pick(THEMES, query.get('theme'), 'light');
  const size = pick(SIZES, query.get('size'), '100');
  return (
    <html
      lang={lang}
      data-theme={theme === 'light' ? undefined : theme}
      data-text-size={size === '100' ? undefined : size}
    >
      <body>{children}</body>
    </html>
  );
}
