import '@prb/ui/styles.css';
import '@prb/ui/fonts.css';
import { htmlDisplayAttributes, loadSiteSettings, PortalShell, t } from '@prb/ui';
import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import { requestShellContext } from '../lib/request-context';
import { currentNavOf } from '../lib/shell-context';

// Each page is made for each request, so that Next.js puts the nonce of the
// Content-Security-Policy (proxy.ts) on its scripts.
export const dynamic = 'force-dynamic';

// The date of the last change of the content (GIGW), in the footer.
const LAST_UPDATED = '2026-12-07';

export async function generateMetadata(): Promise<Metadata> {
  const { lang } = await requestShellContext();
  return { title: t(lang, 'home.title') };
}

// One root layout serves / and /bn (decision D6): the language comes from the path, and the theme
// and the text size come from the session cookies, so the first paint has them.
export default async function RootLayout({ children }: { children: ReactNode }) {
  const { lang, path, display } = await requestShellContext();
  return (
    <html lang={lang} {...htmlDisplayAttributes(display)}>
      <body>
        <PortalShell
          lang={lang}
          path={path}
          display={display}
          settings={loadSiteSettings()}
          lastUpdated={LAST_UPDATED}
          currentNav={currentNavOf(path)}
        >
          {children}
        </PortalShell>
      </body>
    </html>
  );
}
