'use client';
// The page frame of the admin console (ux §6, `consoleShell` of build.mjs): the utility bar
// without a language switch (owner answer 9), the header with the brand, the drive switch, the
// staff member and the Menu button, the side navigation, one `main` and the footer.
// Without `staff` it is the signed-out form: the brand only, no function and no drive (TC-R1-38-70).
// The shell decides no permission: it shows only the functions that it gets (TC-R1-38-69).
import { type ReactElement, type ReactNode, useEffect, useId, useRef, useState } from 'react';
import { Button } from '../primitives/Button.js';
import { MenuButton } from '../shell/MenuButton.js';
import { type DisplayChange, UtilityBar } from '../shell/UtilityBar.js';
import { useHydrated } from '../shell/useHydrated.js';
import type { DisplaySettings } from '../text/display.js';
import { t } from '../text/i18n.js';
import { ConsoleSideNav } from './ConsoleSideNav.js';
import { type ConsoleDrive, DriveSwitch } from './DriveSwitch.js';
import { CONSOLE_TEXT, type ConsoleFunctionKey, consoleFunctionKeys } from './text.js';

export interface ConsoleStaff {
  name: string;
  role: string;
  /** The language of the name when it is not English: a Bengali name gets `lang="bn"`. */
  nameLang?: 'bn' | undefined;
}

export interface ConsoleShellProps {
  /** The path (and query) of this page: the `returnTo` of the display settings. */
  path: string;
  display: DisplaySettings;
  /** Not given: the signed-out form. */
  staff?: ConsoleStaff | undefined;
  drives?: readonly ConsoleDrive[] | undefined;
  currentDrive?: string | undefined;
  /** The function keys of the role. A key outside CONSOLE_FUNCTIONS throws. */
  items?: readonly string[] | undefined;
  current?: ConsoleFunctionKey | undefined;
  onDriveChange?: ((driveId: string) => void) | undefined;
  onDisplayChange?: ((change: DisplayChange) => void) | undefined;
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
        <span className="rb-console-appname">{CONSOLE_TEXT.appName}</span>
      </span>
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
  staff,
  drives = [],
  currentDrive,
  items = [],
  current,
  onDriveChange,
  onDisplayChange,
  children,
}: ConsoleShellProps): ReactElement {
  const keys = consoleFunctionKeys(items);
  const sideId = useId();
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

  const utility = (
    <UtilityBar
      lang="en"
      path={path}
      theme={display.theme}
      textSize={display.textSize}
      languages={false}
      onDisplayChange={onDisplayChange}
    />
  );

  if (staff === undefined) {
    return (
      <div className="rb-root rb-console">
        <header className="rb-banner">
          {utility}
          <div className="rb-header">
            <div className="rb-header-in">
              <ConsoleBrand />
            </div>
          </div>
        </header>
        <main id="main" className="rb-page rb-narrow" tabIndex={-1}>
          {children}
        </main>
        <ConsoleFooter signedIn={false} />
      </div>
    );
  }

  return (
    <div className="rb-root rb-console">
      <header className="rb-banner">
        {utility}
        <div className="rb-header rb-console-header">
          <div className="rb-header-in rb-console-header-in">
            <ConsoleBrand />
            {drives.length === 0 ? null : (
              <DriveSwitch drives={drives} current={currentDrive} onChange={onDriveChange} />
            )}
            <div className="rb-header-user">
              <div>
                <div className="rb-header-user-name" lang={staff.nameLang}>
                  {staff.name}
                </div>
                <div className="rb-header-user-id">{staff.role}</div>
              </div>
              <Button variant="secondary" size="sm" href={CONSOLE_TEXT.signOutHref}>
                {CONSOLE_TEXT.signOut}
              </Button>
            </div>
            {keys.length === 0 ? null : (
              <MenuButton
                ref={menuButton}
                lang="en"
                controls={sideId}
                open={open}
                hidden={!hydrated}
                onToggle={() => {
                  setOpen(!open);
                }}
              />
            )}
          </div>
        </div>
      </header>
      <div className="rb-console-layout">
        <ConsoleSideNav
          id={sideId}
          open={hydrated ? open : undefined}
          items={keys}
          current={current}
        />
        <main id="main" className="rb-console-main" tabIndex={-1}>
          {children}
        </main>
      </div>
      <ConsoleFooter signedIn />
    </div>
  );
}
