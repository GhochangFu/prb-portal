// R1-16 drive migration 0011 (lead decision L5): the sequence of the application numbers, the
// submit columns of application and the lock columns of application_draft. Planner decision P9: a
// trigger refuses each update of a submitted draft. @prb/db cannot use @prb/test-world (it depends
// on @prb/db): the world of this package gives the state A of the plan.
import type pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { withTestActor } from './support/actor.js';
import { driveDb, historyOf, withAdmin, withLogin } from './support/clients.js';
import { rejection, sqlState } from './support/errors.js';
import { APP_PASSWORD, startWorld, type World } from './support/world.js';

const APP = { user: 'prb_app', password: APP_PASSWORD };
const DRIVE = driveDb('drive_a');

let world: World;

beforeAll(async () => {
  world = await startWorld();
  await world.drives('drive_a');
  // 1 draft row and 1 application row that is not submitted: the new checks accept the old rows.
  await withAdmin(world, DRIVE, async (client) => {
    await client.query(
      "insert into application_draft (candidate_id, config_version, rules_version) values ('cand-16-old', 1, 'wbp_cons_2024.v1')",
    );
    await client.query(
      "insert into application (application_no, name, candidate_id, state) values ('OLD00001', 'Rahim Sk', 'cand-16-old', 'draft')",
    );
  });
});

afterAll(async () => {
  await world.stop();
});

// The submit columns of 1 application row. Each test changes the parts it checks.
interface Submitted {
  candidate: string | null;
  no: string;
  state: string;
  configVersion: number | null;
  rulesVersion: string | null;
  snapshot: string | null;
  place: string | null;
  declaration: string | null;
  checklist: string | null;
  declarations: string | null;
  submittedAt: boolean;
}

let counter = 0;

function submitted(change: Partial<Submitted> = {}): Submitted {
  counter += 1;
  const n = String(counter).padStart(6, '0');
  return {
    candidate: `cand-16-${n}`,
    no: `WC${n}`,
    state: 'submitted',
    configVersion: 1,
    rulesVersion: 'wbp_cons_2024.v1',
    snapshot: '{"name":"Rahim Sk"}',
    place: 'Kolkata',
    declaration: '{"set":"constable2024","items":["a"]}',
    checklist: '["name"]',
    declarations: '{"photo":{"textVersion":1},"signature":{"textVersion":1}}',
    submittedAt: true,
    ...change,
  };
}

async function insertApplication(client: pg.Client, r: Submitted): Promise<string> {
  const result = await client.query<{ id: string }>(
    "insert into application (application_no, name, candidate_id, state, payment_state, config_version, rules_version, profile_snapshot, place, declaration, checklist, declarations, submitted_at) values ($1, 'Rahim Sk', $2, $3, 'pending', $4, $5, $6::jsonb, $7, $8::jsonb, $9::jsonb, $10::jsonb, case when $11::boolean then now() end) returning id",
    [
      r.no,
      r.candidate,
      r.state,
      r.configVersion,
      r.rulesVersion,
      r.snapshot,
      r.place,
      r.declaration,
      r.checklist,
      r.declarations,
      r.submittedAt,
    ],
  );
  const id = result.rows[0]?.id;
  if (id === undefined) throw new Error('no row');
  return id;
}

async function insertDraft(client: pg.Client, candidate: string): Promise<string> {
  const result = await client.query<{ id: string }>(
    "insert into application_draft (candidate_id, config_version, rules_version) values ($1, 1, 'wbp_cons_2024.v1') returning id",
    [candidate],
  );
  const id = result.rows[0]?.id;
  if (id === undefined) throw new Error('no row');
  return id;
}

// The SQLSTATE and the constraint name of a rejected query.
async function failure(promise: Promise<unknown>): Promise<{ code: unknown; constraint: unknown }> {
  const error = await rejection(promise);
  const record = (typeof error === 'object' && error !== null ? error : {}) as Record<
    string,
    unknown
  >;
  return { code: record.code, constraint: record.constraint };
}

describe('R1-16 the drive migration 0011_application_submit', () => {
  it('R1-16 L5 the migration 0011 is in the history after 0010', async () => {
    await withAdmin(world, DRIVE, async (client) => {
      const names = (await historyOf(client)).map((r) => r.name);
      expect(names).toContain('0011_application_submit');
      expect(names.indexOf('0011_application_submit')).toBe(
        names.indexOf('0010_draft_declarations') + 1,
      );
    });
  });

  it('R1-16 L5 prb_app can take a number and cannot set the sequence', async () => {
    await withLogin(world, APP, DRIVE, async (client) => {
      const next = async (): Promise<string | undefined> =>
        (await client.query<{ n: string }>("select nextval('application_no_seq') as n")).rows[0]?.n;
      expect(await next()).toBe('1');
      expect(await next()).toBe('2');
      expect(await sqlState(client.query("select setval('application_no_seq', 1)"))).toBe('42501');
    });
  });

  it('R1-16 L5 a submitted application needs each submit column', async () => {
    await withLogin(world, APP, DRIVE, async (client) => {
      const insert = (r: Submitted): Promise<string> =>
        withTestActor(client, () => insertApplication(client, r));
      expect(await failure(insert(submitted({ place: null }))), 'no place').toEqual({
        code: '23514',
        constraint: 'application_submitted_check',
      });
      for (const [name, change] of [
        ['no config_version', { configVersion: null }],
        ['no rules_version', { rulesVersion: null }],
        ['no profile_snapshot', { snapshot: null }],
        ['no declaration', { declaration: null }],
        ['no checklist', { checklist: null }],
        // R1-16 after R1-60 (owner decision 2026-12-15): the 2 upload declarations of the draft.
        ['no declarations', { declarations: null }],
        ['no candidate_id', { candidate: null }],
      ] as const) {
        expect(await failure(insert(submitted(change))), name).toEqual({
          code: '23514',
          constraint: 'application_submitted_check',
        });
      }
      expect(await insert(submitted())).toMatch(/^\d+$/);
      // A row with no submitted_at needs no submit column (the rows of the R1-04 tests).
      expect(
        await insert(
          submitted({
            submittedAt: false,
            configVersion: null,
            rulesVersion: null,
            snapshot: null,
            place: null,
            declaration: null,
            checklist: null,
            declarations: null,
          }),
        ),
      ).toMatch(/^\d+$/);
      expect(await failure(insert(submitted({ place: 'x'.repeat(51) }))), '51 characters').toEqual({
        code: '23514',
        constraint: 'application_place_check',
      });
      expect(await failure(insert(submitted({ place: '' }))), 'empty place').toEqual({
        code: '23514',
        constraint: 'application_place_check',
      });
      expect(await insert(submitted({ place: 'ক'.repeat(50) }))).toMatch(/^\d+$/);
      expect(await failure(insert(submitted({ checklist: '{}' }))), 'checklist object').toEqual({
        code: '23514',
        constraint: 'application_checklist_check',
      });
      expect(await failure(insert(submitted({ snapshot: '[]' }))), 'snapshot array').toEqual({
        code: '23514',
        constraint: 'application_profile_snapshot_check',
      });
      expect(await failure(insert(submitted({ declaration: '[]' }))), 'declaration').toEqual({
        code: '23514',
        constraint: 'application_declaration_check',
      });
      expect(await failure(insert(submitted({ declarations: '[]' }))), 'declarations').toEqual({
        code: '23514',
        constraint: 'application_declarations_check',
      });
      expect(await failure(insert(submitted({ configVersion: 0 }))), 'config_version 0').toEqual({
        code: '23514',
        constraint: 'application_config_version_check',
      });
    });
  });

  it('R1-16 L9 (owner decision 2026-12-15) the declarations are the R1-60 column: no upload_declarations', async () => {
    await withAdmin(world, DRIVE, async (client) => {
      const columns = await client.query<{
        table_name: string;
        column_name: string;
        data_type: string;
      }>(
        "select table_name, column_name, data_type from information_schema.columns where table_schema = 'public' and table_name in ('application', 'application_draft') and column_name like '%declarations' order by table_name, column_name",
      );
      expect(columns.rows).toEqual([
        { table_name: 'application', column_name: 'declarations', data_type: 'jsonb' },
        { table_name: 'application_draft', column_name: 'declarations', data_type: 'jsonb' },
      ]);
    });
  });

  it('R1-16 L5 the lock columns of a draft go together', async () => {
    await withLogin(world, APP, DRIVE, async (client) => {
      const draft = await withTestActor(client, () => insertDraft(client, 'cand-16-lock'));
      const application = await withTestActor(client, () =>
        insertApplication(client, submitted({ candidate: 'cand-16-lock' })),
      );
      const mark = (draftId: string, applicationId: string | null): Promise<unknown> =>
        withTestActor(client, () =>
          client.query(
            'update application_draft set submitted_at = now(), application_id = $2 where id = $1',
            [draftId, applicationId],
          ),
        );
      expect(await failure(mark(draft, null)), 'only submitted_at').toEqual({
        code: '23514',
        constraint: 'application_draft_submitted_check',
      });
      // Review fix 6: the foreign key to application.
      expect(await failure(mark(draft, '999999999')), 'no application row').toEqual({
        code: '23503',
        constraint: 'application_draft_application_id_fkey',
      });
      await mark(draft, application);
      const second = await withTestActor(client, () => insertDraft(client, 'cand-16-lock-2'));
      expect(await sqlState(mark(second, application)), 'the same application_id').toBe('23505');
    });
  });

  it('R1-16 P9 no update of a submitted draft', async () => {
    const { locked, open } = await withLogin(world, APP, DRIVE, async (client) => {
      const lockedId = await withTestActor(client, () => insertDraft(client, 'cand-16-p9'));
      const openId = await withTestActor(client, () => insertDraft(client, 'cand-16-p9-open'));
      const application = await withTestActor(client, () =>
        insertApplication(client, submitted({ candidate: 'cand-16-p9' })),
      );
      await withTestActor(client, () =>
        client.query(
          'update application_draft set submitted_at = now(), application_id = $2 where id = $1',
          [lockedId, application],
        ),
      );
      return { locked: lockedId, open: openId };
    });
    const bump = (client: pg.Client, id: string): Promise<unknown> =>
      withTestActor(client, () =>
        client.query('update application_draft set version = version + 1 where id = $1', [id]),
      );
    const refused = { code: '23514', constraint: 'application_draft_lock' };
    await withLogin(world, APP, DRIVE, async (client) => {
      expect(await failure(bump(client, locked)), 'prb_app').toEqual(refused);
      await bump(client, open);
    });
    await withAdmin(world, DRIVE, async (client) => {
      expect(await failure(bump(client, locked)), 'the superuser').toEqual(refused);
      const rows = await client.query<{ id: string; version: number }>(
        'select id, version from application_draft where id = any($1::bigint[]) order by id',
        [[locked, open]],
      );
      expect(rows.rows).toEqual([
        { id: locked, version: 1 },
        { id: open, version: 2 },
      ]);
    });
  });

  it('R1-16 the audit triggers are complete', async () => {
    await withAdmin(world, DRIVE, async (client) => {
      const problems = await client.query('select * from audit_trigger_problems()');
      expect(problems.rows).toEqual([]);
    });
    const countOf = (table: string): Promise<number> =>
      withAdmin(world, DRIVE, async (client) => {
        const r = await client.query<{ n: number }>(
          'select count(*)::int as n from audit_change where table_name = $1',
          [table],
        );
        return r.rows[0]?.n ?? -1;
      });
    const before = {
      application: await countOf('application'),
      draft: await countOf('application_draft'),
    };
    await withLogin(world, APP, DRIVE, async (client) => {
      const draft = await withTestActor(client, () => insertDraft(client, 'cand-16-audit'));
      const application = await withTestActor(client, () =>
        insertApplication(client, submitted({ candidate: 'cand-16-audit' })),
      );
      await withTestActor(client, () =>
        client.query(
          'update application_draft set submitted_at = now(), application_id = $2 where id = $1',
          [draft, application],
        ),
      );
    });
    // The draft: 1 insert and 1 update. The application: 1 insert.
    expect(await countOf('application')).toBe(before.application + 1);
    expect(await countOf('application_draft')).toBe(before.draft + 2);
  });
});
