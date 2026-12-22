'use client';
// A password box with its show-password button (R1-96, owner decision 7 of 2026-12-22). The button
// changes only the `type` of the box: the value, the `autocomplete` token and paste do not change.
// The password is hidden at the start and hides again at the submit of the form, before the
// browser can keep the value as the value of a text box. Before hydration the button is hidden:
// with no JavaScript it can do nothing.
import { type InputHTMLAttributes, type ReactElement, useEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { Icon } from '../primitives/Icon.js';
import { useHydrated } from '../shell/useHydrated.js';
import { type Lang, t } from '../text/i18n.js';

export interface PasswordInputProps {
  lang: Lang;
  /** The attributes of the box, without its type. */
  box: Omit<InputHTMLAttributes<HTMLInputElement>, 'type'> & { id: string };
}

export function PasswordInput({ lang, box }: PasswordInputProps): ReactElement {
  const hydrated = useHydrated();
  const [shown, setShown] = useState(false);
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const form = input.current?.form;
    if (!shown || form === null || form === undefined) return undefined;
    const hide = (): void => {
      flushSync(() => {
        setShown(false);
      });
    };
    // Capture: the box is a password box again before each other handler of the submit runs.
    form.addEventListener('submit', hide, true);
    return () => {
      form.removeEventListener('submit', hide, true);
    };
  }, [shown]);

  return (
    <>
      {/* No spelling check and no automatic capital: a shown password is not a text. */}
      <input
        {...box}
        ref={input}
        type={shown ? 'text' : 'password'}
        spellCheck={false}
        autoCapitalize="none"
      />
      <button
        type="button"
        className="rb-eye"
        hidden={!hydrated}
        aria-controls={box.id}
        onClick={() => {
          setShown(!shown);
        }}
      >
        <Icon name={shown ? 'eyeOff' : 'eye'} />
        <span className="rb-sr">
          {t(lang, shown ? 'field.hidePassword' : 'field.showPassword')}
        </span>
      </button>
    </>
  );
}
