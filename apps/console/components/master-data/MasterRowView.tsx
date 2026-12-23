// The values of 1 master row (R1-107), in the pattern of HoldDetail of R1-68: the code, the 2 names,
// the parents and the commissionerate as "name (code)", and the status as a word.
import type { ReactElement, ReactNode } from 'react';
import {
  MASTER_LIST_META,
  masterRefText,
  masterStatusText,
  masterWordOf,
  type MasterRow,
} from '../../lib/master-view';
import { MASTER_TEXT } from '../../lib/messages';
import { MasterName } from './MasterName';

export function MasterRowView({ row }: { row: MasterRow }): ReactElement {
  const { parent, hasUnit } = MASTER_LIST_META[row.list];
  const values: { label: string; value: ReactNode }[] = [
    { label: MASTER_TEXT.code, value: row.code },
    { label: MASTER_TEXT.nameEn, value: <MasterName text={row.nameEn} /> },
    { label: MASTER_TEXT.nameBn, value: <MasterName text={row.nameBn} /> },
  ];
  if (parent !== null && row.parent !== null) {
    values.push({ label: masterWordOf(parent), value: masterRefText(row.parent) });
  }
  if (row.district !== null) {
    values.push({ label: masterWordOf('districts'), value: masterRefText(row.district) });
  }
  if (hasUnit) {
    const { commissionerate: unit } = row;
    values.push({
      label: MASTER_TEXT.commissionerate,
      value: unit === null ? MASTER_TEXT.none : masterRefText(unit),
    });
  }
  values.push({ label: MASTER_TEXT.status, value: masterStatusText(row.active) });
  return (
    <div className="rb-review">
      <dl>
        {values.map(({ label, value }) => (
          <div key={label} className="rb-review-row">
            <dt>{label}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}
