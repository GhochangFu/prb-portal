// R1-28 central migration 0013_audit_read_index and drive migration 0009_audit_read_index: the
// (recorded_at, id) indexes of the audit log view. The audit tables stay INSERT-only.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { driveDb, withAdmin, withLogin } from './support/clients.js';
import { sqlState } from './support/errors.js';
import { APP_PASSWORD, startWorld, type World } from './support/world.js';

const APP = { user: 'prb_app', password: APP_PASSWORD };
const DATABASES = ['prb_central', driveDb('drive_a')];
const INDEXES = ['audit_change_recorded_at_id_idx', 'audit_event_recorded_at_id_idx'];

let world: World;

beforeAll(async () => {
  world = await startWorld();
  await world.drives('drive_a');
});

afterAll(async () => {
  await world.stop();
});

describe('the read indexes of the audit log', () => {
  it('R1-28 support: the read indexes exist in the central and the drive database', async () => {
    for (const database of DATABASES) {
      const rows = await withAdmin(world, database, async (client) => {
        const result = await client.query<{ indexname: string; indexdef: string }>(
          'select indexname, indexdef from pg_indexes where schemaname = \'public\' and indexname = any($1::text[]) order by indexname collate "C"',
          [INDEXES],
        );
        return result.rows;
      });
      expect(
        rows.map((row) => row.indexname),
        database,
      ).toEqual(INDEXES);
      for (const row of rows) {
        const table = row.indexname.startsWith('audit_event') ? 'audit_event' : 'audit_change';
        expect(row.indexdef, `${database} ${row.indexname}`).toBe(
          `CREATE INDEX ${row.indexname} ON public.${table} USING btree (recorded_at, id)`,
        );
      }
    }
  });

  it('R1-28 support: the audit tables stay INSERT-only', async () => {
    for (const database of DATABASES) {
      await withLogin(world, APP, database, async (app) => {
        const problems = await app.query(
          'select table_name, problem from audit_trigger_problems()',
        );
        expect(problems.rows, database).toEqual([]);
        for (const table of ['audit_event', 'audit_change']) {
          const rights = await app.query<{ privilege_type: string }>(
            "select privilege_type from information_schema.role_table_grants where grantee = 'prb_app' and table_schema = 'public' and table_name = $1 order by privilege_type collate \"C\"",
            [table],
          );
          expect(
            rights.rows.map((row) => row.privilege_type),
            `${database} ${table}`,
          ).toEqual(['INSERT', 'SELECT']);
        }
        await app.query(
          "insert into audit_event (actor_role, action) values ('system', 'test.read_index')",
        );
        expect(
          await sqlState(
            app.query("update audit_event set action = 'x' where action = 'test.read_index'"),
          ),
          database,
        ).toBe('42501');
        expect(
          await sqlState(app.query("delete from audit_event where action = 'test.read_index'")),
          database,
        ).toBe('42501');
        expect(await sqlState(app.query('update audit_change set reason = null')), database).toBe(
          '42501',
        );
        expect(await sqlState(app.query('delete from audit_change')), database).toBe('42501');
      });
    }
  });
});
