'use client';
// The display settings of the console in 1 small menu of the header (R1-161; the utility bar
// before). It is a `details` element with the form of POST /display (proposal P6, decision D4), so
// it works with no JavaScript. A host that gives `onDisplayChange` gets the value in place of the
// submit.
import { type ReactElement, useEffect, useRef } from 'react';
import { Icon, type IconName } from '../primitives/Icon.js';
import {
  type DisplayChange,
  SIZES,
  THEME_BUTTONS,
  useDisplayChoice,
} from '../shell/displayChoice.js';
import type { DisplaySettings, Theme } from '../text/display.js';
import { t } from '../text/i18n.js';
import { CONSOLE_TEXT } from './text.js';

const THEME_ICONS: Readonly<Record<Theme, IconName>> = {
  light: 'sun',
  dark: 'moon',
  contrast: 'display',
};

export interface DisplayMenuProps {
  /** The path (and query) of this page: the value of `returnTo`. */
  path: string;
  display: DisplaySettings;
  onDisplayChange?: ((change: DisplayChange) => void) | undefined;
}

export function DisplayMenu({ path, display, onDisplayChange }: DisplayMenuProps): ReactElement {
  const menu = useRef<HTMLDetailsElement>(null);
  const [current, choose] = useDisplayChoice(display, onDisplayChange);

  // Escape closes the menu and gives the focus back to its button; a press outside closes it.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent): void => {
      const details = menu.current;
      if (event.key !== 'Escape' || details?.open !== true) return;
      const inside = details.contains(document.activeElement);
      details.open = false;
      if (inside) details.querySelector('summary')?.focus();
    };
    const onPointerDown = (event: PointerEvent): void => {
      const details = menu.current;
      if (details?.open !== true) return;
      if (event.target instanceof Node && !details.contains(event.target)) details.open = false;
    };
    document.addEventListener('keydown', onKeyDown);
    document.addEventListener('pointerdown', onPointerDown);
    return () => {
      document.removeEventListener('keydown', onKeyDown);
      document.removeEventListener('pointerdown', onPointerDown);
    };
  }, []);

  return (
    <details className="rb-console-display" ref={menu}>
      <summary className="rb-console-hbtn">
        <Icon name="display" />
        <span className="rb-console-hbtn-text">{CONSOLE_TEXT.displaySettings}</span>
      </summary>
      <form method="post" action="/display">
        <input type="hidden" name="returnTo" value={path} />
        <div role="group" aria-label={t('en', 'shell.textSize')}>
          <span className="rb-label">{t('en', 'shell.textSize')}</span>
          <div className="rb-console-choice">
            {SIZES.map((size) => (
              <button
                key={size.value}
                type="submit"
                name="size"
                value={size.value}
                aria-pressed={current.textSize === size.value}
                // WCAG 2.5.3: the name starts with the visible text (A-, A, A+).
                aria-label={`${t('en', size.text)} ${t('en', size.label)}`}
                onClick={(event) => {
                  choose(event, { textSize: size.value });
                }}
              >
                {t('en', size.text)}
              </button>
            ))}
          </div>
        </div>
        <div role="group" aria-label={t('en', 'shell.theme')}>
          <span className="rb-label">{t('en', 'shell.theme')}</span>
          <div className="rb-console-choice rb-console-choice-list">
            {THEME_BUTTONS.map((button) => (
              <button
                key={button.value}
                type="submit"
                name="theme"
                value={button.value}
                aria-pressed={current.theme === button.value}
                onClick={(event) => {
                  choose(event, { theme: button.value });
                }}
              >
                <Icon name={THEME_ICONS[button.value]} />
                {t('en', button.text)}
              </button>
            ))}
          </div>
        </div>
      </form>
    </details>
  );
}
