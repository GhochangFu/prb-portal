// The rows of a master list (R1-107): the code, the 2 names, the parents and the commissionerate as
// "name (code)", the status as a word, and the link of the row. Each value is a React text child
// (never HTML); a Bengali name has lang="bn".
import { DataTable } from '@prb/ui';
import type { ReactElement } from 'react';
import {
  MASTER_LIST_META,
  masterRefText,
  masterRowHref,
  masterStatusText,
  masterWordOf,
  type MasterListKey,
  type MasterRef,
  type MasterRow,
} from '../../lib/master-view';
import { MASTER_TEXT } from '../../lib/messages';
import { MasterName } from './MasterName';

function refText(ref: MasterRef | null): string {
  return ref === null ? MASTER_TEXT.none : masterRefText(ref);
}

export function MasterTable({
  list,
  items,
}: {
  list: MasterListKey;
  items: readonly MasterRow[];
}): ReactElement {
  const { label, parent, hasUnit } = MASTER_LIST_META[list];
  const district = list === 'police-stations';
  return (
    <DataTable
      caption={label}
      stackOnPhone
      columns={[
        { key: 'code', label: MASTER_TEXT.code },
        { key: 'nameEn', label: MASTER_TEXT.nameEn },
        { key: 'nameBn', label: MASTER_TEXT.nameBn },
        ...(parent === null ? [] : [{ key: 'parent', label: masterWordOf(parent) }]),
        ...(district ? [{ key: 'district', label: masterWordOf('districts') }] : []),
        ...(hasUnit ? [{ key: 'unit', label: MASTER_TEXT.commissionerate }] : []),
        { key: 'status', label: MASTER_TEXT.status },
        { key: 'open', label: MASTER_TEXT.row },
      ]}
      rows={items.map((row) => ({
        code: row.code,
        nameEn: <MasterName text={row.nameEn} />,
        nameBn: <MasterName text={row.nameBn} />,
        parent: refText(row.parent),
        district: refText(row.district),
        unit: refText(row.commissionerate),
        status: masterStatusText(row.active),
        open: <a href={masterRowHref(list, row.code)}>{MASTER_TEXT.open(row.code)}</a>,
      }))}
    />
  );
}
