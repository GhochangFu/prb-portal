// The list of the notices: each has a date and 1 link. The search hides the rows that do not match.
import type { ReactElement } from 'react';
import type { NoticeRow } from './view';

export function NoticeList({
  rows,
  shows = () => true,
}: {
  rows: readonly NoticeRow[];
  shows?: (row: NoticeRow) => boolean;
}): ReactElement {
  return (
    <ul>
      {rows.map((row) => (
        <li className="rb-home-notice" key={row.id} hidden={!shows(row)}>
          <time dateTime={row.datetime}>{row.dateText}</time>
          <a href={row.href}>{row.text}</a>
        </li>
      ))}
    </ul>
  );
}
