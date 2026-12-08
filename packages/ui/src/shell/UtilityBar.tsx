'use client';
// The utility bar: the skip link, the display settings (text size and colour theme) and the
// language links (ux §8: links, not buttons). The display buttons submit a form to POST /display;
// the server sets 2 session cookies and sends 303 (proposal P6, decision D4). A host that gives
// `onDisplayChange` gets the value in place of the submit.
import { type MouseEvent, type ReactElement, useId, useState } from 'react';
import type { DisplaySettings, TextSize, Theme } from '../text/display.js';
import { type Lang, type MessageKey, t } from '../text/i18n.js';
import { languageHref } from '../text/paths.js';
import { useHydrated } from './useHydrated.js';

export type DisplayChange = { theme: Theme } | { textSize: TextSize };

export interface UtilityBarProps {
  lang: Lang;
  /** The path (and query) of this page: the value of `returnTo` and of the language links. */
  path: string;
  theme: Theme;
  textSize: TextSize;
  /** Default true. The console has no language switch (owner answer 9). */
  languages?: boolean | undefined;
  /** Default '/display'. */
  displayAction?: string | undefined;
  onDisplayChange?: ((change: DisplayChange) => void) | undefined;
}

const SIZES: readonly { value: TextSize; text: MessageKey; label: MessageKey }[] = [
  { value: 90, text: 'shell.textSmaller', label: 'shell.textSmallerLabel' },
  { value: 100, text: 'shell.textNormal', label: 'shell.textNormalLabel' },
  { value: 120, text: 'shell.textLarger', label: 'shell.textLargerLabel' },
];

const THEME_BUTTONS: readonly { value: Theme; text: MessageKey }[] = [
  { value: 'light', text: 'shell.themeLight' },
  { value: 'dark', text: 'shell.themeDark' },
  { value: 'contrast', text: 'shell.themeContrast' },
];

export function UtilityBar({
  lang,
  path,
  theme,
  textSize,
  languages = true,
  displayAction = '/display',
  onDisplayChange,
}: UtilityBarProps): ReactElement {
  const id = useId();
  const [open, setOpen] = useState(false);
  const hydrated = useHydrated();
  const [current, setCurrent] = useState<DisplaySettings>({ theme, textSize });

  const choose = (event: MouseEvent<HTMLButtonElement>, change: DisplayChange): void => {
    if (onDisplayChange === undefined) return; // The browser submits the form.
    event.preventDefault();
    setCurrent((before) => ({ ...before, ...change }));
    onDisplayChange(change);
  };

  return (
    <div className="rb-utility">
      <div className="rb-utility-in">
        <a href="#main">{t(lang, 'shell.skip')}</a>
        <div className="rb-utility-group">
          <button
            type="button"
            className="rb-display-toggle"
            aria-expanded={open}
            aria-controls={id}
            hidden={!hydrated}
            onClick={() => {
              setOpen(!open);
            }}
          >
            {t(lang, 'shell.display')}
          </button>
          <form
            className="rb-display"
            id={id}
            method="post"
            action={displayAction}
            data-open={hydrated ? open : undefined}
          >
            <input type="hidden" name="returnTo" value={path} />
            <span className="rb-utility-set" role="group" aria-label={t(lang, 'shell.textSize')}>
              <span>{t(lang, 'shell.textSize')}</span>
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
            <span className="rb-utility-set" role="group" aria-label={t(lang, 'shell.theme')}>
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
                  {t(lang, button.text)}
                </button>
              ))}
            </span>
          </form>
          {languages ? (
            <span className="rb-utility-set" role="group" aria-label={t(lang, 'shell.language')}>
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
        </div>
      </div>
    </div>
  );
}
