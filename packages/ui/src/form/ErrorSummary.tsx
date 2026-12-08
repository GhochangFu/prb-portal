'use client';
// The box at the top of a form section after a failed "Save and continue" (design system
// ErrorSummary, ux §10 3.3.1 and 4.1.3). It takes the focus after the mount; each link puts the
// focus on its field.
import { useEffect, useRef, type MouseEvent, type ReactElement } from 'react';
import { Icon } from '../primitives/Icon.js';
import { formatNumber } from '../text/format.js';
import { t, type Lang } from '../text/i18n.js';

export interface ErrorSummaryProps {
  lang?: Lang | undefined;
  /** The same words as the message of each field; `field` is the id of the field. */
  errors: readonly { field: string; message: string }[];
}

function focusField(event: MouseEvent<HTMLAnchorElement>, field: string): void {
  const target = document.getElementById(field);
  if (target === null) return;
  event.preventDefault();
  target.focus();
}

export function ErrorSummary({ lang = 'en', errors }: ErrorSummaryProps): ReactElement | null {
  const box = useRef<HTMLDivElement>(null);
  const count = errors.length;

  useEffect(() => {
    if (count > 0) box.current?.focus();
  }, [count]);

  if (count === 0) return null;
  const heading =
    count === 1 ? t(lang, 'errsum.one') : t(lang, 'errsum.many', { n: formatNumber(count, lang) });
  return (
    <div className="rb-errsum" role="alert" tabIndex={-1} ref={box}>
      <h2>
        <Icon name="alert" />
        {heading}
      </h2>
      <ul>
        {errors.map((error, index) => (
          <li key={`${error.field}-${String(index)}`}>
            <a
              href={`#${error.field}`}
              onClick={(event) => {
                focusField(event, error.field);
              }}
            >
              {error.message}
            </a>
          </li>
        ))}
      </ul>
    </div>
  );
}
