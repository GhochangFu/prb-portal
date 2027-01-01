// R1-42 migration 0005: each DELETE and each TRUNCATE of an audited data table without the audit
// context is refused (trigger audit_delete_guard, function audit_require_context()), for prb_app,
// prb_migrator, the superuser and a SQL user. The error names the rule, never a value.
import type pg from 'pg';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { driveDb, withAdmin } from './support/clients.js';
import { rejection } from './support/errors.js';
import {
  auditMarks,
  CENTRAL,
  changesAfter,
  count,
  type Ctx,
  DELETE_A1,
  DRIVE_A,
  expectNoRight,
  expectRefused,
  inTx,
  lastChangeId,
  PRIVILEGED,
  rowCount,
  RS,
  type Run,
  seed,
  statisticId,
  TRUNCATE_OUTBOX,
  useGuardWorld,
  withClient,
  world,
} from './support/delete-guard.js';

useGuardWorld();

// E: a refused statement writes no audit_change row and no audit_event row.
let marks: string[] = [];
async function seedAndMark(): Promise<void> {
  await seed();
  marks = await auditMarks();
}
async function noAuditRow(): Promise<void> {
  expect(await auditMarks()).toEqual(marks);
}

describe('R1-42 refusal without the context', () => {
  beforeEach(seedAndMark);
  afterEach(noAuditRow);

  it('TC-R1-42-01 prb_app cannot delete without the context', async () => {
    await withClient('app', CENTRAL, async (c) => {
      await expectRefused(
        c.query("delete from drive_statistic where drive_code = 'drive_a' and gender = 'M'"),
      );
    });
    expect(
      await count(CENTRAL, (k) =>
        k.query<{ n: number }>('select (select count(*) from drive_statistic)::int as n'),
      ),
    ).toBe(2);
  });

  it('TC-R1-42-02 a DELETE of 0 rows without the context is refused too', async () => {
    await withClient('app', CENTRAL, async (c) => {
      await expectRefused(c.query('delete from drive_statistic where id = -1'));
    });
  });

  it('TC-R1-42-03 prb_app has no TRUNCATE right: the privilege error comes first', async () => {
    for (const database of [CENTRAL, DRIVE_A]) {
      const rights = await withAdmin(world, database, async (c) => {
        const r = await c.query<{ t: string; ok: boolean }>(
          "select c.relname as t, has_table_privilege('prb_app', c.oid, 'TRUNCATE') as ok from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'public' and c.relkind = 'r'",
        );
        return r.rows;
      });
      expect(rights.length).toBeGreaterThan(3);
      expect(rights.filter((r) => r.ok)).toEqual([]);
    }
    await withClient('app', CENTRAL, async (c) => {
      await expectNoRight(c.query('truncate drive_statistic'), 'drive_statistic');
      await expectNoRight(
        inTx(c, { id: 'adm-0007', role: 'prb_admin', reason: RS }, (k) =>
          k.query('truncate drive_statistic'),
        ),
        'drive_statistic',
      );
    });
    expect(
      await count(CENTRAL, (k) =>
        k.query<{ n: number }>('select (select count(*) from drive_statistic)::int as n'),
      ),
    ).toBe(2);
  });

  it('TC-R1-42-04 prb_app has DELETE only on drive_statistic', async () => {
    for (const database of [CENTRAL, DRIVE_A]) {
      const rights = await withAdmin(world, database, async (c) => {
        const r = await c.query<{ t: string }>(
          "select c.relname as t from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'public' and c.relkind = 'r' and has_table_privilege('prb_app', c.oid, 'DELETE') order by 1",
        );
        return r.rows.map((row) => row.t);
      });
      expect(rights).toEqual(database === CENTRAL ? ['drive_statistic'] : []);
    }
    const before = await lastChangeId(DRIVE_A);
    await withClient('app', DRIVE_A, async (c) => {
      await expectNoRight(DELETE_A1(c), 'application');
      await expectNoRight(
        inTx(c, { id: 'adm-0007', role: 'prb_admin', reason: RS }, DELETE_A1),
        'application',
      );
    });
    expect(await changesAfter(DRIVE_A, before)).toEqual([]);
  });

  it('TC-R1-42-05 prb_migrator cannot delete in the central database without the context', async () => {
    await withClient('mig', CENTRAL, async (c) => {
      await expectRefused(c.query("delete from drive_database where drive_code = 'drive_z'"));
    });
    expect(
      await count(CENTRAL, (k) =>
        k.query<{ n: number }>(
          "select (select count(*) from drive_database where drive_code = 'drive_z')::int as n",
        ),
      ),
    ).toBe(1);
  });

  it('TC-R1-42-06 prb_migrator cannot delete an application without the context', async () => {
    const outbox = await count(DRIVE_A, (k) =>
      k.query<{ n: number }>('select (select count(*) from summary_outbox)::int as n'),
    );
    const before = await lastChangeId(DRIVE_A);
    await withClient('mig', DRIVE_A, async (c) => {
      await expectRefused(c.query("delete from application where application_no = 'A-0001'"));
    });
    expect(
      await count(DRIVE_A, (k) =>
        k.query<{ n: number }>('select (select count(*) from application)::int as n'),
      ),
    ).toBe(2);
    expect(
      await count(DRIVE_A, (k) =>
        k.query<{ n: number }>('select (select count(*) from summary_outbox)::int as n'),
      ),
    ).toBe(outbox);
    expect(await changesAfter(DRIVE_A, before)).toEqual([]);
  });

  it('TC-R1-42-07 prb_migrator cannot truncate without the context', async () => {
    await withClient('mig', CENTRAL, async (c) => {
      await expectRefused(c.query('truncate drive_statistic_run'));
    });
    const outbox = await count(DRIVE_A, (k) =>
      k.query<{ n: number }>('select (select count(*) from summary_outbox)::int as n'),
    );
    await withClient('mig', DRIVE_A, async (c) => {
      await expectRefused(c.query('truncate summary_outbox'));
    });
    expect(
      await count(CENTRAL, (k) =>
        k.query<{ n: number }>('select (select count(*) from drive_statistic_run)::int as n'),
      ),
    ).toBe(1);
    expect(
      await count(DRIVE_A, (k) =>
        k.query<{ n: number }>('select (select count(*) from summary_outbox)::int as n'),
      ),
    ).toBe(outbox);
  });

  it('TC-R1-42-08 the rule reads session_user, not current_user', async () => {
    await withClient('mig', DRIVE_A, async (c) => {
      await c.query('set role prb_owner');
      await expectRefused(c.query("delete from application where application_no = 'A-0002'"));
    });
    expect(
      await count(DRIVE_A, (k) =>
        k.query<{ n: number }>('select (select count(*) from application)::int as n'),
      ),
    ).toBe(2);
  });

  it('TC-R1-42-09 the superuser cannot delete without the context', async () => {
    const ds2 = await statisticId('F');
    await withClient('su', CENTRAL, async (c) => {
      await expectRefused(c.query('delete from drive_statistic where id = $1::bigint', [ds2]));
    });
    await withClient('su', DRIVE_A, async (c) => {
      await expectRefused(c.query("delete from application where application_no = 'A-0001'"));
    });
    expect(
      await count(CENTRAL, (k) =>
        k.query<{ n: number }>('select (select count(*) from drive_statistic)::int as n'),
      ),
    ).toBe(2);
    expect(
      await count(DRIVE_A, (k) =>
        k.query<{ n: number }>('select (select count(*) from application)::int as n'),
      ),
    ).toBe(2);
  });

  it('TC-R1-42-10 the superuser cannot truncate without the context', async () => {
    await withClient('su', DRIVE_A, async (c) => {
      // R1-16 (review fix 6): application_draft has a foreign key to application.
      // R1-17: application_document and application_message also have one. R1-68: also
      // application_hold. R1-22: also application_edit.
      await expectRefused(
        c.query(
          'truncate application, application_document, application_draft, application_edit, application_hold, application_message',
        ),
      );
    });
    expect(
      await count(DRIVE_A, (k) =>
        k.query<{ n: number }>('select (select count(*) from application)::int as n'),
      ),
    ).toBe(2);
  });

  it('TC-R1-42-11 each form of a DELETE is refused without the context', async () => {
    await withClient('su', CENTRAL, async (c) => {
      await expectRefused(
        c.query(
          "with d as (delete from drive_statistic where gender = 'F' returning id) select count(*) from d",
        ),
      );
      await expectRefused(
        c.query(
          "delete from drive_statistic s using drive_database d where d.drive_code = s.drive_code and d.drive_code = 'drive_a'",
        ),
      );
      await expectRefused(c.query('delete from only drive_statistic where false'));
    });
    expect(
      await count(CENTRAL, (k) =>
        k.query<{ n: number }>('select (select count(*) from drive_statistic)::int as n'),
      ),
    ).toBe(2);
  });

  it('TC-R1-42-12 the error names the rule and holds no value', async () => {
    await withClient('mig', DRIVE_A, async (c) => {
      await c.query('begin');
      await c.query(
        "select set_config('prb.actor_id', 'adm-SECRET-91', true), set_config('prb.reason', 'reason-SECRET-92', true), set_config('prb.order_no', 'ORD-SECRET-93', true)",
      );
      const error = await expectRefused(
        c.query("delete from application where application_no = 'A-0001'"),
      );
      await c.query('rollback');
      const fields = [
        error.message,
        error.detail,
        error.hint,
        error.where,
        error.internalQuery,
        error.table,
        error.column,
        error.constraint,
      ].join('|');
      for (const value of [
        'adm-SECRET-91',
        'reason-SECRET-92',
        'ORD-SECRET-93',
        'A-0001',
        'application',
        'prb_migrator',
      ]) {
        expect(fields).not.toContain(value);
      }
    });
  });
});

describe('R1-42 boundaries of the context rule (refusal)', () => {
  beforeEach(seedAndMark);
  afterEach(noAuditRow);

  async function refusedForEach(ctx: Ctx): Promise<void> {
    for (const name of PRIVILEGED) {
      await withClient(name, DRIVE_A, async (c) => {
        await expectRefused(inTx(c, ctx, DELETE_A1));
        await expectRefused(inTx(c, ctx, TRUNCATE_OUTBOX));
      });
    }
    expect(
      await count(DRIVE_A, (k) =>
        k.query<{ n: number }>('select (select count(*) from application)::int as n'),
      ),
    ).toBe(2);
  }

  it('TC-R1-42-22 only the role is not enough for a privileged login', async () => {
    await refusedForEach({ id: '', role: 'super_admin', reason: '' });
  });

  it('TC-R1-42-23 an actor and a role with no reason are not enough', async () => {
    await refusedForEach({ id: 'test-actor', role: 'system', reason: '' });
  });

  it('TC-R1-42-24 the role is required', async () => {
    await refusedForEach({ id: 'adm-0007', role: '', reason: RS });
  });

  it('TC-R1-42-25 only the reason is not enough', async () => {
    await refusedForEach({ id: '', role: '', reason: RS });
  });

  it('TC-R1-42-26 a person role needs an actor_id', async () => {
    await refusedForEach({ id: '', role: 'super_admin', reason: RS });
    await refusedForEach({ id: '', role: 'prb_admin', reason: RS });
  });

  // Owner answer to PR #26 (2026-12-07): a login other than prb_app and prb_migrator must always
  // set the actor_id, also with the role system.
  it('TC-R1-42-71 the superuser with the role system and a reason but no actor_id is refused', async () => {
    await withClient('su', DRIVE_A, async (c) => {
      await expectRefused(inTx(c, { id: '', role: 'system', reason: RS }, DELETE_A1));
      await expectRefused(inTx(c, { id: '', role: 'system', reason: RS }, TRUNCATE_OUTBOX));
    });
    await withClient('su', CENTRAL, async (c) => {
      await expectRefused(
        inTx(c, { id: '', role: 'system', reason: RS }, (k) =>
          k.query('delete from drive_statistic'),
        ),
      );
    });
    expect(
      await count(DRIVE_A, (k) =>
        k.query<{ n: number }>('select (select count(*) from application)::int as n'),
      ),
    ).toBe(2);
  });

  it('TC-R1-42-28 the role system with no reason is refused for a privileged login', async () => {
    await refusedForEach({ id: '', role: 'system', reason: '' });
  });

  it('TC-R1-42-30 a value of only spaces is no value', async () => {
    await withClient('mig', DRIVE_A, async (c) => {
      await expectRefused(inTx(c, { id: ' ', role: 'super_admin', reason: ' ' }, DELETE_A1));
      await expectRefused(inTx(c, { id: 'adm-0007', role: ' ', reason: RS }, DELETE_A1));
      await expectRefused(inTx(c, { id: 'adm-0007', role: 'super_admin', reason: ' ' }, DELETE_A1));
    });
    expect(
      await count(DRIVE_A, (k) =>
        k.query<{ n: number }>('select (select count(*) from application)::int as n'),
      ),
    ).toBe(2);
  });
});

describe('R1-42 all audited tables (the guard)', () => {
  beforeEach(seed);

  interface GuardRow {
    table: string;
    type: number;
    enabled: string;
    fn: string;
    args: string;
    qual: boolean;
    columns: number;
  }

  async function guards(database: string): Promise<GuardRow[]> {
    return withAdmin(world, database, async (c) => {
      const r = await c.query<GuardRow>(
        "select c.relname as table, t.tgtype::int as type, t.tgenabled::text as enabled, t.tgfoid::regproc::text as fn, encode(t.tgargs, 'hex') as args, t.tgqual is not null as qual, pg_catalog.cardinality(t.tgattr::int2[]) as columns from pg_trigger t join pg_class c on c.oid = t.tgrelid join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'public' and t.tgname = 'audit_delete_guard' order by c.relname collate \"C\"",
      );
      return r.rows;
    });
  }

  it('TC-R1-42-34 each data table of each database has 1 guard, the audit tables have none', async () => {
    await world.drives('drive_a', 'drive_b', 'drive_n');
    const expected = {
      [CENTRAL]: [
        'audit_anchor_run',
        'audit_chain_check',
        'audit_copy',
        'candidate_account',
        'candidate_link',
        'candidate_profile',
        'candidate_summary',
        'commissionerate',
        'contact_request',
        'district',
        'drive_config_alert',
        'drive_config_draft',
        'drive_config_draft_test_set',
        'drive_config_draft_writer',
        'drive_config_publish',
        'drive_config_recheck',
        'drive_config_recheck_item',
        'drive_config_recheck_mark',
        'drive_config_record_request',
        'drive_config_test_set',
        'drive_config_version',
        'drive_database',
        'drive_official_pdf',
        'drive_statistic',
        'drive_statistic_run',
        'duplicate_check_work',
        'duplicate_entry',
        'hold_check_work',
        'notification_log',
        'police_station',
        'schema_migration',
        'staff_account',
        'staff_permission_grant',
        'staff_recovery_code',
        'state',
        'subdivision',
      ],
      [DRIVE_A]: [
        'application',
        'application_document',
        'application_draft',
        'application_draft_pdf',
        'application_edit',
        'application_file',
        'application_hold',
        'application_message',
        'audit_copy',
        'document_todo',
        'drive_column',
        'schema_migration',
        'summary_outbox',
      ],
      [driveDb('drive_n')]: [
        'application',
        'application_document',
        'application_draft',
        'application_draft_pdf',
        'application_edit',
        'application_file',
        'application_hold',
        'application_message',
        'audit_copy',
        'document_todo',
        'drive_column',
        'schema_migration',
        'summary_outbox',
      ],
    };
    for (const [database, tables] of Object.entries(expected)) {
      const rows = await guards(database);
      expect(rows.map((r) => r.table)).toEqual(tables);
      for (const row of rows) {
        expect(row).toMatchObject({
          type: 42,
          enabled: 'O',
          fn: 'audit_require_context',
          args: '',
          qual: false,
          columns: 0,
        });
      }
      const audit = await withAdmin(world, database, async (c) => {
        const r = await c.query<{ name: string }>(
          "select t.tgname as name from pg_trigger t where t.tgrelid in ('public.audit_event'::regclass, 'public.audit_change'::regclass) and not t.tgisinternal group by t.tgname order by 1",
        );
        return r.rows.map((row) => row.name);
      });
      expect(audit).toEqual(['audit_guard_row', 'audit_guard_stmt', 'audit_stamp']);
    }
  });

  it('TC-R1-42-35 the context does not open the audit tables', async () => {
    const before = await auditMarks();
    await withClient('su', DRIVE_A, async (c) => {
      const statements: Run[] = [
        (k) => k.query('delete from audit_change'),
        (k) => k.query('truncate audit_event'),
      ];
      for (const statement of statements) {
        const error = (await rejection(
          inTx(c, { id: 'adm-0007', role: 'super_admin', reason: RS }, statement),
        )) as pg.DatabaseError;
        expect(error.code).toBe('42501');
        expect(error.message).toBe('audit_log_is_insert_only');
      }
    });
    // The rows stay.
    expect(await auditMarks()).toEqual(before);
    expect(await rowCount(DRIVE_A, 'audit_change')).toBeGreaterThan(0);
  });
});

describe('R1-42 the other writes and the rights of the guard', () => {
  beforeEach(seed);

  it('TC-R1-42-42 prb_app without the role still gets audit_context_missing on a write', async () => {
    const ds1 = await statisticId('M');
    await withClient('app', CENTRAL, async (c) => {
      const statements: Run[] = [
        (k) =>
          k.query('update drive_statistic set application_count = 4 where id = $1::bigint', [ds1]),
        (k) =>
          k.query(
            "insert into drive_statistic (drive_code, stage, gender, application_count) values ('drive_b', 'applied', 'M', 1)",
          ),
      ];
      for (const statement of statements) {
        const error = (await rejection(statement(c))) as pg.DatabaseError;
        expect(error.code).toBe('42501');
        expect(error.message).toBe('audit_context_missing');
      }
    });
    expect(
      await count(CENTRAL, (k) =>
        k.query<{ n: number }>('select (select count(*) from drive_statistic)::int as n'),
      ),
    ).toBe(2);
  });

  it('TC-R1-42-44 nobody but the owner can run the 2 trigger functions', async () => {
    for (const database of [CENTRAL, DRIVE_A]) {
      await withAdmin(world, database, async (c) => {
        for (const fn of ['audit_require_context()', 'audit_record_change()']) {
          const r = await c.query<{
            owner: string;
            acl: string | null;
            returns: string;
            config: string[] | null;
            pub: boolean;
            app: boolean;
            read: boolean;
          }>(
            "select pg_get_userbyid(p.proowner) as owner, p.proacl::text as acl, p.prorettype::regtype::text as returns, p.proconfig as config, has_function_privilege('public', p.oid, 'EXECUTE') as pub, has_function_privilege('prb_app', p.oid, 'EXECUTE') as app, has_function_privilege('prb_read', p.oid, 'EXECUTE') as read from pg_proc p where p.oid = $1::regprocedure",
            [`public.${fn}`],
          );
          const row = r.rows[0];
          expect(row, fn).toBeDefined();
          expect(row).toMatchObject({
            owner: 'prb_owner',
            returns: 'trigger',
            pub: false,
            app: false,
            read: false,
          });
          expect(row?.acl ?? '').not.toMatch(/(^|[{,])=/);
          expect(row?.acl ?? '').not.toMatch(/prb_app=|prb_read=/);
          expect((row?.config ?? []).some((s) => s.startsWith('search_path='))).toBe(true);
        }
      });
    }
    await withClient('app', CENTRAL, async (c) => {
      const error = (await rejection(
        c.query('select audit_require_context()'),
      )) as pg.DatabaseError;
      expect(error.code).toBe('42501');
    });
  });

  it('TC-R1-42-45 prb_app cannot switch the guard off', async () => {
    await withClient('app', CENTRAL, async (c) => {
      const statements: [string, Run][] = [
        [
          'disable',
          (k) => k.query('alter table drive_statistic disable trigger audit_delete_guard'),
        ],
        ['drop', (k) => k.query('drop trigger audit_delete_guard on drive_statistic')],
        ['replica', (k) => k.query('set session_replication_role = replica')],
        [
          'replace',
          (k) =>
            k.query(
              'create or replace function audit_require_context() returns trigger language plpgsql as $$ begin return null; end $$',
            ),
        ],
      ];
      for (const [name, statement] of statements) {
        const error = (await rejection(inTx(c, undefined, statement))) as pg.DatabaseError;
        expect(error.code, name).toBe('42501');
      }
      await expectRefused(c.query('delete from drive_statistic'));
    });
    await withClient('mig', CENTRAL, async (c) => {
      const error = (await rejection(
        c.query('set session_replication_role = replica'),
      )) as pg.DatabaseError;
      expect(error.code).toBe('42501');
    });
  });

  it('TC-R1-42-46 replica mode and a disabled trigger skip the guard (known limit, open point O3)', async () => {
    const before = await lastChangeId(DRIVE_A);
    await withClient('su', DRIVE_A, async (c) => {
      await c.query('set session_replication_role = replica');
      const r = await DELETE_A1(c);
      expect(r.rowCount).toBe(1);
    });
    expect(await changesAfter(DRIVE_A, before)).toEqual([]);
    await withClient('mig', DRIVE_A, async (c) => {
      await c.query('begin');
      await c.query('alter table application disable trigger audit_delete_guard');
      const r = await c.query("delete from application where application_no = 'A-0002'");
      expect(r.rowCount).toBe(1);
      await c.query('rollback');
    });
    expect(
      await count(DRIVE_A, (k) =>
        k.query<{ n: number }>(
          "select (select count(*) from pg_trigger where tgname = 'audit_delete_guard' and tgrelid = 'public.application'::regclass and tgenabled = 'O')::int as n",
        ),
      ),
    ).toBe(1);
    expect(
      await count(DRIVE_A, (k) =>
        k.query<{ n: number }>(
          "select (select count(*) from application where application_no = 'A-0002')::int as n",
        ),
      ),
    ).toBe(1);
  });
});
