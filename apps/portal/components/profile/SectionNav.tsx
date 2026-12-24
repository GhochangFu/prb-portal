'use client';

// The section list of the profile (R1-97 Task C1): a link to each section, a tick with a text for
// each complete one, and 1 current section. The current section is the section of the address (the
// part after #). With no such part it is the section that the server gives: the section with its
// form, the saved section, or the first section.
import { Icon } from '@prb/ui';
import { useSyncExternalStore, type ReactElement } from 'react';

export interface SectionNavProps {
  label: string;
  completeText: string;
  current: string;
  sections: readonly { id: string; title: string; complete: boolean }[];
}

function subscribe(onChange: () => void): () => void {
  window.addEventListener('hashchange', onChange);
  return () => {
    window.removeEventListener('hashchange', onChange);
  };
}

export function SectionNav({
  label,
  completeText,
  current,
  sections,
}: SectionNavProps): ReactElement {
  const hash = useSyncExternalStore(
    subscribe,
    () => window.location.hash.slice(1),
    () => '',
  );
  const now = sections.some(({ id }) => id === hash) ? hash : current;
  return (
    <nav className="rb-secnav rb-compact" aria-label={label}>
      <ul>
        {sections.map(({ id, title, complete }) => (
          <li key={id}>
            <a href={`#${id}`} aria-current={id === now ? 'true' : undefined}>
              {complete ? <Icon name="check" /> : null}
              {title}
              {complete ? <span className="rb-sr"> ({completeText})</span> : null}
            </a>
          </li>
        ))}
      </ul>
    </nav>
  );
}
