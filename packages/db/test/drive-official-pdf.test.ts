// R1-131 central migration 0040_drive_official_pdf: the official PDF of the advertisement of a
// drive. The rows are made by SQL. Each statement runs in a transaction that is rolled back.
import { randomBytes, randomUUID } from 'node:crypto';
import type pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { withAdmin, withLogin } from './support/clients.js';
import {
  APP,
  CENTRAL,
  failure,
  inTx,
  insertStaff,
  refusedIn,
  type Run,
} from './support/publish-rows.js';
import { ADMIN_PASSWORD, OTP_DIR_PASSWORD, startWorld, type World } from './support/world.js';

const ADMIN = { user: 'prb_admin', password: ADMIN_PASSWORD };
const OTP_DIR = { user: 'prb_otp_dir', password: OTP_DIR_PASSWORD };
const SA = randomUUID();
const SB = randomUUID();
const AT = '2024-03-01T06:30:00.000Z';

// The 26 characters of an upload ID.
function uploadId(): string {
  return Array.from(randomBytes(26), (n) => 'abcdefghijklmnopqrstuvwxyz234567'[n % 32]).join('');
}

async function insertPdf(
  client: pg.Client,
  change: { uploadId?: string; sizeBytes?: number; sha256?: string; driveCode?: string } = {},
): Promise<string> {
  const id = change.uploadId ?? uploadId();
  await client.query(
    'insert into drive_official_pdf (drive_code, upload_id, object_key, size_bytes, sha256, uploaded_by, issued_at) values ($1, $2, $3, $4, $5, $6, $7)',
    [
      change.driveCode ?? 'drive_a',
      id,
      `files/drive_a/${id}`,
      change.sizeBytes ?? 1000,
      change.sha256 ?? randomBytes(32).toString('base64'),
      SA,
      AT,
    ],
  );
  return id;
}

function set(client: pg.Client, id: string, values: Record<string, unknown>): Promise<unknown> {
  // Each column of the state that `values` does not have is null.
  return client.query(
    'update drive_official_pdf set (state, refusal_code, checked_at, approved_by, approved_at, ended_by, ended_at, end_reason) = (select r.state, r.refusal_code, r.checked_at, r.approved_by, r.approved_at, r.ended_by, r.ended_at, r.end_reason from jsonb_populate_record(null::drive_official_pdf, $2::jsonb) r) where upload_id = $1',
    [id, JSON.stringify({ state: 'pending', ...values })],
  );
}

const WAITING = { state: 'waiting', checked_at: AT };
const PUBLIC = { ...WAITING, state: 'public', approved_by: SB, approved_at: AT };
const REPLACED = { ...PUBLIC, state: 'replaced', ended_by: SB, ended_at: AT };
const REMOVED = { ...WAITING, state: 'removed', ended_by: SA, ended_at: AT, end_reason: 'Wrong' };

let world: World;

beforeAll(async () => {
  world = await startWorld();
  await world.stateC();
  await withAdmin(world, CENTRAL, (client) =>
    inTx(
      client,
      async (c) => {
        await insertStaff(c, SA, 'sa@prb.example.test', 'RINA DAS');
        await insertStaff(c, SB, 'sb@prb.example.test', 'TAPAS GHOSH');
        await c.query(
          "insert into drive_database (drive_code, host, port, database_name, state) values ('drive_a', 'localhost', 5432, 'prb_drive_drive_a', 'ready') on conflict do nothing",
        );
      },
      { commit: true },
    ),
  );
});

afterAll(async () => {
  await world.stop();
});

describe('R1-131 the table of the official PDF', () => {
  it('TC-R1-131-01 named constraints, the 2 indexes and the audit triggers', async () => {
    await withAdmin(world, CENTRAL, async (client) => {
      const constraints = await client.query<{ name: string }>(
        "select conname::text as name from pg_constraint where conrelid = 'public.drive_official_pdf'::regclass and contype <> 'n' order by 1",
      );
      expect(constraints.rows.map((row) => row.name).sort()).toEqual([
        'drive_official_pdf_approved_by_fkey',
        'drive_official_pdf_approver_check',
        'drive_official_pdf_drive_code_fkey',
        'drive_official_pdf_end_reason_check',
        'drive_official_pdf_ended_by_fkey',
        'drive_official_pdf_object_key_key',
        'drive_official_pdf_pkey',
        'drive_official_pdf_refusal_code_check',
        'drive_official_pdf_sha256_check',
        'drive_official_pdf_size_bytes_check',
        'drive_official_pdf_state_check',
        'drive_official_pdf_upload_id_check',
        'drive_official_pdf_uploaded_by_fkey',
        'drive_official_pdf_values_check',
      ]);
      const indexes = await client.query<{ name: string }>(
        "select indexname::text as name from pg_indexes where tablename = 'drive_official_pdf' and indexdef like '%WHERE%' order by 1",
      );
      expect(indexes.rows.map((row) => row.name)).toEqual([
        'drive_official_pdf_one_public_key',
        'drive_official_pdf_one_waiting_key',
      ]);
      const triggers = await client.query<{ name: string }>(
        "select tgname::text as name from pg_trigger where tgrelid = 'public.drive_official_pdf'::regclass and not tgisinternal order by 1",
      );
      expect(triggers.rows.map((row) => row.name)).toEqual([
        'audit_delete_guard',
        'audit_row',
        'audit_truncate',
      ]);
      expect((await client.query('select * from audit_trigger_problems()')).rows).toEqual([]);
    });
  });

  it('TC-R1-131-02 prb_admin changes the state only; prb_app reads the public columns only', async () => {
    const denied = { code: '42501', message: 'permission denied for table drive_official_pdf' };
    await withLogin(world, ADMIN, CENTRAL, async (admin) => {
      await inTx(admin, async (c) => {
        const id = await insertPdf(c);
        await set(c, id, WAITING);
        await set(c, id, PUBLIC);
        const { rows } = await c.query('select state, uploaded_by from drive_official_pdf');
        expect(rows).toEqual([{ state: 'public', uploaded_by: SA }]);
      });
      // No audit context: the audit trigger refuses the row.
      expect(await failure(insertPdf(admin))).toMatchObject({ message: 'audit_context_missing' });
      const fixed: Run[] = [
        (c) => c.query('update drive_official_pdf set drive_code = drive_code'),
        (c) => c.query('update drive_official_pdf set object_key = object_key'),
        (c) => c.query('update drive_official_pdf set size_bytes = size_bytes'),
        (c) => c.query('update drive_official_pdf set sha256 = sha256'),
        (c) => c.query('update drive_official_pdf set uploaded_by = uploaded_by'),
        (c) => c.query('delete from drive_official_pdf'),
      ];
      for (const run of fixed) expect(await refusedIn(admin, run)).toMatchObject(denied);
    });
    await withLogin(world, APP, CENTRAL, async (app) => {
      const read = await app.query(
        'select drive_code, state, object_key, size_bytes, approved_at from drive_official_pdf',
      );
      expect(read.rows).toEqual([]);
      const statements: Run[] = [
        (c) => c.query('select uploaded_by from drive_official_pdf'),
        (c) => c.query('select sha256 from drive_official_pdf'),
        (c) => insertPdf(c),
        (c) => c.query("update drive_official_pdf set state = 'removed'"),
        (c) => c.query('delete from drive_official_pdf'),
      ];
      for (const run of statements) expect(await refusedIn(app, run)).toMatchObject(denied);
    });
    const select: Run = (c) => c.query('select state from drive_official_pdf');
    await withLogin(world, OTP_DIR, CENTRAL, async (client) => {
      expect(await refusedIn(client, select)).toMatchObject(denied);
    });
    await withAdmin(world, CENTRAL, async (client) => {
      expect(await refusedIn(client, select, { role: 'prb_read' })).toMatchObject(denied);
    });
  });

  it('TC-R1-131-03 the uploader cannot approve; 1 waiting and 1 public PDF for each drive', async () => {
    await withLogin(world, ADMIN, CENTRAL, async (admin) => {
      const own: Run = async (c) => set(c, await insertPdf(c), { ...PUBLIC, approved_by: SA });
      expect(await refusedIn(admin, own)).toMatchObject({
        constraint: 'drive_official_pdf_approver_check',
      });
      for (const [values, constraint] of [
        [WAITING, 'drive_official_pdf_one_waiting_key'],
        [PUBLIC, 'drive_official_pdf_one_public_key'],
      ] as const) {
        const refused = await inTx(admin, async (c) => {
          await set(c, await insertPdf(c), values);
          const second = await insertPdf(c);
          return failure(set(c, second, values));
        });
        expect(refused).toMatchObject({ code: '23505', constraint });
      }
      // The old public PDF is replaced, a new one waits: no conflict.
      await inTx(admin, async (c) => {
        await set(c, await insertPdf(c), REPLACED);
        await set(c, await insertPdf(c), PUBLIC);
        await set(c, await insertPdf(c), WAITING);
        await set(c, await insertPdf(c), REMOVED);
      });
    });
  });

  it('TC-R1-131-04 each state has its own values, and each value has its form', async () => {
    const values = 'drive_official_pdf_values_check';
    const cases: [Record<string, unknown>, string][] = [
      [{ state: 'other' }, 'drive_official_pdf_state_check'],
      [{ checked_at: AT }, values],
      [{ state: 'waiting' }, values],
      [{ ...WAITING, approved_by: SB, approved_at: AT }, values],
      [{ state: 'refused', checked_at: AT }, values],
      [{ ...PUBLIC, approved_by: null }, values],
      [{ ...PUBLIC, approved_at: null }, values],
      [{ ...REPLACED, ended_at: null }, values],
      [{ ...REPLACED, end_reason: 'x' }, values],
      [{ ...REMOVED, end_reason: null }, values],
      [{ ...REMOVED, approved_by: SB }, values],
      [{ ...REMOVED, end_reason: '' }, 'drive_official_pdf_end_reason_check'],
      [{ ...REMOVED, end_reason: 'x'.repeat(1001) }, 'drive_official_pdf_end_reason_check'],
      [
        { state: 'refused', checked_at: AT, refusal_code: 'A value' },
        'drive_official_pdf_refusal_code_check',
      ],
    ];
    await withLogin(world, ADMIN, CENTRAL, async (admin) => {
      for (const [change, constraint] of cases) {
        const run: Run = async (c) => set(c, await insertPdf(c), change);
        expect(await refusedIn(admin, run), JSON.stringify(change).slice(0, 200)).toMatchObject({
          code: '23514',
          constraint,
        });
      }
      const inserts: [Run, string][] = [
        [(c) => insertPdf(c, { sizeBytes: 0 }), 'drive_official_pdf_size_bytes_check'],
        [(c) => insertPdf(c, { sha256: 'x' }), 'drive_official_pdf_sha256_check'],
        [(c) => insertPdf(c, { uploadId: 'x' }), 'drive_official_pdf_upload_id_check'],
        [(c) => insertPdf(c, { driveCode: 'no_drive' }), 'drive_official_pdf_drive_code_fkey'],
      ];
      for (const [run, constraint] of inserts) {
        expect(await refusedIn(admin, run)).toMatchObject({ constraint });
      }
    });
  });
});
