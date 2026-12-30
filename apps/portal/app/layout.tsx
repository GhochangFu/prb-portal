import '@prb/ui/styles.css';
import '@prb/ui/fonts.css';
import { htmlDisplayAttributes, loadSiteSettings, PortalShell, t } from '@prb/ui';
import type { Metadata } from 'next';
import { cookies } from 'next/headers';
import type { ReactNode } from 'react';
import { homeSessionUser, loadSessionUser } from '../lib/account-api.server';
import { isFlowPath } from '../lib/account-paths';
import { SESSION_COOKIE } from '../lib/candidate-api.server';
import { committedTexts, lastUpdatedOf, publicPages } from '../lib/page-texts';
import { bengaliShown, showDrafts } from '../lib/portal-env';
import { requestShellContext } from '../lib/request-context';
import { currentNavMatchOf, currentNavOf, isAdvertPath, isGuidePath } from '../lib/shell-context';

// Each page is made for each request, so that Next.js puts the nonce of the
// Content-Security-Policy (proxy.ts) on its scripts.
export const dynamic = 'force-dynamic';

// The date of the last change of the content (GIGW), in the footer. A help or policy page has the
// approval date of its text (R1-104).
const LAST_UPDATED = '2026-12-24';

export async function generateMetadata(): Promise<Metadata> {
  const { lang } = await requestShellContext();
  return { title: t(lang, 'home.title') };
}

// One root layout serves / and /bn (decision D6): the language comes from the path, and the theme
// and the text size come from the session cookies, so the first paint has them.
export default async function RootLayout({ children }: { children: ReactNode }) {
  const { lang, path, display } = await requestShellContext();
  // The sign-up, log-in and reset pages have only the brand in the header (planner decision P3),
  // so they need no user. Each other page shows the user of the session cookie (decision P2):
  // with no cookie, 401 or an error of C, the header has no user and the page still shows.
  // The home page, the page of an advertisement and its guide wait 2 s or less for the user and share the
  // request with the header (R1-97 D-9, R1-103).
  const flow = isFlowPath(path);
  const isPublic = currentNavOf(path) === 'home' || isAdvertPath(path) || isGuidePath(path);
  const loadUser = isPublic ? homeSessionUser : loadSessionUser;
  const user = flow ? undefined : await loadUser((await cookies()).get(SESSION_COOKIE)?.value);
  const drafts = showDrafts();
  return (
    <html lang={lang} {...htmlDisplayAttributes(display)}>
      <body>
        <PortalShell
          lang={lang}
          path={path}
          display={display}
          settings={loadSiteSettings()}
          lastUpdated={lastUpdatedOf(path, committedTexts(), drafts, LAST_UPDATED)}
          publicPages={publicPages(committedTexts(), drafts)}
          user={user}
          flow={flow}
          languages={bengaliShown()}
          currentNav={currentNavOf(path)}
          currentNavMatch={currentNavMatchOf(path)}
        >
          {children}
        </PortalShell>
      </body>
    </html>
  );
}
