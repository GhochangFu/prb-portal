// The list of the parts of a long page (R1-161, owner answer Q6): it stays visible at the right side,
// or as a row above the parts on a small screen. Plain links to the ids of the cards: it works with no
// JavaScript, and a search in the page and a print find all parts.
// No client directive: a server page can render it.
import type { ReactElement, ReactNode } from 'react';

export interface PagePart {
  /** The id of the card. */
  id: string;
  title: string;
}

export interface PartsListProps {
  /** The name of the navigation. */
  label: string;
  parts: readonly PagePart[];
  /** The cards. */
  children: ReactNode;
}

/** 2 parts with the same id throw. */
export function PartsList({ label, parts, children }: PartsListProps): ReactElement {
  if (new Set(parts.map((part) => part.id)).size !== parts.length) {
    throw new Error('PartsList: 2 parts have the same id');
  }
  return (
    <div className="rb-console-paged">
      <nav className="rb-console-parts" aria-label={label}>
        <ul>
          {parts.map((part) => (
            <li key={part.id}>
              <a href={`#${part.id}`}>{part.title}</a>
            </li>
          ))}
        </ul>
      </nav>
      <div className="rb-console-paged-body">{children}</div>
    </div>
  );
}
