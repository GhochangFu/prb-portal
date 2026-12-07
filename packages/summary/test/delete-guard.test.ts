// R1-42: the statistics job (prb_app, role system, no reason) still deletes the rows of a group
// with no application, and the test helper privilegedChange (prb_migrator) deletes with a reason.
// audit_change records the actor of each delete.
import { driveDb, withAdmin, type AuditWorld } from '@prb/test-world';
import { sql } from 'kysely';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { runDriveStatistics } from '../src/index.js';
import {
  PRIVILEGED_REASON,
  recordingLogger,
  startSummaryWorld,
  type SummaryWorld,
} from './support/world.js';

const CENTRAL = 'prb_central';
const DRIVE_A = driveDb('drive_a');

interface ChangeRow {
  table_name: string;
  operation: string;
  db_user: string;
  actor_id: string | null;
  actor_role: string | null;
  reason: string | null;
}

let sw: SummaryWorld;
let world: AuditWorld;

beforeAll(async () => {
  sw = await startSummaryWorld();
  world = sw.world;
  await sw.stateB1();
});

afterAll(async () => {
  await world.stop();
});

async function lastId(database: string): Promise<number> {
  return withAdmin(world, database, async (c) => {
    const r = await c.query<{ id: number }>(
      'select coalesce(max(id), 0)::int as id from audit_change',
    );
    return r.rows[0]?.id ?? 0;
  });
}

async function deletesAfter(database: string, id: number, table: string): Promise<ChangeRow[]> {
  return withAdmin(world, database, async (c) => {
    const r = await c.query<ChangeRow>(
      "select table_name, operation, db_user, actor_id, actor_role, reason from audit_change where id > $1 and table_name = $2 and operation = 'DELETE' order by id",
      [id, table],
    );
    return r.rows;
  });
}

describe('R1-42 the delete guard and the summary jobs', () => {
  it('TC-R1-42-14 (statistics job) the job deletes a group with no application, as role system', async () => {
    // A group of drive_a with no application, written with a context.
    await withAdmin(world, CENTRAL, async (c) => {
      await c.query('begin');
      await c.query(
        "select set_config('prb.actor_id', 'test-actor', true), set_config('prb.actor_role', 'system', true), set_config('prb.reason', 'test setup', true)",
      );
      await c.query(
        "insert into drive_statistic (drive_code, stage, gender, application_count) values ('drive_a', 'no-such-stage', 'M', 3)",
      );
      await c.query('commit');
    });
    const before = await lastId(CENTRAL);
    const log = recordingLogger();
    const result = await runDriveStatistics({
      centralDatabaseUrl: world.appUrl,
      logger: log.logger,
    });
    const entry = result.entries.find((e) => e.drive === 'drive_a');
    expect(entry?.status).toBe('calculated');
    // Only the group with no application is deleted.
    expect(entry?.deleted).toBe(1);
    const rows = await deletesAfter(CENTRAL, before, 'drive_statistic');
    expect(rows.length).toBe(entry?.deleted);
    for (const row of rows) {
      expect(row).toMatchObject({
        db_user: 'prb_app',
        actor_role: 'system',
        actor_id: 'drive-statistics',
        reason: null,
      });
    }
  });

  it('TC-R1-42-63 (3) privilegedChange deletes as prb_migrator with a reason', async () => {
    const applicationNo = await withAdmin(world, DRIVE_A, async (c) => {
      const r = await c.query<{ no: string }>(
        'select application_no as no from application order by id limit 1',
      );
      return r.rows[0]?.no ?? '';
    });
    expect(applicationNo).not.toBe('');
    const before = await lastId(DRIVE_A);
    await sw.privilegedChange(DRIVE_A, applicationNo, async (trx) => {
      await sql`delete from application where application_no = ${applicationNo}`.execute(trx);
    });
    const rows = await deletesAfter(DRIVE_A, before, 'application');
    expect(rows).toEqual([
      {
        table_name: 'application',
        operation: 'DELETE',
        db_user: 'prb_migrator',
        actor_id: 'cand-0001',
        actor_role: 'candidate',
        reason: PRIVILEGED_REASON,
      },
    ]);
  });
});
