// The 2 candidate accounts of a duplicate pair side by side (R1-26, design §7): 1 row for each field
// of the match rule (and the registration number), the field as a row header, the value of each
// candidate, and the result of the field ("Match"). Each value is a React text child (React
// escapes it, no value is used as HTML); a Bengali value has lang="bn". The table region scrolls
// sideways when it must and takes the keyboard focus (the pattern of DataTable).
import type { ReactElement } from 'react';
import type { PairCell, PairRow } from '../../lib/duplicate-view';
import { DUPLICATE_TEXT } from '../../lib/messages';

function Cell({ cell }: { cell: PairCell }): ReactElement {
  return <td>{cell.lang === undefined ? cell.text : <span lang={cell.lang}>{cell.text}</span>}</td>;
}

export function PairTable({ rows }: { rows: readonly PairRow[] }): ReactElement {
  return (
    <div
      className="rb-table-wrap rb-console-table rb-console-nocaption"
      role="region"
      tabIndex={0}
      aria-label={DUPLICATE_TEXT.pairCaption}
    >
      <table className="rb-table">
        <caption>{DUPLICATE_TEXT.pairCaption}</caption>
        <thead>
          <tr>
            <th scope="col">{DUPLICATE_TEXT.field}</th>
            <th scope="col">{DUPLICATE_TEXT.candidate1}</th>
            <th scope="col">{DUPLICATE_TEXT.candidate2}</th>
            <th scope="col">{DUPLICATE_TEXT.match}</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.key}>
              <th scope="row">{row.label}</th>
              <Cell cell={row.cells[0]} />
              <Cell cell={row.cells[1]} />
              <td>{row.match}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
