// R1-15 drive migration 0008: the table application_file (lead decision L3). 1 row for each upload
// link of a candidate. prb_app has SELECT, INSERT and UPDATE, no DELETE. The runner adds the audit
// triggers. @prb/db cannot use @prb/test-world (it depends on @prb/db): the world of this package
// gives the state A of the plan (prb_central and the drive drive_a with all files).
import type pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { withTestActor } from './support/actor.js';
import { driveDb, historyOf, withAdmin, withLogin } from './support/clients.js';
import { sqlState } from './support/errors.js';
import { APP_PASSWORD, MIGRATOR_PASSWORD, startWorld, type World } from './support/world.js';

const APP = { user: 'prb_app', password: APP_PASSWORD };
const MIGRATOR = { user: 'prb_migrator', password: MIGRATOR_PASSWORD };
const DRIVE = driveDb('drive_a');

let world: World;

beforeAll(async () => {
  world = await startWorld();
  await world.drives('drive_a');
  // 1 draft row before the check of the history (the migration runs on a drive with drafts).
  await withAdmin(world, DRIVE, async (client) => {
    await client.query(
      "insert into application_draft (candidate_id, config_version, rules_version) values ('cand-44-draft', 1, 'wbp_cons_2024.v1')",
    );
  });
});

afterAll(async () => {
  await world.stop();
});

const CHECKSUM = 'A'.repeat(43) + '=';

type Row = {
  candidate: string;
  uploadId: string;
  slot: string;
  objectKey: string;
  size: number;
  sha256: string;
  state: string;
  refusalCode: string | null;
  checkedAt: boolean;
  printState: string;
  printKey: string | null;
};

// A good row; each test changes the parts it checks.
function row(n: number, change: Partial<Row> = {}): Row {
  const id = 'abcdefgh'.charAt(n % 8).repeat(26);
  return {
    candidate: 'cand-44',
    uploadId: id,
    slot: 'photo',
    objectKey: `files/drive_a/${id}`,
    size: 1000,
    sha256: CHECKSUM,
    state: 'pending',
    refusalCode: null,
    checkedAt: false,
    printState: 'none',
    printKey: null,
    ...change,
  };
}

function insertFile(client: pg.Client, r: Row): Promise<unknown> {
  return client.query(
    "insert into application_file (candidate_id, upload_id, slot, object_key, content_type, size_bytes, sha256, config_version, state, refusal_code, issued_at, checked_at, print_key, print_size_bytes, print_sha256, print_state) values ($1, $2, $3, $4, 'image/jpeg', $5, $6, 1, $7, $8, now(), case when $9::boolean then now() end, $10, case when $10::text is null then null else 100 end, case when $10::text is null then null else $6 end, $11)",
    [
      r.candidate,
      r.uploadId,
      r.slot,
      r.objectKey,
      r.size,
      r.sha256,
      r.state,
      r.refusalCode,
      r.checkedAt,
      r.printKey,
      r.printState,
    ],
  );
}

// A unique upload ID of 26 characters of the set a-z, 2-7 for the counter n.
function id26(n: number): string {
  const letters = 'abcdefghijklmnopqrstuvwxyz234567';
  const a = letters.charAt(Math.floor(n / 32) % 32);
  const b = letters.charAt(n % 32);
  return `${a}${b}`.repeat(13);
}

describe('R1-15 the drive table application_file', () => {
  it('TC-R1-15-44 (a) prb_app cannot remove a file row', async () => {
    await withAdmin(world, DRIVE, async (client) => {
      for (const [privilege, expected] of [
        ['SELECT', true],
        ['INSERT', true],
        ['UPDATE', true],
        ['DELETE', false],
        ['TRUNCATE', false],
      ] as const) {
        const result = await client.query<{ has: boolean }>(
          "select has_table_privilege('prb_app', 'public.application_file', $1) as has",
          [privilege],
        );
        expect(result.rows[0]?.has, privilege).toBe(expected);
      }
    });
    await withLogin(world, APP, DRIVE, async (client) => {
      await withTestActor(client, () =>
        insertFile(
          client,
          row(0, {
            candidate: 'cand-44a',
            uploadId: id26(1),
            objectKey: `files/drive_a/${id26(1)}`,
          }),
        ),
      );
      expect(
        await sqlState(
          withTestActor(client, () =>
            client.query("delete from application_file where candidate_id = 'cand-44a'"),
          ),
        ),
      ).toBe('42501');
      expect(
        await sqlState(withTestActor(client, () => client.query('truncate application_file'))),
      ).toBe('42501');
    });
  });

  it('TC-R1-171-01 prb_read reads exactly 9 columns and has no other right', async () => {
    await withAdmin(world, DRIVE, async (client) => {
      const columns = await client.query<{ name: string }>(
        "select attname::text as name from pg_attribute where attrelid = 'public.application_file'::regclass and attnum > 0 and not attisdropped and has_column_privilege('prb_read', attrelid, attnum, 'SELECT') order by attnum",
      );
      expect(columns.rows.map((r) => r.name)).toEqual([
        'id',
        'candidate_id',
        'slot',
        'content_type',
        'size_bytes',
        'state',
        'refusal_code',
        'issued_at',
        'checked_at',
      ]);
      const others = await client.query<{ p: string }>(
        "select p from unnest(array['INSERT', 'UPDATE', 'REFERENCES']) p where has_any_column_privilege('prb_read', 'public.application_file', p) union all select p from unnest(array['SELECT', 'DELETE', 'TRUNCATE', 'TRIGGER']) p where has_table_privilege('prb_read', 'public.application_file', p)",
      );
      expect(others.rows).toEqual([]);
    });
  });

  it('TC-R1-171-02 a member of prb_read reads the documents, and no path of a file', async () => {
    await withAdmin(world, DRIVE, async (client) => {
      // All rows of this test go away with the rollback.
      await client.query('begin');
      try {
        await client.query(
          "insert into application (application_no, name, candidate_id) values ('A-0171', 'Rahim Sk', 'cand-171')",
        );
        await insertFile(
          client,
          row(0, {
            candidate: 'cand-171',
            uploadId: id26(171),
            slot: 'document.caste_certificate',
            objectKey: `files/drive_a/${id26(171)}`,
            state: 'checked',
            checkedAt: true,
          }),
        );
        await client.query('set local role prb_read');
        const documents = await client.query(
          "select a.application_no, f.slot, f.content_type, f.size_bytes, f.state from v_application a join application_file f on f.candidate_id = a.candidate_id where a.application_no = 'A-0171'",
        );
        expect(documents.rows).toEqual([
          {
            application_no: 'A-0171',
            slot: 'document.caste_certificate',
            content_type: 'image/jpeg',
            size_bytes: 1000,
            state: 'checked',
          },
        ]);
        const refused = async (attempt: () => Promise<unknown>, label: string): Promise<void> => {
          await client.query('savepoint s');
          expect(await sqlState(attempt()), label).toBe('42501');
          await client.query('rollback to savepoint s');
        };
        await refused(() => client.query('select object_key from application_file'), 'path');
        await refused(() => client.query('select print_key from application_file'), 'print path');
        await refused(() => client.query('select * from application_file'), 'all columns');
        await refused(
          () => client.query("update application_file set state = 'refused'"),
          'a write',
        );
      } finally {
        await client.query('rollback');
      }
    });
  });

  it('TC-R1-15-44 (b) the checks refuse bad rows', async () => {
    await withLogin(world, APP, DRIVE, async (client) => {
      let n = 10;
      // A new row: its own upload ID and object key, so only the changed part can fail.
      const fresh = (change: Partial<Row> = {}): Row => {
        n += 1;
        return row(0, {
          candidate: `cand-44b-${String(n)}`,
          uploadId: id26(n),
          objectKey: `files/drive_a/${id26(n)}`,
          ...change,
        });
      };
      const state = (r: Row): Promise<unknown> =>
        sqlState(withTestActor(client, () => insertFile(client, r)));
      expect(await state(fresh({ state: 'x' })), 'state x').toBe('23514');
      expect(await state(fresh({ size: 0 })), 'size_bytes 0').toBe('23514');
      expect(await state(fresh({ size: 2_097_153 })), 'size_bytes above 2 MiB').toBe('23514');
      expect(await state(fresh({ sha256: 'A'.repeat(10) })), 'sha256 of 10 characters').toBe(
        '23514',
      );
      expect(await state(fresh({ state: 'refused', checkedAt: false })), 'refused, no code').toBe(
        '23514',
      );
      expect(
        await state(fresh({ printState: 'made', printKey: null })),
        'made with no print_key',
      ).toBe('23514');

      // The unique index of the checked slot.
      const first = fresh({ candidate: 'cand-44-slot', state: 'checked', checkedAt: true });
      await withTestActor(client, () => insertFile(client, first));
      const second = fresh({ candidate: 'cand-44-slot', state: 'checked', checkedAt: true });
      expect(await state(second), 'a second checked row of 1 slot').toBe('23505');
      expect(await state({ ...fresh(), uploadId: first.uploadId }), 'the same upload_id').toBe(
        '23505',
      );
      expect(await state({ ...fresh(), objectKey: first.objectKey }), 'the same object_key').toBe(
        '23505',
      );

      // Accepted: 2 checked rows of 2 slots; a replaced and a checked row of 1 slot.
      await withTestActor(client, () =>
        insertFile(
          client,
          fresh({
            candidate: 'cand-44-slot',
            slot: 'signature',
            state: 'checked',
            checkedAt: true,
          }),
        ),
      );
      await withTestActor(client, () =>
        insertFile(
          client,
          fresh({ candidate: 'cand-44-repl', state: 'replaced', checkedAt: true }),
        ),
      );
      await withTestActor(client, () =>
        insertFile(client, fresh({ candidate: 'cand-44-repl', state: 'checked', checkedAt: true })),
      );
    });
  });

  it('TC-R1-15-44 (c) the file sorts after 0007 and runs on a database with drafts', async () => {
    await withAdmin(world, DRIVE, async (client) => {
      const names = (await historyOf(client)).map((r) => r.name);
      expect(names).toContain('0008_application_file');
      expect(names.indexOf('0008_application_file')).toBe(
        names.indexOf('0007_application_draft') + 1,
      );
      const drafts = await client.query<{ n: number }>(
        'select count(*)::int as n from application_draft',
      );
      expect(drafts.rows[0]?.n).toBeGreaterThanOrEqual(1);
    });
  });

  it('TC-R1-15-44 (triggers) the audit triggers are on the table', async () => {
    await withAdmin(world, DRIVE, async (client) => {
      const problems = await client.query('select * from audit_trigger_problems()');
      expect(problems.rows).toEqual([]);
    });
    const before = await withAdmin(world, DRIVE, async (client) => {
      const r = await client.query<{ n: number }>(
        "select count(*)::int as n from audit_change where table_name = 'application_file'",
      );
      return r.rows[0]?.n ?? -1;
    });
    await withLogin(world, MIGRATOR, DRIVE, async (client) => {
      await insertFile(
        client,
        row(0, {
          candidate: 'cand-44t',
          uploadId: id26(900),
          objectKey: `files/drive_a/${id26(900)}`,
        }),
      );
    });
    await withAdmin(world, DRIVE, async (client) => {
      const r = await client.query<{ table_name: string; operation: string; db_user: string }>(
        "select table_name, operation, db_user from audit_change where table_name = 'application_file' order by id offset $1",
        [before],
      );
      expect(r.rows).toEqual([
        { table_name: 'application_file', operation: 'INSERT', db_user: 'prb_migrator' },
      ]);
    });
  });
});
