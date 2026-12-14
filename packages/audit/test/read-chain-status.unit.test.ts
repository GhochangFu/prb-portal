// R1-28: the chain status of the audit view (lead decision Q2): the admin group reads no store, so
// each chain has the anchor time 'not_recorded'.
import { readFile } from 'node:fs/promises';
import { describe, expect, it } from 'vitest';
import { buildChainStatus, type AuditChainCheck, type AuditReadDatabase } from '../src/index.js';

const DATABASES: AuditReadDatabase[] = [
  { database: 'prb_central', driveCode: null, host: null, port: null },
  { database: 'prb_drive_kpsi26', driveCode: 'kpsi26', host: 'db.test', port: 5432 },
  { database: 'prb_drive_wbpc26', driveCode: 'wbpc26', host: 'db.test', port: 5432 },
];

// The checks of TC-R1-28-58 (the newest check of each chain).
const CHECKS: AuditChainCheck[] = [
  {
    databaseName: 'prb_central',
    tableName: 'audit_event',
    checkedAt: '2026-12-08T09:10:00.000Z',
    status: 'ok',
    reason: null,
    checkedRows: '510',
    lastSeq: '510',
    firstBrokenSeq: null,
  },
  {
    databaseName: 'prb_drive_kpsi26',
    tableName: 'audit_change',
    checkedAt: '2026-12-08T09:10:00.000Z',
    status: 'broken',
    reason: 'prev_hash_mismatch',
    checkedRows: null,
    lastSeq: null,
    firstBrokenSeq: '42',
  },
  {
    databaseName: 'prb_drive_wbpc26',
    tableName: 'audit_event',
    checkedAt: '2026-12-08T09:10:00.000Z',
    status: 'unavailable',
    reason: null,
    checkedRows: null,
    lastSeq: null,
    firstBrokenSeq: null,
  },
];

describe('the chain status of the audit view', () => {
  it('TC-R1-28-60: the chain status gives the anchor time as not recorded for each chain', async () => {
    const status = buildChainStatus(DATABASES, CHECKS);
    expect(status.anchorSource).toBe('none');
    expect(status.chains).toHaveLength(6);
    for (const chain of status.chains) {
      expect(chain.lastAnchorAt).toBeNull();
      expect(chain.anchorTime).toBe('not_recorded');
    }
    expect(buildChainStatus.length).toBe(2);
    const source = await readFile(new URL('../src/read/chain-status.ts', import.meta.url), 'utf8');
    expect(source).not.toContain('readAnchors');
    expect(source).not.toContain('AuditStore');
    expect(source).not.toContain('S3');
  });

  it('R1-28 support: the order of the entries and an orphan check', () => {
    const orphan: AuditChainCheck = {
      databaseName: 'prb_drive_old25',
      tableName: 'audit_event',
      checkedAt: '2026-12-08T09:10:00.000Z',
      status: 'broken',
      reason: 'anchor_orphan',
      checkedRows: null,
      lastSeq: null,
      firstBrokenSeq: null,
    };
    const status = buildChainStatus(DATABASES, [...CHECKS, orphan]);
    expect(
      status.chains.map((chain) => [chain.database, chain.driveCode, chain.table]),
    ).toStrictEqual([
      ['prb_central', null, 'audit_event'],
      ['prb_central', null, 'audit_change'],
      ['prb_drive_kpsi26', 'kpsi26', 'audit_event'],
      ['prb_drive_kpsi26', 'kpsi26', 'audit_change'],
      ['prb_drive_wbpc26', 'wbpc26', 'audit_event'],
      ['prb_drive_wbpc26', 'wbpc26', 'audit_change'],
      ['prb_drive_old25', null, 'audit_event'],
    ]);
    expect(status.chains[0]?.lastCheck).toStrictEqual({
      checkedAt: '2026-12-08T09:10:00.000Z',
      status: 'ok',
      reason: null,
      checkedRows: '510',
      lastSeq: '510',
      firstBrokenSeq: null,
    });
    expect(status.chains[1]?.lastCheck).toBeNull();
    expect(status.chains[3]?.lastCheck).toMatchObject({
      status: 'broken',
      reason: 'prev_hash_mismatch',
      firstBrokenSeq: '42',
    });
    expect(status.chains[4]?.lastCheck).toMatchObject({ status: 'unavailable' });
    expect(status.chains[6]).toStrictEqual({
      database: 'prb_drive_old25',
      driveCode: null,
      table: 'audit_event',
      lastAnchorAt: null,
      anchorTime: 'not_recorded',
      lastCheck: {
        checkedAt: '2026-12-08T09:10:00.000Z',
        status: 'broken',
        reason: 'anchor_orphan',
        checkedRows: null,
        lastSeq: null,
        firstBrokenSeq: null,
      },
    });
  });
});
