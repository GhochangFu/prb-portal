'use client';
// The banner of the portal (R1-58, revamp §6.1): the skip link, then the brand, the main
// navigation, the display settings (text size and colour theme), the language links, the account
// block and Log out (or Sign up and Log in). The DOM has 1 copy of each control: the CSS shows
// them in 2 rows (full bar: a navy row and the orange menu bar, R1-96) or in the menu panel (menu
// mode).
// A registration or sign-in step (`flow`) has no navigation and no account block (ux §7); its
// display settings are behind the display toggle in menu mode (plan P6). The component keeps the
// open state of the menu; Escape closes it and puts the focus on the toggle. Before hydration the
// panel has no `data-open` (the CSS shows it) and the toggle is hidden: the menu works with no
// JavaScript.
import { type ReactElement, useEffect, useId, useRef, useState } from 'react';
import { Button } from '../primitives/Button.js';
import { Identifier } from '../primitives/Identifier.js';
import type { DisplaySettings } from '../text/display.js';
import { type Lang, type MessageKey, t } from '../text/i18n.js';
import { languageHref } from '../text/paths.js';
import { MenuButton } from './MenuButton.js';
import { PORTAL_ROUTES, type PortalNavKey } from './routes.js';
import { type DisplayChange, SIZES, THEME_BUTTONS, useDisplayChoice } from './displayChoice.js';
import { useHydrated } from './useHydrated.js';

export interface PortalUser {
  name: string;
  registrationNo: string;
}

export interface PortalHeaderProps {
  lang: Lang;
  /** The path (and query) of this page: the value of `returnTo` and of the language links. */
  path: string;
  display: DisplaySettings;
  user?: PortalUser | undefined;
  currentNav?: PortalNavKey | undefined;
  /** `true` when this page is a part of `currentNav`, not its own page. Default `page`. */
  currentNavMatch?: 'page' | 'true' | undefined;
  flow?: boolean | undefined;
  /** Default true. false: no language links (the portal hides Bengali, R1-151). */
  languages?: boolean | undefined;
  /** Default '/display'. */
  displayAction?: string | undefined;
  onDisplayChange?: ((change: DisplayChange) => void) | undefined;
}

const SIGNED_OUT_NAV: readonly PortalNavKey[] = ['home', 'adverts', 'how', 'faq'];
const SIGNED_IN_NAV: readonly PortalNavKey[] = [
  'dashboard',
  'adverts',
  'how',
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
      <span className="rb-brand-text">
        <span className="rb-brand-name">{t(lang, 'shell.board')}</span>
        <span className="rb-brand-name-bn rb-brand-sub" lang={other}>
          {t(other, 'shell.board')}
        </span>
      </span>
    </a>
  );
}

export function PortalHeader({
  lang,
  path,
  display,
  user,
  currentNav,
  currentNavMatch = 'page',
  flow = false,
  languages = true,
  displayAction = '/display',
  onDisplayChange,
}: PortalHeaderProps): ReactElement {
  const panelId = useId();
  const [current, choose] = useDisplayChoice(display, onDisplayChange);
  const [open, setOpen] = useState(false);
  const hydrated = useHydrated();
  const toggleRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return undefined;
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key !== 'Escape' || event.defaultPrevented) return;
      // Only an Escape from the panel or its toggle (another part of the page can use Escape).
      const focus = document.activeElement;
      const panel = document.getElementById(panelId);
      if (focus === null || !(panel?.contains(focus) === true || toggleRef.current === focus)) {
        return;
      }
      setOpen(false);
      toggleRef.current?.focus();
    };
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [open, panelId]);
  // At the full-bar width the panel is part of the bar: an open menu closes (review of #73,
  // finding 3). The queries are those of portal.css (64em; 76.8em with A+).
  const fullBar = current.textSize === 120 ? '(width >= 76.8em)' : '(width >= 64em)';
  useEffect(() => {
    if (!open || typeof window.matchMedia !== 'function') return undefined;
    const query = window.matchMedia(fullBar);
    const onChange = (event: { matches: boolean }): void => {
      if (event.matches) setOpen(false);
    };
    query.addEventListener('change', onChange);
    return () => {
      query.removeEventListener('change', onChange);
    };
  }, [open, fullBar]);
  const toggle = (): void => {
    setOpen(!open);
  };

  const items = user === undefined ? SIGNED_OUT_NAV : SIGNED_IN_NAV;
  return (
    <header className="rb-banner">
      <a className="rb-skip" href="#main">
        {t(lang, 'shell.skip')}
      </a>
      <div className="rb-bar">
        <div className="rb-bar-in">
          <Brand lang={lang} />
          {flow ? (
            <button
              ref={toggleRef}
              type="button"
              className="rb-btn rb-btn-secondary rb-btn-sm rb-bar-toggle"
              aria-expanded={open}
              aria-controls={panelId}
              hidden={!hydrated}
              onClick={toggle}
            >
              {t(lang, 'shell.display')}
            </button>
          ) : (
            <MenuButton
              ref={toggleRef}
              lang={lang}
              controls={panelId}
              open={open}
              hidden={!hydrated}
              onToggle={toggle}
            />
          )}
          <div className="rb-bar-panel" id={panelId} data-open={hydrated ? open : undefined}>
            {flow ? null : (
              <nav className="rb-bar-nav" aria-label={t(lang, 'shell.navLabel')}>
                {items.map((key) => (
                  <a
                    key={key}
                    href={languageHref(PORTAL_ROUTES[key], lang)}
                    aria-current={currentNav === key ? currentNavMatch : undefined}
                  >
                    {t(lang, NAV_TEXT[key])}
                  </a>
                ))}
              </nav>
            )}
            <form className="rb-display" method="post" action={displayAction}>
              <input type="hidden" name="returnTo" value={path} />
              <span className="rb-bar-set" role="group" aria-label={t(lang, 'shell.textSize')}>
                {SIZES.map((size) => (
                  <button
                    key={size.value}
                    type="submit"
                    name="size"
                    value={size.value}
                    aria-pressed={current.textSize === size.value}
                    // WCAG 2.5.3: the name starts with the visible text (A-, A, A+).
                    aria-label={`${t(lang, size.text)} ${t(lang, size.label)}`}
                    onClick={(event) => {
                      choose(event, { textSize: size.value });
                    }}
                  >
                    {t(lang, size.text)}
                  </button>
                ))}
              </span>
              <span
                className="rb-bar-set rb-bar-theme"
                role="group"
                aria-label={t(lang, 'shell.theme')}
              >
                {THEME_BUTTONS.map((button) => (
                  <button
                    key={button.value}
                    type="submit"
                    name="theme"
                    value={button.value}
                    aria-pressed={current.theme === button.value}
                    title={t(lang, button.text)}
                    onClick={(event) => {
                      choose(event, { theme: button.value });
                    }}
                  >
                    <span className={`rb-swatch rb-swatch-${button.value}`} aria-hidden="true" />
                    <span className="rb-bar-set-text">{t(lang, button.text)}</span>
                  </button>
                ))}
              </span>
            </form>
            {languages ? (
              <span
                className="rb-bar-set rb-bar-lang"
                role="group"
                aria-label={t(lang, 'shell.language')}
              >
                <a
                  href={languageHref(path, 'en')}
                  lang="en"
                  hrefLang="en"
                  aria-current={lang === 'en' ? 'true' : undefined}
                >
                  {t(lang, 'shell.languageEnglish')}
                </a>
                <a
                  href={languageHref(path, 'bn')}
                  lang="bn"
                  hrefLang="bn"
                  className="rb-lang-bn"
                  aria-current={lang === 'bn' ? 'true' : undefined}
                >
                  {t(lang, 'shell.languageBengali')}
                </a>
              </span>
            ) : null}
            {flow ? null : (
              <div className="rb-bar-user">
                {user === undefined ? (
                  <Button
                    variant="secondary"
                    size="sm"
                    href={languageHref(PORTAL_ROUTES.signUp, lang)}
                  >
                    {t(lang, 'shell.signUp')}
                  </Button>
                ) : (
                  <>
                    <div className="rb-header-user-name" title={user.name}>
                      {user.name}
                    </div>
                    <div className="rb-header-user-id">
                      {t(lang, 'shell.regNo')} <Identifier>{user.registrationNo}</Identifier>
                    </div>
                  </>
                )}
              </div>
            )}
          </div>
          {flow ? null : (
            <div className="rb-bar-account">
              {user === undefined ? (
                <Button
                  variant="secondary"
                  size="sm"
                  href={languageHref(PORTAL_ROUTES.logIn, lang)}
                >
                  {t(lang, 'shell.logIn')}
                </Button>
              ) : (
                <Button
                  variant="secondary"
                  size="sm"
                  href={languageHref(PORTAL_ROUTES.logOut, lang)}
                >
                  {t(lang, 'shell.logOut')}
                </Button>
              )}
            </div>
          )}
        </div>
      </div>
    </header>
  );
}
