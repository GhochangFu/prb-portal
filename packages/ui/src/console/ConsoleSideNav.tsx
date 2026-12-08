// The side navigation of the console: the functions that the host gives (the server decides them
// from the role), then a note. Under 60rem the CSS hides it until `open` is true (the Menu button).
// No client directive: it has no state.
import type { ReactElement } from 'react';
import { CONSOLE_FUNCTIONS, CONSOLE_TEXT, type ConsoleFunctionKey } from './text.js';

export interface ConsoleSideNavProps {
  id: string;
  /** Undefined before hydration: no data-open, so the side nav shows with no JavaScript. */
  open?: boolean | undefined;
  items: readonly ConsoleFunctionKey[];
  current?: ConsoleFunctionKey | undefined;
}

export function ConsoleSideNav({ id, open, items, current }: ConsoleSideNavProps): ReactElement {
  const shown = CONSOLE_FUNCTIONS.filter((f) => items.includes(f.key));
  return (
    <nav className="rb-console-side" id={id} aria-label={CONSOLE_TEXT.navLabel} data-open={open}>
      {shown.length === 0 ? null : (
        <ul>
          {shown.map((f) => (
            <li key={f.key}>
              <a href={f.href} aria-current={current === f.key ? 'page' : undefined}>
                {f.label}
              </a>
            </li>
          ))}
        </ul>
      )}
      <p className="rb-small rb-muted rb-console-side-note">{CONSOLE_TEXT.sideNote}</p>
    </nav>
  );
}
