// One row of figures of the console dashboard (ux §6, c02): the count with Indian grouping and
// the change of today. The class `rb-console-stats` sets `font-variant-numeric: tabular-nums`.
// No client directive: a server page can render it.
import type { ReactElement } from 'react';
import { formatNumber } from '../text/format.js';
import { CONSOLE_TEXT } from './text.js';

export interface Figure {
  label: string;
  /** An integer of 0 or more. */
  count: number;
  /** The change of today: an integer of 0 or more. */
  today: number;
}

export interface FigureRowProps {
  items: readonly Figure[];
}

/** A count or a today value that is not an integer of 0 or more throws RangeError (formatNumber). */
export function FigureRow({ items }: FigureRowProps): ReactElement {
  return (
    <dl className="rb-console-stats">
      {items.map((item) => (
        <div key={item.label}>
          <dt>{item.label}</dt>
          <dd>
            {formatNumber(item.count)}
            <small>
              +{formatNumber(item.today)} {CONSOLE_TEXT.today}
            </small>
          </dd>
        </div>
      ))}
    </dl>
  );
}
