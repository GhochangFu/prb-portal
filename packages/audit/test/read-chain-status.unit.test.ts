// R1-28: the chain status of the audit view (lead decision Q2): the admin group reads no store.
// R1-65: the last anchor time of each chain comes from the run rows of the anchor job
// (audit_anchor_run), and a chain whose last anchor is more than 2 hours old is stale.
import { readFile } from 'node:fs/promises';
import { describe, expect, it } from 'vitest';
import {
  ANCHOR_STALE_MS,
  buildChainStatus,
  type AuditAnchorRunLast,
  type AuditChainCheck,
  type AuditReadDatabase,
} from '../src/index.js';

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
    firstCheckedSeq: null,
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
    firstCheckedSeq: null,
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
    firstCheckedSeq: null,
  },
];

const READ_AT = new Date('2026-12-17T05:00:00.000Z');
const R1_UTC = '2026-12-17T04:35:00.000Z';

describe('the chain status of the audit view', () => {
  it('TC-R1-28-60: the chain status gives the anchor time as not recorded for each chain', async () => {
    // R1-65 change: with no run row each chain is not_recorded; the source is the run table.
    const status = buildChainStatus(DATABASES, CHECKS, [], READ_AT);
    expect(status.anchorSource).toBe('run_table');
    expect(status.chains).toHaveLength(6);
    for (const chain of status.chains) {
      expect(chain.lastAnchorAt).toBeNull();
      expect(chain.anchorState).toBe('not_recorded');
      expect(chain.lastRunStatus).toBeNull();
    }
    expect(buildChainStatus.length).toBe(4);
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
      firstCheckedSeq: null,
    };
    const status = buildChainStatus(DATABASES, [...CHECKS, orphan], [], READ_AT);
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
      firstCheckedSeq: null,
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
      anchorState: 'not_recorded',
      lastRunStatus: null,
      lastCheck: {
        checkedAt: '2026-12-08T09:10:00.000Z',
        status: 'broken',
        reason: 'anchor_orphan',
        checkedRows: null,
        lastSeq: null,
        firstBrokenSeq: null,
        firstCheckedSeq: null,
      },
    });
  });

  it('TC-R1-65-17 the status has the last anchor time, the state and the last run status of each chain', () => {
    // The newest values of each chain, as readLastAnchorRuns gives them. prb_central/audit_change
    // has no run row.
    const runs: AuditAnchorRunLast[] = [
      {
        databaseName: 'prb_central',
        tableName: 'audit_event',
        lastAnchorAt: R1_UTC,
        lastRunStatus: 'anchored',
      },
      {
        databaseName: 'prb_drive_kpsi26',
        tableName: 'audit_event',
        lastAnchorAt: null,
        lastRunStatus: 'failed',
      },
      // An empty anchor (last_seq null) is an anchor.
      {
        databaseName: 'prb_drive_kpsi26',
        tableName: 'audit_change',
        lastAnchorAt: R1_UTC,
        lastRunStatus: 'anchored',
      },
    ];
    const status = buildChainStatus(DATABASES.slice(0, 2), [], runs, READ_AT);
    expect(status.anchorSource).toBe('run_table');
    expect(
      status.chains.map((chain) => [
        chain.database,
        chain.table,
        chain.lastAnchorAt,
        chain.anchorState,
        chain.lastRunStatus,
      ]),
    ).toStrictEqual([
      ['prb_central', 'audit_event', R1_UTC, 'recent', 'anchored'],
      ['prb_central', 'audit_change', null, 'not_recorded', null],
      ['prb_drive_kpsi26', 'audit_event', null, 'not_recorded', 'failed'],
      ['prb_drive_kpsi26', 'audit_change', R1_UTC, 'recent', 'anchored'],
    ]);
  });

  it('TC-R1-65-18 stale is more than 2 hours', () => {
    expect(ANCHOR_STALE_MS).toBe(7_200_000);
    const runs: AuditAnchorRunLast[] = [
      {
        databaseName: 'prb_central',
        tableName: 'audit_event',
        lastAnchorAt: R1_UTC,
        lastRunStatus: 'anchored',
      },
    ];
    const central = DATABASES.slice(0, 1);
    const cases: [string, string][] = [
      ['2026-12-17T04:35:00.000Z', 'recent'], // (a)
      ['2026-12-17T06:35:00.000Z', 'recent'], // (b) exactly 2 hours is not more than 2 hours
      ['2026-12-17T06:35:00.001Z', 'stale'], // (c)
      ['2026-12-17T04:34:59.999Z', 'recent'], // (d) a run time after the read time
    ];
    for (const [readAt, state] of cases) {
      const [chain] = buildChainStatus(central, [], runs, new Date(readAt)).chains;
      expect(chain?.lastAnchorAt, readAt).toBe(R1_UTC);
      expect(chain?.anchorState, readAt).toBe(state);
    }
  });
});
