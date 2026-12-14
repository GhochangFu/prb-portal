// The chain status of each audit table (R1-28, design §14 points 3 and 4, lead decision Q2): the
// database, the table, the last anchor ("Not recorded": the anchor job writes no database row),
// the last check of audit_chain_check, its result in words and its reason. A chain with no check
// shows "No data".
import { DataTable } from '@prb/ui';
import type { ReactElement } from 'react';
import type { AuditChainAnswer } from '../../lib/admin-api.server';
import { chainStatusLabel, formatIst } from '../../lib/audit-view';
import { AUDIT_TEXT } from '../../lib/messages';
import { AuditText } from './AuditEventTable';

type Chain = AuditChainAnswer['chains'][number];

// "Central" for the central database (the first database of the answer, with no drive code), the
// drive code for a drive, the database name for each other database (a check row of a database
// that is no longer a drive).
function databaseText(chain: Chain, central: string | undefined): string {
  if (chain.driveCode !== null) return chain.driveCode;
  return chain.database === central ? AUDIT_TEXT.central : chain.database;
}

function reasonText(chain: Chain): string | null {
  const check = chain.lastCheck;
  if (check === null) return AUDIT_TEXT.noData;
  if (check.reason === null) return null;
  return check.firstBrokenSeq === null
    ? check.reason
    : `${check.reason}${AUDIT_TEXT.firstBroken(check.firstBrokenSeq)}`;
}

export function AuditChainTable({ chains }: { chains: readonly Chain[] }): ReactElement {
  const first = chains[0];
  const central = first?.driveCode === null ? first.database : undefined;
  return (
    <DataTable
      caption={AUDIT_TEXT.chainsCaption}
      columns={[
        { key: 'database', label: AUDIT_TEXT.database },
        { key: 'table', label: AUDIT_TEXT.table },
        { key: 'anchor', label: AUDIT_TEXT.lastAnchor },
        { key: 'check', label: AUDIT_TEXT.lastCheck },
        { key: 'result', label: AUDIT_TEXT.result },
        { key: 'reason', label: AUDIT_TEXT.reason },
      ]}
      rows={chains.map((chain) => ({
        database: databaseText(chain, central),
        table: chain.table,
        anchor: AUDIT_TEXT.notRecorded,
        check: chain.lastCheck === null ? AUDIT_TEXT.noData : formatIst(chain.lastCheck.checkedAt),
        result: chainStatusLabel(chain.lastCheck?.status ?? null),
        reason: <AuditText text={reasonText(chain)} />,
      }))}
    />
  );
}
