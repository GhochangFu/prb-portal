import '@prb/ui/styles.css';
import '@prb/ui/fonts.css';
import { ConsoleShell, htmlDisplayAttributes } from '@prb/ui';
import type { Metadata } from 'next';
import { cookies, headers } from 'next/headers';
import type { ReactNode } from 'react';
import { readShellContext } from '../lib/shell-context';

// Each page is made for each request, so that Next.js puts the nonce of the
// Content-Security-Policy (proxy.ts) on its scripts.
export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'WBPRB Admin Console',
};

// The console shell in the signed-out form: no staff, no drives and no functions. R1-07 and
// R1-24 give them after the server checks the login and the role. English only (owner answer 9).
export default async function RootLayout({ children }: { children: ReactNode }) {
  const requestHeaders = await headers();
  const requestCookies = await cookies();
  const { path, display } = readShellContext(
    (name) => requestHeaders.get(name),
    (name) => requestCookies.get(name)?.value,
  );
  return (
    <html lang="en" {...htmlDisplayAttributes(display)}>
      <body>
        <ConsoleShell path={path} display={display}>
          {children}
        </ConsoleShell>
      </body>
    </html>
  );
}
