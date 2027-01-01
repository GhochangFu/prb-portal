// R1-42 migration 0005: a DELETE and a TRUNCATE with the audit context record the person in
// audit_change (the actor columns of the prb.* settings, for each login). INSERT and UPDATE do not
// change. The tests that need withAudit are in @prb/audit and @prb/summary.
import { testPassword } from '@prb/testing';
import type pg from 'pg';
import { beforeEach, describe, expect, it } from 'vitest';
import { withAdmin, withLogin } from './support/clients.js';
import { rejection } from './support/errors.js';
import { createLogin } from './support/sql.js';
import {
  ACTOR_NULLS,
  CENTRAL,
  CTX_T,
  DELETE_A1,
  DRIVE_A,
  RS,
  TRUNCATE_OUTBOX,
  changesAfter,
  count,
  expectRefused,
  inTx,
  lastChangeId,
  login,
  seed,
  setCtx,
  statisticId,
  su,
  useGuardWorld,
  withClient,
  rowCount,
  world,
  type Run,
} from './support/delete-guard.js';

const delStatistic =
  (id: string | undefined): Run =>
  (k) =>
    k.query('delete from drive_statistic where id = $1::bigint', [id]);

useGuardWorld();

describe('R1-42 DELETE and TRUNCATE with the context', () => {
  beforeEach(seed);

  it('TC-R1-42-16 prb_migrator deletes with a manual context, and audit_change has the person', async () => {
    const before = await lastChangeId(CENTRAL);
    await withClient('mig', CENTRAL, async (c) => {
      const r = await inTx(c, { id: 'adm-0007', role: 'super_admin', reason: RS }, (k) =>
        k.query("delete from drive_database where drive_code = 'drive_z'"),
      );
      expect(r.rowCount).toBe(1);
    });
    const rows = await changesAfter(CENTRAL, before);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      ...ACTOR_NULLS,
      table_name: 'drive_database',
      operation: 'DELETE',
      row_key: { drive_code: 'drive_z' },
      db_user: 'prb_migrator',
      actor_id: 'adm-0007',
      actor_role: 'super_admin',
      reason: RS,
    });
  });

  it('TC-R1-42-17 the superuser truncates with a manual context', async () => {
    const outbox = await count(DRIVE_A, (k) =>
      k.query<{ n: number }>('select (select count(*) from summary_outbox)::int as n'),
    );
    const before = await lastChangeId(DRIVE_A);
    await withClient('su', DRIVE_A, async (c) => {
      // R1-16 (review fix 6): application_draft has a foreign key to application. R1-17: also
      // application_document and application_message. R1-68: also application_hold. R1-22: also
      // application_edit.
      await inTx(c, { id: 'adm-0007', role: 'super_admin', reason: RS }, (k) =>
        k.query(
          'truncate application, application_document, application_draft, application_edit, application_hold, application_message',
        ),
      );
    });
    expect(
      await count(DRIVE_A, (k) =>
        k.query<{ n: number }>('select (select count(*) from application)::int as n'),
      ),
    ).toBe(0);
    expect(
      await count(DRIVE_A, (k) =>
        k.query<{ n: number }>('select (select count(*) from summary_outbox)::int as n'),
      ),
    ).toBe(outbox);
    const all = await changesAfter(DRIVE_A, before);
    // 1 TRUNCATE row for each table of the statement.
    expect(all.map((row) => row.table_name).sort()).toEqual([
      'application',
      'application_document',
      'application_draft',
      'application_edit',
      'application_hold',
      'application_message',
    ]);
    const rows = all.filter((row) => row.table_name === 'application');
    expect(rows[0]).toMatchObject({
      table_name: 'application',
      operation: 'TRUNCATE',
      row_key: null,
      old_row: null,
      new_row: null,
      db_user: su,
      actor_id: 'adm-0007',
      actor_role: 'super_admin',
      reason: RS,
    });
  });

  it('TC-R1-42-19 the superuser deletes 2 rows with a manual context', async () => {
    const before = await lastChangeId(CENTRAL);
    await withClient('su', CENTRAL, async (c) => {
      const r = await inTx(c, { id: 'adm-0008', role: 'prb_admin', reason: RS }, (k) =>
        k.query("delete from drive_statistic where drive_code = 'drive_a'"),
      );
      expect(r.rowCount).toBe(2);
    });
    const rows = await changesAfter(CENTRAL, before);
    expect(rows).toHaveLength(2);
    for (const row of rows) {
      expect(row).toMatchObject({
        table_name: 'drive_statistic',
        operation: 'DELETE',
        db_user: su,
        actor_id: 'adm-0008',
        actor_role: 'prb_admin',
        reason: RS,
      });
    }
  });

  it('TC-R1-42-20 a DELETE records all 7 settings of the context', async () => {
    const before = await lastChangeId(CENTRAL);
    await withClient('mig', CENTRAL, async (c) => {
      await c.query('begin');
      await c.query(
        "select set_config('prb.actor_id', 'adm-0007', true), set_config('prb.actor_role', 'super_admin', true), set_config('prb.ip', '2001:db8::5', true), set_config('prb.device', 'psql 16', true), set_config('prb.request_id', 'ops-2026-12-07-1', true), set_config('prb.reason', $1, true), set_config('prb.order_no', 'PRB/2026/17', true)",
        [RS],
      );
      await c.query("delete from drive_database where drive_code = 'drive_z'");
      await c.query('commit');
    });
    const rows = await changesAfter(CENTRAL, before);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      db_user: 'prb_migrator',
      actor_id: 'adm-0007',
      actor_role: 'super_admin',
      ip: '2001:db8::5',
      device: 'psql 16',
      request_id: 'ops-2026-12-07-1',
      reason: RS,
      order_no: 'PRB/2026/17',
    });
  });

  it('TC-R1-42-21 a Bengali reason, the longest reason and a quote are kept as they are', async () => {
    await withAdmin(world, CENTRAL, async (c) => {
      await inTx(c, CTX_T, (k) =>
        k.query(
          "insert into drive_statistic (drive_code, stage, gender, application_count) values ('drive_b', 'applied', 'M', 1), ('drive_b', 'applied', 'F', 1), ('drive_b', 'applied', 'X', 1)",
        ),
      );
    });
    const ids = [await statisticId('M', 'drive_b'), await statisticId('F', 'drive_b')];
    const b3 = await statisticId('X', 'drive_b');
    const bengali = 'ভুল আবেদন — দ্বিতীয় কপি মুছে ফেলা হলো';
    const longest = 'অ'.repeat(1000);
    const before = await lastChangeId(CENTRAL);
    await withClient('su', CENTRAL, async (c) => {
      await inTx(c, { id: 'adm-0007', role: 'super_admin', reason: bengali }, delStatistic(ids[0]));
      await inTx(c, { id: 'adm-0007', role: 'super_admin', reason: longest }, delStatistic(ids[1]));
      const error = (await rejection(
        inTx(
          c,
          { id: 'adm-0007', role: 'super_admin', reason: 'অ'.repeat(1001) },
          delStatistic(b3),
        ),
      )) as pg.DatabaseError;
      expect(error.code).toBe('23514');
      expect(error.constraint).toBe('audit_change_reason_check');
    });
    const rows = await changesAfter(CENTRAL, before);
    expect(rows.map((r) => r.reason)).toEqual([bengali, longest]);
    expect(
      await count(CENTRAL, (k) =>
        k.query<{ n: number }>(
          'select count(*)::int as n from drive_statistic where id = $1::bigint',
          [b3],
        ),
      ),
    ).toBe(1);

    const quote = "x'); delete from audit_change; --";
    const all = await count(CENTRAL, (k) =>
      k.query<{ n: number }>('select (select count(*) from audit_change)::int as n'),
    );
    const last = await lastChangeId(CENTRAL);
    await withClient('su', CENTRAL, async (c) => {
      await inTx(c, { id: 'adm-0007', role: 'super_admin', reason: quote }, (k) =>
        k.query("delete from drive_database where drive_code = 'drive_z'"),
      );
    });
    expect((await changesAfter(CENTRAL, last)).map((r) => r.reason)).toEqual([quote]);
    expect(
      await count(CENTRAL, (k) =>
        k.query<{ n: number }>('select (select count(*) from audit_change)::int as n'),
      ),
    ).toBe(all + 1);
  });
});

describe('R1-42 boundaries of the context rule (allowed)', () => {
  beforeEach(seed);

  // Owner answer to PR #26 (2026-12-07): only prb_migrator (migrations, releaseClaim) may use the
  // role system without an actor_id. TC-R1-42-71 refuses it for each other privileged login.
  it('TC-R1-42-27 prb_migrator with the role system and a reason needs no actor_id', async () => {
    for (const name of ['mig'] as const) {
      await seed();
      const before = await lastChangeId(DRIVE_A);
      await withClient(name, DRIVE_A, async (c) => {
        await inTx(c, { id: '', role: 'system', reason: RS }, DELETE_A1);
        await inTx(c, { id: '', role: 'system', reason: RS }, TRUNCATE_OUTBOX);
      });
      const rows = (await changesAfter(DRIVE_A, before)).filter(
        (r) =>
          (r.table_name === 'application' && r.operation === 'DELETE') ||
          (r.table_name === 'summary_outbox' && r.operation === 'TRUNCATE'),
      );
      expect(rows).toHaveLength(2);
      for (const row of rows) {
        expect(row).toMatchObject({
          actor_role: 'system',
          actor_id: null,
          reason: RS,
          db_user: 'prb_migrator',
        });
      }
    }
  });

  it('TC-R1-42-29 prb_app needs only the role', async () => {
    const ds1 = await statisticId('M');
    const before = await lastChangeId(CENTRAL);
    await withClient('app', CENTRAL, async (c) => {
      await inTx(c, { id: '', role: 'candidate', reason: '' }, delStatistic(ds1));
    });
    const rows = await changesAfter(CENTRAL, before);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      db_user: 'prb_app',
      actor_role: 'candidate',
      actor_id: null,
      reason: null,
    });
    await seed();
    const ds1b = await statisticId('M');
    await withClient('app', CENTRAL, async (c) => {
      await expectRefused(inTx(c, { id: 'adm-0007', role: '', reason: RS }, delStatistic(ds1b)));
      const mark = await lastChangeId(CENTRAL);
      const r = await inTx(c, { id: '', role: 'system', reason: '' }, delStatistic(ds1b));
      expect(r.rowCount).toBe(1);
      expect(await changesAfter(CENTRAL, mark)).toEqual([
        expect.objectContaining({
          operation: 'DELETE',
          db_user: 'prb_app',
          actor_role: 'system',
          actor_id: null,
        }),
      ]);
    });
  });

  it('TC-R1-42-31 a role that is not in the list, or a bad ip, fails on audit_change', async () => {
    const before = await lastChangeId(DRIVE_A);
    await withClient('mig', DRIVE_A, async (c) => {
      for (const statement of [DELETE_A1, TRUNCATE_OUTBOX]) {
        const error = (await rejection(
          inTx(c, { id: 'adm-0007', role: 'root', reason: RS }, statement),
        )) as pg.DatabaseError;
        expect(error.code).toBe('23514');
        expect(error.constraint).toBe('audit_change_actor_role_check');
      }
      await c.query('begin');
      await setCtx(c, { id: 'adm-0007', role: 'super_admin', reason: RS });
      await c.query("select set_config('prb.ip', 'not-an-ip', true)");
      const error = (await rejection(DELETE_A1(c))) as pg.DatabaseError;
      await c.query('rollback');
      expect(error.code).toBe('22P02');
    });
    expect(
      await count(DRIVE_A, (k) =>
        k.query<{ n: number }>('select (select count(*) from application)::int as n'),
      ),
    ).toBe(2);
    expect(await changesAfter(DRIVE_A, before)).toEqual([]);
  });

  it('TC-R1-42-32 a session value counts until the session resets it (open point O2)', async () => {
    const before = await lastChangeId(DRIVE_A);
    await withClient('mig', DRIVE_A, async (c) => {
      await c.query('begin');
      await c.query(
        "select set_config('prb.actor_id', 'adm-0007', false), set_config('prb.actor_role', 'super_admin', false), set_config('prb.reason', $1, false)",
        [RS],
      );
      await c.query('commit');
      await inTx(c, undefined, DELETE_A1);
      await c.query('reset all');
      await expectRefused(
        inTx(c, undefined, (k) =>
          k.query("delete from application where application_no = 'A-0002'"),
        ),
      );
    });
    const rows = (await changesAfter(DRIVE_A, before)).filter((r) => r.operation === 'DELETE');
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      actor_id: 'adm-0007',
      actor_role: 'super_admin',
      reason: RS,
      db_user: 'prb_migrator',
    });
  });

  it('TC-R1-42-33 a local value ends with its transaction; a role default counts (open point O2)', async () => {
    await withClient('mig', DRIVE_A, async (c) => {
      await inTx(c, { id: 'adm-0007', role: 'super_admin', reason: RS }, DELETE_A1);
      await expectRefused(
        inTx(c, undefined, (k) =>
          k.query("delete from application where application_no = 'A-0002'"),
        ),
      );
    });
    await withAdmin(world, CENTRAL, async (c) => {
      await c.query(
        "alter role prb_migrator in database prb_drive_drive_a set prb.actor_role = 'system'",
      );
      await c.query(
        "alter role prb_migrator in database prb_drive_drive_a set prb.reason = 'role default'",
      );
    });
    const before = await lastChangeId(DRIVE_A);
    try {
      await withClient('mig', DRIVE_A, async (c) => {
        await inTx(c, undefined, (k) =>
          k.query("delete from application where application_no = 'A-0002'"),
        );
      });
    } finally {
      await withAdmin(world, CENTRAL, async (c) => {
        await c.query('alter role prb_migrator in database prb_drive_drive_a reset all');
      });
    }
    const rows = (await changesAfter(DRIVE_A, before)).filter((r) => r.operation === 'DELETE');
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      actor_role: 'system',
      reason: 'role default',
      actor_id: null,
    });
  });
});

describe('R1-42 each audited table records the person', () => {
  beforeEach(seed);

  it('TC-R1-42-36 notification_log: refused without the context; a TRUNCATE with it is recorded', async () => {
    const before = await lastChangeId(CENTRAL);
    await withClient('mig', CENTRAL, async (c) => {
      await expectRefused(c.query('delete from notification_log'));
      await expectRefused(c.query('truncate notification_log'));
      const ctx = { id: 'adm-0007', role: 'super_admin', reason: RS };
      const r = await inTx(c, ctx, (k) => k.query('delete from notification_log'));
      expect(r.rowCount).toBe(1);
      expect(await changesAfter(CENTRAL, before)).toEqual([]);
      await seed();
      const mid = await lastChangeId(CENTRAL);
      await inTx(c, ctx, (k) => k.query('truncate notification_log'));
      const rows = await changesAfter(CENTRAL, mid);
      expect(rows).toHaveLength(1);
      expect(rows[0]).toMatchObject({
        table_name: 'notification_log',
        operation: 'TRUNCATE',
        db_user: 'prb_migrator',
        actor_id: 'adm-0007',
        actor_role: 'super_admin',
        reason: RS,
      });
    });
  });

  it('TC-R1-42-37 audit_copy and audit_chain_check have the guard', async () => {
    const steps: [string, Run][] = [
      [CENTRAL, (k) => k.query('delete from audit_copy')],
      [DRIVE_A, (k) => k.query('delete from audit_copy')],
      [CENTRAL, (k) => k.query('truncate audit_chain_check')],
    ];
    for (const [database, statement] of steps) {
      await withClient('su', database, async (c) => {
        await expectRefused(statement(c));
      });
    }
    expect(
      await count(CENTRAL, (k) =>
        k.query<{ n: number }>('select (select count(*) from audit_chain_check)::int as n'),
      ),
    ).toBe(1);
    const before = {
      [CENTRAL]: await lastChangeId(CENTRAL),
      [DRIVE_A]: await lastChangeId(DRIVE_A),
    };
    for (const [database, statement] of steps) {
      await withClient('su', database, async (c) => {
        await inTx(c, { id: 'adm-0007', role: 'super_admin', reason: RS }, statement);
      });
    }
    for (const database of [CENTRAL, DRIVE_A]) {
      const rows = await changesAfter(database, before[database] ?? '0');
      expect(rows.map((r) => [r.table_name, r.operation])).toEqual(
        database === CENTRAL
          ? [
              ['audit_copy', 'DELETE'],
              ['audit_chain_check', 'TRUNCATE'],
            ]
          : [['audit_copy', 'DELETE']],
      );
      expect(rows[0]?.row_key).toEqual({ table_name: 'audit_change', day: '2026-12-06' });
      for (const row of rows) {
        expect(row).toMatchObject({ db_user: su, actor_id: 'adm-0007', reason: RS });
      }
    }
  });

  it('TC-R1-42-38 a TRUNCATE of 2 tables', async () => {
    const statement: Run = (k) => k.query('truncate drive_statistic, drive_statistic_run');
    const before = await lastChangeId(CENTRAL);
    await withClient('mig', CENTRAL, async (c) => {
      await expectRefused(statement(c));
      expect(
        await count(CENTRAL, (k) =>
          k.query<{ n: number }>('select (select count(*) from drive_statistic)::int as n'),
        ),
      ).toBe(2);
      expect(
        await count(CENTRAL, (k) =>
          k.query<{ n: number }>('select (select count(*) from drive_statistic_run)::int as n'),
        ),
      ).toBe(1);
      await inTx(c, { id: 'adm-0007', role: 'super_admin', reason: RS }, statement);
    });
    const rows = await changesAfter(CENTRAL, before);
    expect(rows.map((r) => r.table_name).sort()).toEqual([
      'drive_statistic',
      'drive_statistic_run',
    ]);
    for (const row of rows) {
      expect(row).toMatchObject({
        operation: 'TRUNCATE',
        db_user: 'prb_migrator',
        actor_id: 'adm-0007',
        actor_role: 'super_admin',
        reason: RS,
      });
    }
  });

  it('TC-R1-42-39 a TRUNCATE ... CASCADE', async () => {
    await withAdmin(world, CENTRAL, async (c) => {
      await inTx(c, CTX_T, (k) =>
        k.query(
          "insert into candidate_summary (drive_code, application_id, application_no, changed_at, version) values ('drive_a', 1, 'A-0001', now(), 1)",
        ),
      );
    });
    const tables = [
      'candidate_summary',
      'drive_database',
      'drive_statistic',
      'drive_statistic_run',
    ];
    const statement: Run = (k) => k.query('truncate drive_database cascade');
    await withClient('su', CENTRAL, async (c) => {
      await expectRefused(statement(c));
    });
    for (const table of tables) {
      expect(await rowCount(CENTRAL, table)).toBeGreaterThan(0);
    }
    const before = await lastChangeId(CENTRAL);
    await withClient('su', CENTRAL, async (c) => {
      await inTx(c, { id: 'adm-0007', role: 'super_admin', reason: RS }, statement);
    });
    for (const table of tables) {
      expect(await rowCount(CENTRAL, table)).toBe(0);
    }
    // drive_config_version (R1-10) has no row here: its insert-only trigger lets the cascade
    // truncate an empty table, and audit_truncate records it.
    const rows = await changesAfter(CENTRAL, before);
    // R1-07: the foreign key of staff_permission_grant to drive_database: the CASCADE also
    // truncates the grants (no row here), and the trigger records it.
    // R1-29: the 4 publish tables refer to drive_config_version (through each other). The CASCADE
    // also truncates them (no row here; the insert-only trigger of the test set lets the cascade
    // truncate an empty table), and the trigger records each.
    expect(rows.map((r) => r.table_name).sort()).toEqual(
      [
        ...tables,
        'drive_config_publish',
        'drive_config_recheck',
        'drive_config_recheck_item',
        'drive_config_recheck_mark',
        'drive_config_test_set',
        'drive_config_version',
        // R1-131: its foreign key to drive_database.
        'drive_official_pdf',
        'staff_permission_grant',
      ].sort(),
    );
    for (const row of rows) {
      expect(row).toMatchObject({
        operation: 'TRUNCATE',
        db_user: su,
        actor_id: 'adm-0007',
        actor_role: 'super_admin',
        reason: RS,
      });
    }
  });
});

describe('R1-42 INSERT and UPDATE do not change', () => {
  beforeEach(seed);

  it('TC-R1-42-40 a privileged INSERT and UPDATE without the context record only db_user', async () => {
    const before = await lastChangeId(DRIVE_A);
    await withClient('mig', DRIVE_A, async (c) => {
      await c.query("insert into application (application_no, name) values ('A-0003', 'Sk Rahim')");
      await c.query("update application set caste = 'SC' where application_no = 'A-0003'");
    });
    const rows = await changesAfter(DRIVE_A, before);
    expect(rows.map((r) => [r.table_name, r.operation])).toEqual(
      expect.arrayContaining([
        ['application', 'INSERT'],
        ['application', 'UPDATE'],
        ['summary_outbox', 'INSERT'],
      ]),
    );
    for (const row of rows) expect(row).toMatchObject({ ...ACTOR_NULLS, db_user: 'prb_migrator' });
  });

  it('TC-R1-42-41 with the context, only the DELETE records the person (open point O4)', async () => {
    const before = await lastChangeId(DRIVE_A);
    await withClient('mig', DRIVE_A, async (c) => {
      await c.query('begin');
      await c.query(
        "select set_config('prb.actor_id', 'adm-0007', true), set_config('prb.actor_role', 'super_admin', true), set_config('prb.ip', '2001:db8::5', true), set_config('prb.device', 'psql 16', true), set_config('prb.request_id', 'ops-2026-12-07-1', true), set_config('prb.reason', $1, true), set_config('prb.order_no', 'PRB/2026/17', true)",
        [RS],
      );
      await c.query("insert into application (application_no, name) values ('A-0004', 'Rahim Sk')");
      await c.query("update application set caste = 'OBC-A' where application_no = 'A-0004'");
      await c.query("delete from application where application_no = 'A-0004'");
      await c.query('commit');
    });
    const rows = (await changesAfter(DRIVE_A, before)).filter(
      (r) => r.table_name === 'application',
    );
    expect(rows.map((r) => r.operation)).toEqual(['INSERT', 'UPDATE', 'DELETE']);
    expect(rows[0]).toMatchObject({ ...ACTOR_NULLS, db_user: 'prb_migrator' });
    expect(rows[1]).toMatchObject({ ...ACTOR_NULLS, db_user: 'prb_migrator' });
    expect(rows[2]).toMatchObject({
      db_user: 'prb_migrator',
      actor_id: 'adm-0007',
      actor_role: 'super_admin',
      ip: '2001:db8::5',
      device: 'psql 16',
      request_id: 'ops-2026-12-07-1',
      reason: RS,
      order_no: 'PRB/2026/17',
    });
  });

  it('TC-R1-42-43 a superuser UPDATE without the context records only db_user', async () => {
    const before = await lastChangeId(DRIVE_A);
    await withClient('su', DRIVE_A, async (c) => {
      const r = await c.query("update application set post = 'SI' where application_no = 'A-0001'");
      expect(r.rowCount).toBe(1);
    });
    const rows = (await changesAfter(DRIVE_A, before)).filter(
      (r) => r.table_name === 'application',
    );
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ ...ACTOR_NULLS, operation: 'UPDATE', db_user: su });
  });
});

describe('R1-42 repeated requests and requests at the same time', () => {
  beforeEach(seed);

  it('TC-R1-42-47 TC-R1-42-48 a repeated delete', async () => {
    const ctx = { id: 'adm-0007', role: 'super_admin', reason: RS };
    const before = await lastChangeId(DRIVE_A);
    await withClient('mig', DRIVE_A, async (c) => {
      expect((await inTx(c, ctx, DELETE_A1)).rowCount).toBe(1);
      const mid = await lastChangeId(DRIVE_A);
      expect((await inTx(c, ctx, DELETE_A1)).rowCount).toBe(0);
      expect(
        (await changesAfter(DRIVE_A, mid)).filter((r) => r.table_name === 'application'),
      ).toEqual([]);
      // TC-R1-42-48: the same DELETE (0 rows) without the context.
      await expectRefused(inTx(c, undefined, DELETE_A1));
    });
    const rows = (await changesAfter(DRIVE_A, before)).filter(
      (r) => r.table_name === 'application',
    );
    expect(rows.map((r) => r.operation)).toEqual(['DELETE']);
  });

  it('TC-R1-42-49 each transaction records its own person', async () => {
    await withAdmin(world, DRIVE_A, async (c) => {
      await inTx(c, CTX_T, (k) =>
        k.query("insert into application (application_no, name) values ('A-0003', 'Sk Rahim')"),
      );
    });
    const before = await lastChangeId(DRIVE_A);
    const s1 = await login('mig', DRIVE_A);
    const s2 = await login('su', DRIVE_A);
    const s3 = await login('mig', DRIVE_A);
    try {
      await s1.query('begin');
      await setCtx(s1, { id: 'adm-0007', role: 'super_admin', reason: RS });
      await s2.query('begin');
      await setCtx(s2, { id: 'adm-0008', role: 'prb_admin', reason: 'Second reason' });
      await DELETE_A1(s1);
      await s2.query("delete from application where application_no = 'A-0002'");
      await expectRefused(s3.query("delete from application where application_no = 'A-0003'"));
      await s2.query('commit');
      await s1.query('commit');
    } finally {
      await Promise.all([s1.end(), s2.end(), s3.end()]);
    }
    const rows = (await changesAfter(DRIVE_A, before)).filter(
      (r) => r.table_name === 'application' && r.operation === 'DELETE',
    );
    const byNo = new Map(rows.map((r) => [r.old_row?.application_no, r]));
    expect(byNo.get('A-0001')).toMatchObject({
      db_user: 'prb_migrator',
      actor_id: 'adm-0007',
      actor_role: 'super_admin',
      reason: RS,
    });
    expect(byNo.get('A-0002')).toMatchObject({
      db_user: su,
      actor_id: 'adm-0008',
      actor_role: 'prb_admin',
      reason: 'Second reason',
    });
    expect(rows).toHaveLength(2);
  });

  it('TC-R1-42-50 2 deletes of the same row', async () => {
    const before = await lastChangeId(DRIVE_A);
    const s1 = await login('mig', DRIVE_A);
    const s2 = await login('su', DRIVE_A);
    try {
      await s1.query('begin');
      await setCtx(s1, { id: 'adm-0007', role: 'super_admin', reason: RS });
      await s2.query('begin');
      await setCtx(s2, { id: 'adm-0008', role: 'prb_admin', reason: RS });
      expect((await DELETE_A1(s1)).rowCount).toBe(1);
      const pid = (await s2.query<{ pid: number }>('select pg_backend_pid() as pid')).rows[0]?.pid;
      const waiting = DELETE_A1(s2);
      // Session 2 waits on the row lock of session 1 before session 1 commits.
      await withClient('su', DRIVE_A, async (c) => {
        for (let tries = 0; ; tries += 1) {
          const r = await c.query<{ wait: string | null }>(
            'select wait_event_type as wait from pg_stat_activity where pid = $1',
            [pid],
          );
          if (r.rows[0]?.wait === 'Lock') break;
          expect(tries).toBeLessThan(200);
          await new Promise((resolve) => setTimeout(resolve, 25));
        }
      });
      await s1.query('commit');
      expect((await waiting).rowCount).toBe(0);
      await s2.query('commit');
    } finally {
      await Promise.all([s1.end(), s2.end()]);
    }
    const rows = await changesAfter(DRIVE_A, before);
    const deletes = rows.filter((r) => r.table_name === 'application' && r.operation === 'DELETE');
    expect(deletes).toHaveLength(1);
    expect(deletes[0]).toMatchObject({ actor_id: 'adm-0007', db_user: 'prb_migrator' });
    expect(rows.filter((r) => r.table_name === 'summary_outbox')).toHaveLength(1);
  });
});

describe('R1-42 a SQL user', () => {
  beforeEach(seed);

  it('TC-R1-42-65 a SQL user with a DELETE right needs the full context', async () => {
    const writer = { user: 'sql_writer_2', password: testPassword('sqlw2') };
    await withAdmin(world, 'postgres', async (c) => {
      await createLogin(c, writer);
      await c.query('grant connect on database prb_drive_drive_a to sql_writer_2');
    });
    await withAdmin(world, DRIVE_A, async (c) => {
      await c.query('grant select, delete on application to sql_writer_2');
    });
    const before = await lastChangeId(DRIVE_A);
    await withLogin(world, writer, DRIVE_A, async (c) => {
      await expectRefused(inTx(c, undefined, DELETE_A1));
      await expectRefused(inTx(c, { id: '', role: 'super_admin', reason: RS }, DELETE_A1));
      // TC-R1-42-71: the role system without an actor_id is only for prb_migrator.
      await expectRefused(inTx(c, { id: '', role: 'system', reason: RS }, DELETE_A1));
      expect(
        (await inTx(c, { id: 'adm-0009', role: 'super_admin', reason: RS }, DELETE_A1)).rowCount,
      ).toBe(1);
    });
    const rows = (await changesAfter(DRIVE_A, before)).filter(
      (r) => r.table_name === 'application',
    );
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      operation: 'DELETE',
      db_user: 'sql_writer_2',
      actor_id: 'adm-0009',
      actor_role: 'super_admin',
      reason: RS,
    });
  });
});
