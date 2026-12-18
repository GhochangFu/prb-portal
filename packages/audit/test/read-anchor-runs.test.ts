// R1-65: the read of the run rows of the anchor job for the chain status (plan D8): 1 statement
// with 2 lateral reads for each chain, the newest anchored row and the newest row of the chain. A
// run_failed row has no database and no table, so it belongs to no chain. The audit world of
// packages/audit/test stands for W: drive_a for kpsi26 (plan change of TC-R1-65-17 and 18).
import { startAuditWorld, type AuditWorld } from '@prb/test-world';
import type { Kysely } from 'kysely';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { buildChainStatus, readLastAnchorRuns, type AuditReadDatabase } from '../src/index.js';
import { CENTRAL, DRIVE_A } from './support/audit-reset.js';
import { R1, R1_UTC, seedRun } from './support/run-world.js';

let world: AuditWorld;
let db: Kysely<unknown>;

beforeAll(async () => {
  world = await startAuditWorld();
  await world.stateA();
  db = world.appDb(CENTRAL);
});

afterAll(async () => {
  await world.stop();
});

beforeEach(async () => {
  await world.guardOff(CENTRAL, (admin) => admin.query('truncate audit_anchor_run'));
});

const CHAINS = [
  { database: CENTRAL, table: 'audit_event' },
  { database: CENTRAL, table: 'audit_change' },
  { database: DRIVE_A, table: 'audit_event' },
  { database: DRIVE_A, table: 'audit_change' },
] as const;

describe('the read of the run rows (R1-65)', () => {
  it('TC-R1-65-17 (read) the newest anchored row and the newest row of each chain', async () => {
    await seedRun(world, [
      { database_name: CENTRAL, table_name: 'audit_event', status: 'anchored', last_seq: '5' },
      {
        database_name: DRIVE_A,
        table_name: 'audit_event',
        status: 'failed',
        error_code: 'table_failed',
      },
      // An empty anchor: anchored with last_seq null.
      { database_name: DRIVE_A, table_name: 'audit_change', status: 'anchored' },
    ]);
    expect(await readLastAnchorRuns(db, CHAINS)).toStrictEqual([
      {
        databaseName: CENTRAL,
        tableName: 'audit_event',
        lastAnchorAt: R1_UTC,
        lastRunStatus: 'anchored',
      },
      { databaseName: CENTRAL, tableName: 'audit_change', lastAnchorAt: null, lastRunStatus: null },
      {
        databaseName: DRIVE_A,
        tableName: 'audit_event',
        lastAnchorAt: null,
        lastRunStatus: 'failed',
      },
      {
        databaseName: DRIVE_A,
        tableName: 'audit_change',
        lastAnchorAt: R1_UTC,
        lastRunStatus: 'anchored',
      },
    ]);
    expect(await readLastAnchorRuns(db, [])).toStrictEqual([]);
  });

  it('TC-R1-65-18 (read) a run_failed row belongs to no chain', async () => {
    await seedRun(world, [
      {
        database_name: CENTRAL,
        table_name: 'audit_event',
        status: 'anchored',
        last_seq: '5',
        run_at: R1,
      },
    ]);
    await seedRun(world, [
      { status: 'run_failed', error_code: 'storage_error', run_at: '2026-12-17T06:00:00.000Z' },
    ]);
    const chains = [{ database: CENTRAL, table: 'audit_event' }];
    const runs = await readLastAnchorRuns(db, chains);
    expect(runs).toStrictEqual([
      {
        databaseName: CENTRAL,
        tableName: 'audit_event',
        lastAnchorAt: R1_UTC,
        lastRunStatus: 'anchored',
      },
    ]);
    const central: AuditReadDatabase[] = [
      { database: CENTRAL, driveCode: null, host: null, port: null },
    ];
    const [chain] = buildChainStatus(
      central,
      [],
      runs,
      new Date('2026-12-17T06:35:00.001Z'),
    ).chains;
    expect(chain).toMatchObject({
      lastAnchorAt: R1_UTC,
      anchorState: 'stale',
      lastRunStatus: 'anchored',
    });
  });
});
