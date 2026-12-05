import type { Metadata } from 'next';
import type { ReactNode } from 'react';

// Each page is made for each request, so that Next.js puts the nonce of the
// Content-Security-Policy (proxy.ts) on its scripts.
export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'WBPRB Recruitment Portal',
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
