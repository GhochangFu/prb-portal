// The old and new values of 1 audit event, side by side (R1-28, design §14 point 1): 1 row for each
// field, the field as a row header, the old value, the new value and "Changed". Each value is a
// React text child (React escapes it, no value is used as HTML). A long value wraps (the p of the
// design system has overflow-wrap: anywhere); the table region scrolls sideways when it must.
import type { ReactElement } from 'react';
import type { ValueRow } from '../../lib/audit-view';
import { AUDIT_TEXT } from '../../lib/messages';
import { langOf } from '../../lib/navigation';

function Value({ text, lang }: { text: string; lang: 'bn' | undefined }): ReactElement {
  return lang === undefined ? <p>{text}</p> : <p lang={lang}>{text}</p>;
}

export function AuditValueTable({
  rows,
}: {
  rows: readonly ValueRow[];
  /** The source of the record (the rows are the same for the 2 sources). */
  source: 'event' | 'change';
}): ReactElement {
  if (rows.length === 0) return <p>{AUDIT_TEXT.none}</p>;
  const caption = AUDIT_TEXT.valuesHeading;
  return (
    <div className="rb-table-wrap" role="region" tabIndex={0} aria-label={caption}>
      <table className="rb-table">
        <caption>{caption}</caption>
        <thead>
          <tr>
            <th scope="col">{AUDIT_TEXT.field}</th>
            <th scope="col">{AUDIT_TEXT.oldValue}</th>
            <th scope="col">{AUDIT_TEXT.newValue}</th>
            <th scope="col">{AUDIT_TEXT.changed}</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.field}>
              {langOf(row.field) === undefined ? (
                <th scope="row">{row.field}</th>
              ) : (
                <th scope="row" lang="bn">
                  {row.field}
                </th>
              )}
              <td>
                <Value text={row.oldText} lang={row.oldLang} />
              </td>
              <td>
                <Value text={row.newText} lang={row.newLang} />
              </td>
              <td>{row.changed ? AUDIT_TEXT.yes : AUDIT_TEXT.no}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
