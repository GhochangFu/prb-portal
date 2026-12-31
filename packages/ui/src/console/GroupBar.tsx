'use client';
// The coloured bar below the header (R1-161, owner answer Q2): a link to each group of the menu
// that has a function of the staff member. The link opens the first function of the group. On
// a phone the bar slides sideways; the link of the group of the page is always on the screen.
import { type ReactElement, useEffect, useRef } from 'react';
import { CONSOLE_TEXT, type ConsoleFunction, type ConsoleGroup } from './text.js';

export interface GroupBarProps {
  groups: readonly ConsoleGroup[];
  current?: ConsoleFunction | undefined;
  /** True while the drawer of the menu is open. */
  inert?: boolean | undefined;
}

export function GroupBar({ groups, current, inert }: GroupBarProps): ReactElement | null {
  const list = useRef<HTMLUListElement>(null);
  const selected = current?.group;
  useEffect(() => {
    const bar = list.current;
    const link = bar?.querySelector<HTMLElement>('[aria-current]');
    if (bar === null || link == null) return;
    // Only the bar moves, not the page.
    bar.scrollLeft = link.offsetLeft - (bar.clientWidth - link.offsetWidth) / 2;
  }, [selected]);
  if (groups.length === 0) return null;
  return (
    <nav className="rb-console-groups" aria-label={CONSOLE_TEXT.groupsLabel} inert={inert}>
      <ul ref={list}>
        {groups.map((group) => (
          <li key={group.key}>
            <a
              href={group.functions[0]?.href}
              aria-current={selected === group.key ? 'true' : undefined}
            >
              {group.label}
            </a>
          </li>
        ))}
      </ul>
    </nav>
  );
}
