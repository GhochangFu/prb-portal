'use client';
// The banner of the portal: the utility bar (from the host), the Board header with the brand, the
// account block and the phone menu button, then the main navigation. The component keeps the open
// state of the phone menu; Escape closes it and puts the focus on the Menu button.
// A registration or sign-in step (`flow`) has only the brand (ux §7).
import { type ReactElement, type ReactNode, useEffect, useId, useRef, useState } from 'react';
import { Button } from '../primitives/Button.js';
import { Identifier } from '../primitives/Identifier.js';
import { type Lang, type MessageKey, t } from '../text/i18n.js';
import { languageHref } from '../text/paths.js';
import { MenuButton } from './MenuButton.js';
import { PORTAL_ROUTES, type PortalNavKey } from './routes.js';
import { useHydrated } from './useHydrated.js';

export interface PortalUser {
  name: string;
  registrationNo: string;
}

export interface PortalHeaderProps {
  lang: Lang;
  user?: PortalUser | undefined;
  currentNav?: PortalNavKey | undefined;
  flow?: boolean | undefined;
  /** The utility bar; it comes first in the banner. */
  utility?: ReactNode | undefined;
}

const SIGNED_OUT_NAV: readonly PortalNavKey[] = ['home', 'adverts', 'how', 'faq'];
const SIGNED_IN_NAV: readonly PortalNavKey[] = [
  'dashboard',
  'adverts',
  'applications',
  'admit',
  'profile',
];

const NAV_TEXT: Readonly<Record<PortalNavKey, MessageKey>> = {
  home: 'nav.home',
  adverts: 'nav.adverts',
  how: 'nav.how',
  faq: 'nav.faq',
  dashboard: 'nav.dashboard',
  applications: 'nav.applications',
  admit: 'nav.admit',
  profile: 'nav.profile',
};

/** The logo and the name of the Board, with the name in the other language below it. */
function Brand({ lang }: { lang: Lang }): ReactElement {
  const other: Lang = lang === 'en' ? 'bn' : 'en';
  return (
    <a className="rb-brand" href={languageHref(PORTAL_ROUTES.home, lang)}>
      <span className="rb-logo-plate">
        {/* The alt text is empty: the name beside the logo is the text of the link. */}
        <img className="rb-logo" src="/logo/wbprb-logo.png" alt="" width={51} height={48} />
      </span>
      <span>
        <span className="rb-brand-name">{t(lang, 'shell.board')}</span>
        <span className="rb-brand-name-bn rb-brand-sub" lang={other}>
          {t(other, 'shell.board')}
        </span>
      </span>
    </a>
  );
}

function Account({ lang, user }: { lang: Lang; user: PortalUser | undefined }): ReactElement {
  if (user === undefined) {
    return (
      <div className="rb-header-user">
        <Button variant="secondary" size="sm" href={languageHref(PORTAL_ROUTES.logIn, lang)}>
          {t(lang, 'shell.logIn')}
        </Button>
        <Button variant="secondary" size="sm" href={languageHref(PORTAL_ROUTES.signUp, lang)}>
          {t(lang, 'shell.signUp')}
        </Button>
      </div>
    );
  }
  return (
    <div className="rb-header-user">
      <div>
        <div className="rb-header-user-name">{user.name}</div>
        <div className="rb-header-user-id">
          {t(lang, 'shell.regNo')} <Identifier>{user.registrationNo}</Identifier>
        </div>
      </div>
      <Button variant="secondary" size="sm" href={languageHref(PORTAL_ROUTES.logOut, lang)}>
        {t(lang, 'shell.logOut')}
      </Button>
    </div>
  );
}

export function PortalHeader({
  lang,
  user,
  currentNav,
  flow = false,
  utility,
}: PortalHeaderProps): ReactElement {
  const navId = useId();
  const [open, setOpen] = useState(false);
  const hydrated = useHydrated();
  const menuButton = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return undefined;
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key !== 'Escape') return;
      setOpen(false);
      menuButton.current?.focus();
    };
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  const items = user === undefined ? SIGNED_OUT_NAV : SIGNED_IN_NAV;
  return (
    <>
      <header className="rb-banner">
        {utility}
        <div className="rb-header">
          <div className="rb-header-in">
            <Brand lang={lang} />
            {flow ? null : (
              <>
                <Account lang={lang} user={user} />
                <MenuButton
                  ref={menuButton}
                  lang={lang}
                  controls={navId}
                  open={open}
                  hidden={!hydrated}
                  onToggle={() => {
                    setOpen(!open);
                  }}
                />
              </>
            )}
          </div>
        </div>
      </header>
      {flow ? null : (
        <nav
          className="rb-nav"
          id={navId}
          aria-label={t(lang, 'shell.navLabel')}
          data-open={hydrated ? open : undefined}
        >
          <div className="rb-nav-in">
            {items.map((key) => (
              <a
                key={key}
                href={languageHref(PORTAL_ROUTES[key], lang)}
                aria-current={currentNav === key ? 'page' : undefined}
              >
                {t(lang, NAV_TEXT[key])}
              </a>
            ))}
          </div>
        </nav>
      )}
    </>
  );
}
