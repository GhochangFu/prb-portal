'use client';
// The page frame of the admin console (R1-161, owner answers of 2026-12-31): the dark header with
// the brand, the display settings, the staff member and "Sign out", the coloured bar with the
// groups, the side menu, one `main` and the footer. English only (owner answer 9).
// The side menu is full or small. The choice comes from a cookie (`menuSize`); with no choice the
// CSS takes the size from the width of the screen. On a phone the menu is a drawer. With no
// JavaScript the menu shows above the page, and each button is a form.
// Without `staff` it is the signed-out form: a card, no function and no drive (TC-R1-38-70).
// The shell decides no permission: it shows only the functions that it gets (TC-R1-38-69).
import { type ReactElement, type ReactNode, useEffect, useId, useRef, useState } from 'react';
import { Button } from '../primitives/Button.js';
import { Icon } from '../primitives/Icon.js';
import type { DisplayChange } from '../shell/displayChoice.js';
import { useHydrated } from '../shell/useHydrated.js';
import type { DisplaySettings } from '../text/display.js';
import { t } from '../text/i18n.js';
import { ConsoleSideNav } from './ConsoleSideNav.js';
import { DisplayMenu } from './DisplayMenu.js';
import { type ConsoleDrive, DriveSwitch } from './DriveSwitch.js';
import { GroupBar } from './GroupBar.js';
import type { MenuSize } from './menuSize.js';
import { ConsolePlaceContext } from './PageStrip.js';
import {
  CONSOLE_FUNCTIONS,
  CONSOLE_GROUPS,
  CONSOLE_TEXT,
  type ConsoleFunctionKey,
  consoleFunctionKeys,
  consoleGroups,
} from './text.js';

/** The width where the drawer ends: 48rem of console.css at the first text size. */
const PHONE_WIDTH = 768;

export interface ConsoleStaff {
  name: string;
  role: string;
  /** The language of the name when it is not English: a Bengali name gets `lang="bn"`. */
  nameLang?: 'bn' | undefined;
}

export interface ConsoleShellProps {
  /** The path (and query) of this page: the `returnTo` of the 2 forms of the frame. */
  path: string;
  display: DisplaySettings;
  /** The choice of the staff member. Not given: the CSS decides from the width of the screen. */
  menuSize?: MenuSize | undefined;
  /** Not given: the signed-out form. */
  staff?: ConsoleStaff | undefined;
  drives?: readonly ConsoleDrive[] | undefined;
  currentDrive?: string | undefined;
  /** The function keys of the role. A key outside CONSOLE_FUNCTIONS throws. */
  items?: readonly string[] | undefined;
  current?: ConsoleFunctionKey | undefined;
  onDriveChange?: ((driveId: string) => void) | undefined;
  onDisplayChange?: ((change: DisplayChange) => void) | undefined;
  /** Given: the size changes in the page, and the host keeps the choice. */
  onMenuSizeChange?: ((size: MenuSize) => void) | undefined;
  children: ReactNode;
}

/** The logo, the 2 names of the Board and "Admin console". */
function ConsoleBrand(): ReactElement {
  return (
    <a className="rb-brand" href={CONSOLE_TEXT.homeHref}>
      <span className="rb-logo-plate">
        {/* The alt text is empty: the name beside the logo is the text of the link. */}
        <img className="rb-logo" src="/logo/wbprb-logo.png" alt="" width={51} height={48} />
      </span>
      <span>
        <span className="rb-brand-name">{t('en', 'shell.board')}</span>
        <span className="rb-brand-name-bn rb-brand-sub" lang="bn">
          {t('bn', 'shell.board')}
        </span>
      </span>
      <span className="rb-console-appname">{CONSOLE_TEXT.appName}</span>
    </a>
  );
}

function SkipLink(): ReactElement {
  return (
    <a className="rb-console-skip" href="#main">
      {t('en', 'shell.skip')}
    </a>
  );
}

function ConsoleFooter({ signedIn }: { signedIn: boolean }): ReactElement {
  return (
    <footer className="rb-footer">
      <div className="rb-footer-base">
        <span>{CONSOLE_TEXT.footerName}</span>
        <span>{signedIn ? CONSOLE_TEXT.footerSignedIn : CONSOLE_TEXT.footerSignedOut}</span>
      </div>
    </footer>
  );
}

export function ConsoleShell({
  path,
  display,
  menuSize,
  staff,
  drives = [],
  currentDrive,
  items = [],
  current,
  onDriveChange,
  onDisplayChange,
  onMenuSizeChange,
  children,
}: ConsoleShellProps): ReactElement {
  const keys = consoleFunctionKeys(items);
  const sideId = useId();
  const hydrated = useHydrated();
  const [open, setOpen] = useState(false);
  const [size, setSize] = useState(menuSize);
  // Escape hides the name beside an icon of the small menu until the pointer or the focus moves.
  const [tips, setTips] = useState(true);
  const menuButton = useRef<HTMLButtonElement>(null);
  const closeButton = useRef<HTMLButtonElement>(null);
  const sizeForm = useRef<HTMLFormElement>(null);
  const focusSize = useRef<MenuSize | undefined>(undefined);

  const close = (): void => {
    setOpen(false);
  };

  useEffect(() => {
    if (!open) return undefined;
    const button = menuButton.current;
    closeButton.current?.focus();
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') setOpen(false);
    };
    const onResize = (): void => {
      if (window.innerWidth >= PHONE_WIDTH) setOpen(false);
    };
    document.addEventListener('keydown', onKeyDown);
    window.addEventListener('resize', onResize);
    return () => {
      document.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('resize', onResize);
      // The header is not inert now, so the button can take the focus back.
      button?.focus();
    };
  }, [open]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') setTips(false);
    };
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('keydown', onKeyDown);
    };
  }, []);

  // The button that a person pressed is hidden after the change: the focus goes to the other one.
  useEffect(() => {
    if (focusSize.current === undefined) return;
    const other = focusSize.current === 'small' ? 'full' : 'small';
    focusSize.current = undefined;
    sizeForm.current?.querySelector<HTMLButtonElement>(`button[value='${other}']`)?.focus();
  }, [size]);

  if (staff === undefined) {
    return (
      <div className="rb-root rb-console" data-ready={hydrated ? 'true' : undefined}>
        <header className="rb-console-head">
          <SkipLink />
          <div className="rb-console-head-in">
            <ConsoleBrand />
            <div className="rb-console-head-end">
              <DisplayMenu path={path} display={display} onDisplayChange={onDisplayChange} />
            </div>
          </div>
        </header>
        <main id="main" className="rb-console-auth" tabIndex={-1}>
          <div className="rb-console-card">{children}</div>
        </main>
        <ConsoleFooter signedIn={false} />
      </div>
    );
  }

  const active = CONSOLE_FUNCTIONS.find((f) => f.key === current);
  const exact = active?.href === path.split(/[?#]/, 1)[0];
  const place =
    active === undefined
      ? undefined
      : {
          group: CONSOLE_GROUPS.find((g) => g.key === active.group)?.label ?? '',
          label: active.label,
          href: active.href,
          exact,
        };
  const sizeButton = (value: MenuSize): ReactElement => (
    <button
      type="submit"
      name="size"
      value={value}
      className={`rb-console-ibtn rb-console-${value}`}
      onClick={(event) => {
        if (onMenuSizeChange === undefined) return; // The browser submits the form.
        event.preventDefault();
        focusSize.current = value;
        setSize(value);
        onMenuSizeChange(value);
      }}
    >
      <Icon name={value === 'small' ? 'shrink' : 'grow'} />
      <span>{value === 'small' ? CONSOLE_TEXT.menuSmall : CONSOLE_TEXT.menuFull}</span>
    </button>
  );

  return (
    <div
      className="rb-root rb-console"
      data-ready={hydrated ? 'true' : undefined}
      data-menu={size}
      data-tips={tips ? undefined : 'off'}
    >
      <header className="rb-console-head" inert={open}>
        <SkipLink />
        <div className="rb-console-head-in">
          {/* Hidden before hydration: with no JavaScript the menu shows above the page. */}
          <button
            ref={menuButton}
            type="button"
            className="rb-console-hbtn rb-console-burger"
            aria-expanded={open}
            aria-controls={sideId}
            hidden={!hydrated}
            onClick={() => {
              setOpen(true);
            }}
          >
            <Icon name="menu" />
            <span className="rb-console-hbtn-text">{CONSOLE_TEXT.menu}</span>
          </button>
          <ConsoleBrand />
          {drives.length === 0 ? null : (
            <DriveSwitch drives={drives} current={currentDrive} onChange={onDriveChange} />
          )}
          <div className="rb-console-head-end">
            <DisplayMenu path={path} display={display} onDisplayChange={onDisplayChange} />
            <div className="rb-header-user">
              <div className="rb-header-user-name" lang={staff.nameLang}>
                {staff.name}
              </div>
              <div className="rb-header-user-id">{staff.role}</div>
            </div>
            <a className="rb-console-hbtn rb-console-signout" href={CONSOLE_TEXT.signOutHref}>
              <Icon name="signOut" />
              {CONSOLE_TEXT.signOut}
            </a>
          </div>
        </div>
      </header>
      <GroupBar groups={consoleGroups(keys)} current={active} inert={open} />
      <div className="rb-console-layout">
        <section
          className="rb-console-side"
          aria-label={CONSOLE_TEXT.menu}
          id={sideId}
          data-open={hydrated ? open : undefined}
          onPointerOver={() => {
            setTips(true);
          }}
          onFocus={() => {
            setTips(true);
          }}
        >
          <div className="rb-console-side-head">
            <span>{CONSOLE_TEXT.menu}</span>
            <form method="post" action="/menu-size" ref={sizeForm}>
              <input type="hidden" name="returnTo" value={path} />
              {sizeButton('small')}
              {sizeButton('full')}
            </form>
            <button
              ref={closeButton}
              type="button"
              className="rb-console-ibtn rb-console-close"
              onClick={close}
            >
              <Icon name="close" />
              <span>{CONSOLE_TEXT.menuClose}</span>
            </button>
          </div>
          <div className="rb-console-side-body">
            <ConsoleSideNav items={keys} current={current} exact={exact} />
            {/* On a phone the header has no place for the person and "Sign out". */}
            <div className="rb-console-account">
              <div>
                <strong lang={staff.nameLang}>{staff.name}</strong>
                <span className="rb-muted">{staff.role}</span>
              </div>
              <Button variant="secondary" href={CONSOLE_TEXT.signOutHref}>
                {CONSOLE_TEXT.signOut}
              </Button>
            </div>
          </div>
        </section>
        <div className="rb-console-scrim" onClick={close} />
        <main id="main" className="rb-console-main" tabIndex={-1} inert={open}>
          <ConsolePlaceContext value={place}>{children}</ConsolePlaceContext>
        </main>
      </div>
      <div inert={open}>
        <ConsoleFooter signedIn />
      </div>
    </div>
  );
}
