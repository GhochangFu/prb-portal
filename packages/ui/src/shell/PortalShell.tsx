// The page frame of the portal: the banner (1 bar with the navigation and the display settings),
// one `main` (the target of the skip link) and the footer. No client directive: a server layout renders it.
import type { ReactElement, ReactNode } from 'react';
import type { DisplaySettings } from '../text/display.js';
import type { Lang } from '../text/i18n.js';
import type { SiteSettings } from '../text/site-settings.js';
import { PortalFooter } from './PortalFooter.js';
import { PortalHeader, type PortalUser } from './PortalHeader.js';
import type { GatedPage, PortalNavKey } from './routes.js';
import type { DisplayChange } from './UtilityBar.js';

export interface PortalShellProps {
  lang: Lang;
  /** The path (and query) of this page. */
  path: string;
  display: DisplaySettings;
  settings: SiteSettings;
  /** A calendar date, `YYYY-MM-DD`. */
  lastUpdated: string;
  /** The pages with an approved text, for the links of the footer. */
  publicPages?: readonly GatedPage[] | undefined;
  user?: PortalUser | undefined;
  currentNav?: PortalNavKey | undefined;
  /** `true` when this page is a part of `currentNav`, not its own page. Default `page`. */
  currentNavMatch?: 'page' | 'true' | undefined;
  flow?: boolean | undefined;
  /** Default true. false: no language links in the header (R1-151). */
  languages?: boolean | undefined;
  onDisplayChange?: ((change: DisplayChange) => void) | undefined;
  children: ReactNode;
}

export function PortalShell({
  lang,
  path,
  display,
  settings,
  lastUpdated,
  publicPages,
  user,
  currentNav,
  currentNavMatch,
  flow,
  languages,
  onDisplayChange,
  children,
}: PortalShellProps): ReactElement {
  return (
    <div className="rb-root rb-portal">
      <PortalHeader
        lang={lang}
        path={path}
        display={display}
        user={user}
        currentNav={currentNav}
        currentNavMatch={currentNavMatch}
        flow={flow}
        languages={languages}
        onDisplayChange={onDisplayChange}
      />
      <main id="main" className="rb-page" tabIndex={-1}>
        {children}
      </main>
      <PortalFooter
        lang={lang}
        settings={settings}
        lastUpdated={lastUpdated}
        publicPages={publicPages}
      />
    </div>
  );
}
