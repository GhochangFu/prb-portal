// The link of a row of a list (R1-161): a short visible text, and the full name for a screen
// reader, so 2 links of 1 list never have the same name. The short text is the start of the full
// name ("View" of "View the pair of …": a small button) or its end (the number of "View R26-…": a
// text link). It is a plain `a` element, never next/link: a prefetch would read the row and write an
// audit event with no action of a person.
import type { ReactElement } from 'react';
import { Button } from '../primitives/Button.js';

export interface RowLinkProps {
  href: string;
  /** The full name of the link. */
  text: string;
  /** The visible part: the start or the end of `text`. Another text throws. */
  show: string;
}

export function RowLink({ href, text, show }: RowLinkProps): ReactElement {
  if (show !== '' && text.startsWith(show)) {
    const rest = text.slice(show.length);
    return (
      <Button variant="secondary" size="sm" href={href}>
        {show}
        {rest === '' ? null : <span className="rb-sr">{rest}</span>}
      </Button>
    );
  }
  if (show === '' || !text.endsWith(show)) {
    throw new Error('RowLink: the short text is not the start or the end of the full name');
  }
  return (
    <a href={href}>
      <span className="rb-sr">{text.slice(0, -show.length)}</span>
      {show}
    </a>
  );
}
