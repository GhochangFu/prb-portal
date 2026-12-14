// The page frame of the portal: the banner with the utility bar, the main navigation, one `main`
// (the target of the skip link) and the footer. No client directive: a server layout renders it.
import type { ReactElement, ReactNode } from 'react';
import type { DisplaySettings } from '../text/display.js';
import type { Lang } from '../text/i18n.js';
import type { SiteSettings } from '../text/site-settings.js';
import { PortalFooter } from './PortalFooter.js';
import { PortalHeader, type PortalUser } from './PortalHeader.js';
import type { PortalNavKey } from './routes.js';
import { type DisplayChange, UtilityBar } from './UtilityBar.js';

export interface PortalShellProps {
  lang: Lang;
  /** The path (and query) of this page. */
  path: string;
  display: DisplaySettings;
  settings: SiteSettings;
  /** A calendar date, `YYYY-MM-DD`. */
  lastUpdated: string;
  user?: PortalUser | undefined;
  currentNav?: PortalNavKey | undefined;
  flow?: boolean | undefined;
  onDisplayChange?: ((change: DisplayChange) => void) | undefined;
  children: ReactNode;
}

export function PortalShell({
  lang,
  path,
  display,
  settings,
  lastUpdated,
  user,
  currentNav,
  flow,
  onDisplayChange,
  children,
}: PortalShellProps): ReactElement {
  return (
    <div className="rb-root rb-portal">
      <PortalHeader
        lang={lang}
        user={user}
        currentNav={currentNav}
        flow={flow}
        utility={
          <UtilityBar
            lang={lang}
            path={path}
            theme={display.theme}
            textSize={display.textSize}
            onDisplayChange={onDisplayChange}
          />
        }
      />
      <main id="main" className="rb-page" tabIndex={-1}>
        {children}
      </main>
      <PortalFooter lang={lang} settings={settings} lastUpdated={lastUpdated} />
    </div>
  );
}
