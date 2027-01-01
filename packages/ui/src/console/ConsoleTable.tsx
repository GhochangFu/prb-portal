// The table of a list page (R1-161, owner answer Q7): it scrolls in its own box, so its heading and
// the filters stay on the screen. On a phone each row is a card, and each value has the name of its
// column; the role attributes keep the table when the CSS changes the display. The shared DataTable
// of the candidate portal does not change.
// No client directive: a server page can render it.
import type { ReactElement, ReactNode } from 'react';
import type { DataTableColumn } from '../content/DataTable.js';

export interface ConsoleTableColumn extends DataTableColumn {
  /** The column of the row actions: it stays at the right edge when the table scrolls sideways. */
  action?: boolean;
}

export interface ConsoleTableProps {
  caption: string;
  /** The caption is only the name of the table: a heading above it already shows the text. */
  captionHidden?: boolean;
  columns: readonly ConsoleTableColumn[];
  rows: readonly Readonly<Record<string, ReactNode>>[];
  /** Cards on a phone (the default). False for a table with 2 short columns, and for a
   * grid of fields that a person reads across (the seats of a post). */
  cards?: boolean;
}

function classOf(column: ConsoleTableColumn): string | undefined {
  if (column.action === true) return 'rb-console-act';
  return column.numeric === true ? 'rb-num' : undefined;
}

export function ConsoleTable({
  caption,
  captionHidden = false,
  columns,
  rows,
  cards = true,
}: ConsoleTableProps): ReactElement {
  const role = (name: string): string | undefined => (cards ? name : undefined);
  const box = [
    'rb-table-wrap rb-console-table',
    cards ? 'rb-console-cards' : '',
    captionHidden ? 'rb-console-nocaption' : '',
  ]
    .filter((name) => name !== '')
    .join(' ');
  return (
    <div className={box} role="region" tabIndex={0} aria-label={caption}>
      <table className="rb-table" role={role('table')}>
        <caption>{caption}</caption>
        <thead role={role('rowgroup')}>
          <tr role={role('row')}>
            {columns.map((column) => (
              <th
                key={column.key}
                scope="col"
                role={role('columnheader')}
                className={classOf(column)}
              >
                {column.label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody role={role('rowgroup')}>
          {rows.map((row, i) => (
            // The rows have no id of their own: the position is the key.
            <tr key={i} role={role('row')}>
              {columns.map((column) => (
                <td
                  key={column.key}
                  role={role('cell')}
                  data-label={cards ? column.label : undefined}
                  className={classOf(column)}
                >
                  {row[column.key]}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
