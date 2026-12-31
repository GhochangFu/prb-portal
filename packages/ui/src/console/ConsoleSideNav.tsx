// The menu of the console: the functions that the host gives (the server decides them from the
// role) in their groups (R1-161), then a note. An icon comes before each text. In a small menu the
// CSS shows the text beside the icon on hover and on focus; the text stays the name of the link.
// No client directive: it has no state.
import type { ReactElement } from 'react';
import { Icon } from '../primitives/Icon.js';
import { CONSOLE_TEXT, type ConsoleFunctionKey, consoleGroups } from './text.js';

export interface ConsoleSideNavProps {
  items: readonly ConsoleFunctionKey[];
  current?: ConsoleFunctionKey | undefined;
  /** False on a page below the current function. Default true. */
  exact?: boolean | undefined;
}

export function ConsoleSideNav({
  items,
  current,
  exact = true,
}: ConsoleSideNavProps): ReactElement {
  return (
    <nav className="rb-console-nav" aria-label={CONSOLE_TEXT.navLabel}>
      {consoleGroups(items).map((group) => (
        <div className="rb-console-nav-group" key={group.key}>
          {/* Not a heading: the menu comes before the h1 of the page. */}
          <div className="rb-console-nav-title" id={`rb-console-group-${group.key}`}>
            {group.label}
          </div>
          <ul aria-labelledby={`rb-console-group-${group.key}`}>
            {group.functions.map((f) => (
              <li key={f.key}>
                <a
                  href={f.href}
                  aria-current={current !== f.key ? undefined : exact ? 'page' : 'true'}
                >
                  <Icon name={f.icon} />
                  <span>{f.label}</span>
                </a>
              </li>
            ))}
          </ul>
        </div>
      ))}
      <p className="rb-console-side-note">{CONSOLE_TEXT.sideNote}</p>
    </nav>
  );
}
