'use client';
// Small parts of the account screens: the no-JavaScript notice (planner decision P9), the error
// of a call, the status line, the help line and the heading of a step.
import { ErrorSummary, languageHref, Notice, t, type Lang } from '@prb/ui';
import { useEffect, useRef, type ReactElement, type ReactNode } from 'react';
import { at } from './messages';

/** A `noscript` with a warning: each submit button is disabled until the page is hydrated. */
export function NoScriptNotice({ lang }: { lang: Lang }): ReactElement {
  return (
    <noscript>
      <Notice tone="warning">{at(lang, 'account.noscript')}</Notice>
    </noscript>
  );
}

/**
 * An error of a call. With `field`: an ErrorSummary. Without: a Notice danger (role="alert") that
 * takes the focus, with the links under the text.
 */
export function FormAlert(props: {
  lang: Lang;
  errors: readonly { field?: string; message: string }[];
  links?: readonly { label: string; href: string }[];
}): ReactElement | null {
  const { lang, errors, links = [] } = props;
  const box = useRef<HTMLDivElement>(null);
  const fieldErrors = errors.flatMap((e) =>
    e.field === undefined ? [] : [{ field: e.field, message: e.message }],
  );
  const text = errors
    .filter((e) => e.field === undefined)
    .map((e) => e.message)
    .join(' ');

  useEffect(() => {
    if (fieldErrors.length === 0 && text !== '') box.current?.focus();
  }, [fieldErrors.length, text]);

  if (fieldErrors.length > 0) return <ErrorSummary lang={lang} errors={fieldErrors} />;
  if (text === '') return null;
  return (
    <div className="rb-form-alert" tabIndex={-1} ref={box}>
      <Notice tone="danger" announce>
        <p>{text}</p>
        {links.length === 0 ? null : (
          <ul>
            {links.map((link) => (
              <li key={link.href}>
                <a href={link.href}>{link.label}</a>
              </li>
            ))}
          </ul>
        )}
      </Notice>
    </div>
  );
}

/** A line that is announced when its text changes (role="status"). */
export function StatusLine({ id, children }: { id?: string; children: ReactNode }): ReactElement {
  return (
    <p className="rb-hint" id={id} role="status">
      {children}
    </p>
  );
}

/** The help text of a page, the helpline when it is set, and the link to the help page. */
export function HelpLine({
  lang,
  text,
  helpline,
}: {
  lang: Lang;
  text: string;
  helpline: string;
}): ReactElement {
  return (
    <p className="rb-hint rb-help-line">
      {text} {helpline === '' ? null : `${t(lang, 'frame.helpline', { number: helpline })} `}
      <a href={languageHref('/help', lang)}>{t(lang, 'frame.helpLink')}</a>
    </p>
  );
}

/** The heading of a step. The flow puts the focus on it when the step changes. */
export function StepHeading({ id, children }: { id: string; children: ReactNode }): ReactElement {
  return (
    <h2 id={id} tabIndex={-1}>
      {children}
    </h2>
  );
}
