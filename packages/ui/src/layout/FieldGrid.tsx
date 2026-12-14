// The field grid of layout A (R1-58, revamp §6.2 item 4): 3 columns at 1200 px or more, 2 columns
// from 768 to 1199 px, 1 column below 768 px. With A+ the grid has fewer columns when a column would
// be narrower than `--grid-col-min` (15rem), so that a label is not cut (§6.3). The span is a class
// (no inline style: CSP). Limit: at 1200 px or more a `rb-span-2` item needs a grid of 2 columns or
// more (2 x 15rem + the gap); the step card of layout A always gives this width.
import type { ReactElement, ReactNode } from 'react';
import type { FieldSpan } from './fieldSpan.js';

export function FieldGrid({ children }: { children: ReactNode }): ReactElement {
  return <div className="rb-fieldgrid rb-compact">{children}</div>;
}

/** No span: 1 column. Get the span from `fieldSpan`. */
export function FieldGridItem({
  span = 1,
  children,
}: {
  span?: FieldSpan | undefined;
  children: ReactNode;
}): ReactElement {
  return <div className={`rb-span-${String(span)}`}>{children}</div>;
}
