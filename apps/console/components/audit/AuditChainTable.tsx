// The chain status of each audit table (R1-28, design §14 points 3 and 4, lead decision Q2): the
// database, the table, the last anchor, the last check of audit_chain_check, its result in words
// and its reason. A chain with no check shows "No data". R1-65: the last anchor is the IST time of
// the newest anchored run row of the chain, with the words of the late warning when it is more
// than 2 hours old; "Not recorded" only when the chain has no anchored run row. R1-43: a check
// that started above seq 1 (a windowed check) shows the words of the rows it did not check.
import { ConsoleTable, StateBadge, t } from '@prb/ui';
import type { ReactElement } from 'react';
import type { AuditChainAnswer } from '../../lib/admin-api.server';
import { chainStatusLabel, formatIst } from '../../lib/audit-view';
import { AUDIT_TEXT } from '../../lib/messages';
import { chainTone } from '../../lib/state-tone';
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

function anchorCell(chain: Chain): ReactElement | string {
  if (chain.anchorState === 'not_recorded' || chain.lastAnchorAt === null) {
    return AUDIT_TEXT.notRecorded;
  }
  const time = formatIst(chain.lastAnchorAt);
  if (chain.anchorState !== 'stale') return time;
  return (
    <>
      {time}
      <br />
      <strong>{t('en', 'console.audit.anchorLate')}</strong>
    </>
  );
}

function checkCell(chain: Chain): ReactElement | string {
  const check = chain.lastCheck;
  if (check === null) return AUDIT_TEXT.noData;
  const time = formatIst(check.checkedAt);
  const first = check.firstCheckedSeq;
  if (first === null || !/^\d+$/.test(first) || BigInt(first) <= 1n) return time;
  return (
    <>
      {time}
      <br />
      {t('en', 'console.audit.rowsNotChecked', { seq: first })}
    </>
  );
}

export function AuditChainTable({ chains }: { chains: readonly Chain[] }): ReactElement {
  const first = chains[0];
  const central = first?.driveCode === null ? first.database : undefined;
  return (
    <ConsoleTable
      captionHidden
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
        anchor: anchorCell(chain),
        check: checkCell(chain),
        result: (
          <StateBadge tone={chainTone(chain.lastCheck?.status ?? '')}>
            {chainStatusLabel(chain.lastCheck?.status ?? null)}
          </StateBadge>
        ),
        reason: <AuditText text={reasonText(chain)} />,
      }))}
    />
  );
}
