// R1-42 migration 0005: the person of a privileged delete in a migration file, in releaseClaim and in
// the test helpers (they set the context).
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createDriveDatabase, migrateAllDrives } from '../src/index.js';
import { RELEASE_CLAIM_REASON } from '../src/registry.js';
import { withTestActor } from './support/actor.js';
import { driveDb, withAdmin, withLogin } from './support/clients.js';
import { rejection } from './support/errors.js';
import { testFolder } from './support/folders.js';
import { APP_PASSWORD, MIGRATOR_PASSWORD, startWorld, type World } from './support/world.js';

const CENTRAL = 'prb_central';
const DRIVE_A = driveDb('drive_a');
const APP = { user: 'prb_app', password: APP_PASSWORD };
const MIGRATOR = { user: 'prb_migrator', password: MIGRATOR_PASSWORD };

let world: World;

beforeAll(async () => {
  world = await startWorld();
});

afterAll(async () => {
  await world.stop();
});

async function historyNames(database: string): Promise<string[]> {
  return withAdmin(world, database, async (c) => {
    const r = await c.query<{ name: string }>(
      'select name from schema_migration order by name collate "C"',
    );
    return r.rows.map((row) => row.name);
  });
}

async function lastChangeId(database: string): Promise<string> {
  return withAdmin(world, database, async (c) => {
    const r = await c.query<{ id: string }>(
      'select coalesce(max(id), 0)::text as id from audit_change',
    );
    return r.rows[0]?.id ?? '0';
  });
}

interface ChangeRow {
  table_name: string;
  operation: string;
  db_user: string;
  actor_id: string | null;
  actor_role: string | null;
  reason: string | null;
  row_key: unknown;
}

async function changesAfter(database: string, id: string): Promise<ChangeRow[]> {
  return withAdmin(world, database, async (c) => {
    const r = await c.query<ChangeRow>(
      'select table_name, operation, db_user, actor_id, actor_role, reason, row_key from audit_change where id > $1::bigint order by id',
      [id],
    );
    return r.rows;
  });
}

async function insertApplications(...numbers: string[]): Promise<void> {
  await withLogin(world, APP, DRIVE_A, async (app) => {
    await withTestActor(app, async () => {
      for (const no of numbers) {
        await app.query('insert into application (application_no, name) values ($1, $2)', [
          no,
          'Rahim Sk',
        ]);
      }
    });
  });
}

describe('R1-42 a delete in a migration file', () => {
  it('TC-R1-42-60 a TRUNCATE in a migration file needs the context in the file', async () => {
    await world.drives('drive_a', 'drive_b');
    await insertApplications('A-0001', 'A-0002');
    const first = await migrateAllDrives({
      url: world.migratorUrl,
      migrationsDir: await testFolder('drive', {
        // R1-16 (review fix 6): application_draft has a foreign key to application.
        // R1-17: application_document and application_message also have one. R1-68: also
        // application_hold. R1-22: also application_edit.
        '9254_test_truncate_no_context':
          'truncate application, application_document, application_draft, application_edit, application_hold, application_message',
      }),
    });
    expect(first).toMatchObject({
      status: 'failed',
      failedDrive: 'drive_a',
      reason: 'migration_failed',
      sqlState: '42501',
    });
    expect(await historyNames(DRIVE_A)).not.toContain('9254_test_truncate_no_context');
    const count = async (): Promise<number> =>
      withAdmin(world, DRIVE_A, async (c) => {
        const r = await c.query<{ n: number }>('select count(*)::int as n from application');
        return r.rows[0]?.n ?? -1;
      });
    expect(await count()).toBe(2);

    await world.drives('drive_a', 'drive_b');
    await insertApplications('A-0001', 'A-0002');
    const before = await lastChangeId(DRIVE_A);
    const older = async (): Promise<number> =>
      withAdmin(world, DRIVE_A, async (c) => {
        const r = await c.query<{ n: number }>(
          'select count(*)::int as n from audit_change where id <= $1::bigint',
          [before],
        );
        return r.rows[0]?.n ?? -1;
      });
    const olderCount = await older();
    expect(olderCount).toBeGreaterThan(0);
    const second = await migrateAllDrives({
      url: world.migratorUrl,
      migrationsDir: await testFolder('drive', {
        '9255_test_truncate_context':
          "select set_config('prb.actor_role', 'system', true), set_config('prb.reason', 'migration 9255 cleanup', true); truncate application, application_document, application_draft, application_edit, application_hold, application_message",
      }),
    });
    expect(second).toMatchObject({ status: 'ok' });
    expect(await count()).toBe(0);
    const rows = (await changesAfter(DRIVE_A, before)).filter(
      (r) => r.table_name === 'application',
    );
    expect(rows).toEqual([
      expect.objectContaining({
        operation: 'TRUNCATE',
        db_user: 'prb_migrator',
        actor_role: 'system',
        actor_id: null,
        reason: 'migration 9255 cleanup',
      }),
    ]);
    // The older audit_change rows stay.
    expect(await older()).toBe(olderCount);
  });

  it('TC-R1-42-69 the context of a migration file does not carry to the next file of the run', async () => {
    await world.drives('drive_a', 'drive_b');
    await insertApplications('A-0001', 'A-0002');
    const before = await lastChangeId(DRIVE_A);
    const result = await migrateAllDrives({
      url: world.migratorUrl,
      migrationsDir: await testFolder('drive', {
        '9256_test_delete_context':
          "select set_config('prb.actor_role', 'system', true), set_config('prb.reason', 'migration 9256 cleanup', true); delete from application where application_no = 'A-0001'",
        '9257_test_delete_no_context': "delete from application where application_no = 'A-0002'",
      }),
    });
    expect(result).toMatchObject({
      status: 'failed',
      failedDrive: 'drive_a',
      migration: '9257_test_delete_no_context',
      reason: 'migration_failed',
      sqlState: '42501',
    });
    // The run is 1 transaction: both files roll back.
    const history = await historyNames(DRIVE_A);
    expect(history).not.toContain('9256_test_delete_context');
    expect(history).not.toContain('9257_test_delete_no_context');
    const left = await withAdmin(world, DRIVE_A, async (c) => {
      const r = await c.query<{ no: string }>(
        'select application_no as no from application order by application_no',
      );
      return r.rows.map((row) => row.no);
    });
    expect(left).toEqual(['A-0001', 'A-0002']);
    expect(await changesAfter(DRIVE_A, before)).toEqual([]);
  });
});

describe('R1-42 releaseClaim and the test helpers', () => {
  // An orphan drive database: the full schema and the row O-0001, but no registry row.
  async function orphan(code: string): Promise<void> {
    await world.drives(code);
    await withLogin(world, APP, driveDb(code), async (app) => {
      await withTestActor(app, () =>
        app.query("insert into application (application_no, name) values ('O-0001', 'Old')"),
      );
    });
    await withAdmin(world, CENTRAL, async (client) => {
      await withTestActor(client, () =>
        client.query('delete from drive_database where drive_code = $1', [code]),
      );
    });
  }

  it('TC-R1-42-61 releaseClaim deletes its claim row with the role system and a reason', async () => {
    await orphan('si26');
    for (let call = 0; call < 2; call += 1) {
      const before = await lastChangeId(CENTRAL);
      const error = await rejection(
        createDriveDatabase({ code: 'si26' }, { url: world.migratorUrl }),
      );
      expect(error).toMatchObject({ name: 'DriveExistsError', code: 'drive_exists' });
      const rows = (await changesAfter(CENTRAL, before)).filter(
        (r) => r.table_name === 'drive_database',
      );
      expect(rows.map((r) => r.operation)).toEqual(['INSERT', 'DELETE']);
      expect(rows[1]).toMatchObject({
        row_key: { drive_code: 'si26' },
        db_user: 'prb_migrator',
        actor_role: 'system',
        actor_id: null,
      });
      expect(rows[1]?.reason).toBe(RELEASE_CLAIM_REASON);
      const left = await withAdmin(world, CENTRAL, async (c) =>
        c.query("select 1 from drive_database where drive_code = 'si26'"),
      );
      expect(left.rows).toEqual([]);
    }
  });

  it('TC-R1-42-63 the test helpers set the context for a delete', async () => {
    await world.drives('drive_a');
    await insertApplications('A-0001');
    const before = await lastChangeId(DRIVE_A);
    await withLogin(world, MIGRATOR, DRIVE_A, (c) =>
      withTestActor(c, () => c.query("delete from application where application_no = 'A-0001'")),
    );
    const rows = (await changesAfter(DRIVE_A, before)).filter(
      (r) => r.table_name === 'application',
    );
    expect(rows).toEqual([
      expect.objectContaining({
        operation: 'DELETE',
        actor_id: 'test-actor',
        actor_role: 'system',
        reason: expect.any(String) as unknown,
      }),
    ]);
    // orphan() makes the databases again, so each audit_change row of prb_central is new.
    await orphan('si27');
    const deletes = (await changesAfter(CENTRAL, '0')).filter(
      (r) => r.table_name === 'drive_database' && r.operation === 'DELETE',
    );
    expect(deletes).toHaveLength(1);
    expect(deletes[0]?.actor_role).not.toBeNull();
    expect(deletes[0]?.reason).not.toBeNull();
  });
});
