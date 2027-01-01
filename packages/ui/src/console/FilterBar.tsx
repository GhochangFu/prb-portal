'use client';
// The card with the filter form of a list page (R1-161, owner answer Q5). On a desktop all filters
// show. On a phone they are behind the button "Filters", which shows how many are in use. The HTML
// of the server is open, so the filters work with no JavaScript; the browser closes them on a phone.
import { type ReactElement, type ReactNode, useEffect, useRef } from 'react';
import { CONSOLE_TEXT } from './text.js';

/** The phone width of console.css. */
const PHONE = '(width < 48rem)';

export interface FilterBarProps {
  /** The number of the filters that are in use. */
  active: number;
  /** A field has an error: the filters also stay open on a phone. */
  keepOpen?: boolean;
  /** The filter form. */
  children: ReactNode;
}

export function FilterBar({ active, keepOpen = false, children }: FilterBarProps): ReactElement {
  const details = useRef<HTMLDetailsElement>(null);
  useEffect(() => {
    const element = details.current;
    if (element === null || typeof window.matchMedia !== 'function') return undefined;
    const phone = window.matchMedia(PHONE);
    // A person who is already in a field keeps it.
    if (phone.matches && !keepOpen && !element.contains(document.activeElement)) {
      element.open = false;
    }
    // A wide screen has no button, so the filters must be open there.
    const onChange = (): void => {
      if (!phone.matches) element.open = true;
    };
    phone.addEventListener('change', onChange);
    return () => {
      phone.removeEventListener('change', onChange);
    };
  }, [keepOpen]);
  return (
    <div className="rb-console-filter">
      <details ref={details} open>
        <summary>
          {CONSOLE_TEXT.filters}
          {active === 0 ? null : (
            <>
              {' '}
              <span className="rb-badge rb-badge-info">{CONSOLE_TEXT.filtersInUse(active)}</span>
            </>
          )}
        </summary>
        {children}
      </details>
    </div>
  );
}
