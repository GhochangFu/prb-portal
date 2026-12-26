// The audit acceptance test of direct SQL (R1-36, design 14.2): a change that a person makes with
// SQL, not with the portal, shows in the audit log with the login of that person. The
// changes of each table are in audit-acceptance-tables.test.ts.
import {
  APP,
  MIGRATOR,
  SQL_WRITER_1,
  driveDb,
  sqlState,
  startAuditWorld,
  withAdmin,
  withLogin,
  type AuditWorld,
  type Login,
} from '@prb/test-world';
import type pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { auditReader, type AuditReader } from './audit-acceptance-world.js';

const CENTRAL = 'prb_central';
const DRIVE = driveDb('drive_a');
const DATABASES = [CENTRAL, DRIVE];

let world: AuditWorld;
let reader: AuditReader;

beforeAll(async () => {
  world = await startAuditWorld();
  await world.stateA();
  reader = auditReader(world);
});

afterAll(async () => {
  await world.stop();
});

function superuser(): Login {
  const url = new URL(world.adminUrl);
  return { user: url.username, password: decodeURIComponent(url.password) };
}

type Run = (client: pg.Client) => Promise<unknown>;
const DELETES: Run[] = [
  (client) => client.query('delete from application'),
  (client) => client.query('truncate application cascade'),
];
const AUDIT_CHANGES: Run[] = [
  (client) => client.query("update public.audit_event set request_id = 'x'"),
  (client) => client.query('delete from public.audit_event'),
  (client) => client.query('truncate public.audit_event'),
  (client) => client.query("update public.audit_change set request_id = 'x'"),
  (client) => client.query('delete from public.audit_change'),
  (client) => client.query('truncate public.audit_change'),
];

describe('direct SQL in the audit log', () => {
  it('TC-R1-36-14 a change with psql shows in the view with the login of the person', async () => {
    await withAdmin(world, DRIVE, (client) =>
      client.query("insert into application (application_no, name) values ('A-0036', 'Test Name')"),
    );
    await world.sqlWriter1();
    await reader.fresh();
    const update =
      "update application set payment_state = 'paid' where application_no = 'A-0036';\n";
    const result = await world.psql(SQL_WRITER_1, DRIVE, update);
    expect(result.exitCode, result.output).toBe(0);
    const root = superuser();
    const byRoot = await world.psql(
      root,
      DRIVE,
      "update application set name = 'Other Name' where application_no = 'A-0036';\n",
    );
    expect(byRoot.exitCode, byRoot.output).toBe(0);

    const { events, changes } = await reader.fresh();
    expect(events).toEqual([]); // SQL has no action of the portal
    const shown = changes.filter((change) => change.tableName === 'application');
    expect(shown.map((change) => [change.operation, change.dbUser, change.database])).toEqual([
      ['UPDATE', SQL_WRITER_1.user, DRIVE],
      ['UPDATE', root.user, DRIVE],
    ]);
    expect(shown[0]?.oldRowText).not.toContain('"paid"');
    expect(shown[0]?.newRowText).toContain('"paid"');
    expect(shown[1]?.oldRowText).toContain('Test Name');
    expect(shown[1]?.newRowText).toContain('Other Name');
  });

  it('TC-R1-36-15 (a) a DELETE and a TRUNCATE with no actor are refused', async () => {
    await withAdmin(world, DRIVE, (client) =>
      client.query("insert into application (application_no, name) values ('A-0037', 'Test Name')"),
    );
    for (const run of DELETES) {
      const bySql = (client: pg.Client): Promise<unknown> => sqlState(run(client));
      expect(await withAdmin(world, DRIVE, bySql)).toBe('42501');
      expect(await withLogin(world, MIGRATOR, DRIVE, bySql)).toBe('42501');
    }
    const left = await withAdmin(world, DRIVE, (client) =>
      client.query("select from application where application_no = 'A-0037'"),
    );
    expect(left.rowCount).toBe(1);
  });

  it.each(DATABASES)(
    'TC-R1-36-15 (b) no login can change or delete a row of the audit log of %s',
    async (database) => {
      const count = (): Promise<unknown> =>
        withAdmin(world, database, async (client) => {
          const result = await client.query<{ events: string; changes: string }>(
            'select (select count(*) from public.audit_event) as events, (select count(*) from public.audit_change) as changes',
          );
          return result.rows;
        });
      const before = await count();
      for (const run of AUDIT_CHANGES) {
        const bySql = (client: pg.Client): Promise<unknown> => sqlState(run(client));
        for (const state of [
          await withAdmin(world, database, bySql),
          await withLogin(world, MIGRATOR, database, bySql),
          await withLogin(world, APP, database, bySql),
        ]) {
          expect(state).toBe('42501');
        }
      }
      expect(await count()).toEqual(before);
    },
  );

  it('TC-R1-36-16 a read with SQL does not show: pgaudit is not there before R1-33', async () => {
    await reader.fresh();
    await withAdmin(world, DRIVE, (client) => client.query('select name from application'));
    expect(await reader.fresh()).toEqual({ events: [], changes: [] });
    // When R1-33 adds pgaudit, this test fails on purpose: then prove the reads here.
    for (const database of DATABASES) {
      const settings = await withAdmin(world, database, (client) =>
        client.query<{ libraries: string; extensions: string }>(
          "select current_setting('shared_preload_libraries') as libraries, (select count(*)::text from pg_extension where extname = 'pgaudit') as extensions",
        ),
      );
      expect(settings.rows[0]?.libraries, database).not.toContain('pgaudit');
      expect(settings.rows[0]?.extensions, database).toBe('0');
    }
  });
});
