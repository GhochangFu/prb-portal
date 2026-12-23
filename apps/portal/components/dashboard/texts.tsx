// The texts of the dashboard (R1-97 Task B3) that have an element at a placeholder.
import { Fragment, type ReactElement, type ReactNode } from 'react';

/** The text of a key, with an element in the place of each `{name}`. */
export function withParts(text: string, parts: Readonly<Record<string, ReactNode>>): ReactNode {
  return text
    .split(/(\{[a-z]+\})/i)
    .map((piece, index) => (
      <Fragment key={index}>{index % 2 === 1 ? parts[piece.slice(1, -1)] : piece}</Fragment>
    ));
}

/** A date for the reader, with its exact time for the browser. CSS keeps it on 1 line. */
export function DateMark({ at, children }: { at: string; children: string }): ReactElement {
  return <time dateTime={new Date(at).toISOString()}>{children}</time>;
}

/**
 * A text with a date and a time in a `.rb-dateline`: a line can end only before the date and between
 * the date and the time (`<wbr>`). The text itself does not change.
 */
export function DateLine({ text }: { text: string }): ReactNode {
  return text.split(/(?<=[,:] )|(?<=^\P{Nd}* )(?=\p{Nd})/u).map((part, index) => (
    <Fragment key={index}>
      {index === 0 ? null : <wbr />}
      {part}
    </Fragment>
  ));
}
