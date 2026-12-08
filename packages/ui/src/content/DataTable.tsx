// A plain table in a wrapper that scrolls sideways and takes the keyboard focus (DataTable README,
// ux §6). With stackOnPhone the rows become a list on phones (rb-table-stack); the role attributes
// keep the table semantics when the CSS changes the display (ux §12).
import type { ReactElement, ReactNode } from 'react';
import { t, type Lang } from '../text/i18n.js';

export interface DataTableColumn {
  key: string;
  label: string;
  /** Right-aligned, with tabular numbers. */
  numeric?: boolean;
}

export interface DataTableProps {
  caption: string;
  columns: readonly DataTableColumn[];
  rows: readonly Readonly<Record<string, ReactNode>>[];
  stackOnPhone?: boolean;
}

const WEEK = 7 * 24 * 60 * 60 * 1000;

/** A notice is new when it is less than 7 days old. */
export function isNew(publishedAt: Date, now: Date): boolean {
  return now.getTime() - publishedAt.getTime() < WEEK;
}

/** The word "New" after the title of a new notice: a word, never a blinking image. */
export function NewMark({ lang = 'en' }: { lang?: Lang }): ReactElement {
  return <span className="rb-new">{t(lang, 'table.new')}</span>;
}

export function DataTable({
  caption,
  columns,
  rows,
  stackOnPhone = false,
}: DataTableProps): ReactElement {
  const role = (name: string): string | undefined => (stackOnPhone ? name : undefined);
  const num = (column: DataTableColumn): string | undefined =>
    column.numeric === true ? 'rb-num' : undefined;
  return (
    <div className="rb-table-wrap" role="region" tabIndex={0} aria-label={caption}>
      <table className={stackOnPhone ? 'rb-table rb-table-stack' : 'rb-table'} role={role('table')}>
        <caption>{caption}</caption>
        <thead role={role('rowgroup')}>
          <tr role={role('row')}>
            {columns.map((column) => (
              <th key={column.key} scope="col" role={role('columnheader')} className={num(column)}>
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
                  data-label={stackOnPhone ? column.label : undefined}
                  className={num(column)}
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
