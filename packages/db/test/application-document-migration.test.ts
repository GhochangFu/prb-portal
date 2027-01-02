// R1-17 drive migration 0015 (lead decision L5): the tables application_document and
// application_message. prb_app has SELECT and INSERT only. The runner adds the audit triggers.
// Item gate R2: the table document_todo (the todo list of the documents sweep): a trigger on
// application adds the rows, a trigger on application_document and on application_message deletes
// them; prb_app has SELECT only.
// @prb/db cannot use @prb/test-world (it depends on @prb/db): the world of this package gives the
// state A of the plan (prb_central and the drive drive_a with all files).
import type pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createDriveDatabase, migrateAllDrives } from '../src/index.js';
import { withTestActor } from './support/actor.js';
import { driveDb, historyOf, withAdmin, withLogin } from './support/clients.js';
import { sqlState } from './support/errors.js';
import { testFolder } from './support/folders.js';
import { APP_PASSWORD, MIGRATOR_PASSWORD, startWorld, type World } from './support/world.js';

const APP = { user: 'prb_app', password: APP_PASSWORD };
const MIGRATOR = { user: 'prb_migrator', password: MIGRATOR_PASSWORD };
const DRIVE = driveDb('drive_a');
const TABLES = ['application_document', 'application_message'] as const;
const TODO = 'document_todo';

let world: World;
// The IDs of 2 application rows (the foreign keys of the new tables).
let first = '';
let second = '';

beforeAll(async () => {
  world = await startWorld();
  await world.drives('drive_a');
  await withAdmin(world, DRIVE, async (client) => {
    const insert = async (no: string, candidate: string): Promise<string> => {
      const result = await client.query<{ id: string }>(
        "insert into application (application_no, name, candidate_id, state) values ($1, 'Rahim Sk', $2, 'draft') returning id",
        [no, candidate],
      );
      const id = result.rows[0]?.id;
      if (id === undefined) throw new Error('no row');
      return id;
    };
    first = await insert('DOC00001', 'cand-17-a');
    second = await insert('DOC00002', 'cand-17-b');
  });
});

afterAll(async () => {
  await world.stop();
});

const CHECKSUM = 'A'.repeat(43) + '=';

type Document = {
  applicationId: string;
  kind: string;
  digest: string;
  templateCode: string;
  templateVersion: number;
  language: string;
  objectKey: string;
  size: number;
  sha256: string;
};

type Message = {
  applicationId: string;
  kind: string;
  channel: string;
  state: string;
  jobId: string | null;
  templateCode: string;
};

let counter = 0;

// A unique key part of 26 characters of the set a-z, 2-7 for the counter n.
function id26(n: number): string {
  const letters = 'abcdefghijklmnopqrstuvwxyz234567';
  const a = letters.charAt(Math.floor(n / 32) % 32);
  const b = letters.charAt(n % 32);
  return `${a}${b}`.repeat(13);
}

// A good document row; each test changes the parts it checks.
function documentRow(change: Partial<Document> = {}): Document {
  counter += 1;
  return {
    applicationId: first,
    kind: 'application_pdf',
    digest: counter.toString(16).padStart(64, '0'),
    templateCode: 'application_pdf_standard',
    templateVersion: 1,
    language: 'en',
    objectKey: `documents/drive_a/${id26(counter)}`,
    size: 1000,
    sha256: CHECKSUM,
    ...change,
  };
}

function messageRow(change: Partial<Message> = {}): Message {
  return {
    applicationId: first,
    kind: 'confirmation',
    channel: 'sms',
    state: 'queued',
    jobId: '0b6f6a1e-0000-4000-8000-000000000001',
    templateCode: 'application_complete_sms_en',
    ...change,
  };
}

function insertDocument(client: pg.Client, r: Document): Promise<unknown> {
  return client.query(
    'insert into application_document (application_id, kind, source_digest, template_code, template_version, language, object_key, size_bytes, sha256, made_at) values ($1, $2, $3, $4, $5, $6, $7, $8, $9, now())',
    [
      r.applicationId,
      r.kind,
      r.digest,
      r.templateCode,
      r.templateVersion,
      r.language,
      r.objectKey,
      r.size,
      r.sha256,
    ],
  );
}

function insertMessage(client: pg.Client, r: Message): Promise<unknown> {
  return client.query(
    'insert into application_message (application_id, kind, channel, state, job_id, template_code, queued_at) values ($1, $2, $3, $4, $5, $6, now())',
    [r.applicationId, r.kind, r.channel, r.state, r.jobId, r.templateCode],
  );
}

let submitCounter = 0;

// Inserts a submitted application (the submit columns of 0011, the fee pair of 0012). The state
// 'draft' gives a row with no submit time.
async function insertApplication(
  client: pg.Client,
  paymentState: 'pending' | 'paid' | 'not_required',
  state: 'submitted' | 'draft' = 'submitted',
): Promise<string> {
  submitCounter += 1;
  const n = String(submitCounter).padStart(6, '0');
  const submitted = state === 'submitted';
  const result = await client.query<{ id: string }>(
    'insert into application (application_no, name, candidate_id, state, fee, payment_state, config_version, rules_version, profile_snapshot, place, declaration, checklist, declarations, submitted_at) values ($1, \'Test Name\', $2, $3, $4::numeric, $5, 1, \'t_nofee_2024.v1\', \'{"name":"x"}\'::jsonb, \'Kolkata\', \'{"set":"constable2024","items":["a"]}\'::jsonb, \'["name"]\'::jsonb, \'{"photo":{"textVersion":1},"signature":{"textVersion":1}}\'::jsonb, case when $6::boolean then now() end) returning id',
    [
      `TD${n}`,
      `cand-todo-${n}`,
      state,
      paymentState === 'not_required' ? '0' : '170.00',
      submitted ? paymentState : null,
      submitted,
    ],
  );
  const id = result.rows[0]?.id;
  if (id === undefined) throw new Error('no row');
  return id;
}

// The todo rows of the applications, by id and kind.
async function todoOf(ids: readonly string[]): Promise<{ id: string; kind: string }[]> {
  return withAdmin(world, DRIVE, async (client) => {
    const result = await client.query<{ id: string; kind: string }>(
      'select application_id::text as id, kind from document_todo where application_id = any($1::bigint[]) order by application_id, kind',
      [ids],
    );
    return result.rows;
  });
}

describe('R1-17 the drive migration 0015_application_document', () => {
  it('R1-17 L5 the migration 0015 is in the history', async () => {
    await withAdmin(world, DRIVE, async (client) => {
      const names = (await historyOf(client)).map((r) => r.name);
      expect(names).toContain('0015_application_document');
      // R1-68 (merge of main): 0016_application_hold comes after it; 0015 follows 0014.
      expect(names.indexOf('0015_application_document')).toBe(
        names.indexOf('0014_draft_summary_outbox') + 1,
      );
    });
  });

  it('TC-R1-17-29 prb_app can select and insert only', async () => {
    await withAdmin(world, DRIVE, async (client) => {
      for (const table of TABLES) {
        for (const [role, privilege, expected] of [
          ['prb_app', 'SELECT', true],
          ['prb_app', 'INSERT', true],
          ['prb_app', 'UPDATE', false],
          ['prb_app', 'DELETE', false],
          ['prb_app', 'TRUNCATE', false],
          ['prb_read', 'SELECT', false],
          ['prb_read', 'INSERT', false],
          ['prb_read', 'UPDATE', false],
          ['prb_read', 'DELETE', false],
          ['prb_read', 'TRUNCATE', false],
        ] as const) {
          const result = await client.query<{ has: boolean }>(
            'select has_table_privilege($1, $2, $3) as has',
            [role, `public.${table}`, privilege],
          );
          expect(result.rows[0]?.has, `${role} ${table} ${privilege}`).toBe(expected);
        }
      }
    });
    await withLogin(world, APP, DRIVE, async (client) => {
      await withTestActor(client, async () => {
        await insertDocument(client, documentRow({ applicationId: second }));
        await insertMessage(client, messageRow({ applicationId: second }));
      });
      const state = (run: () => Promise<unknown>): Promise<unknown> =>
        sqlState(withTestActor(client, run));
      expect(
        await state(() => client.query('update application_document set sha256 = sha256')),
      ).toBe('42501');
      expect(await state(() => client.query('delete from application_document'))).toBe('42501');
      expect(await state(() => client.query('update application_message set state = state'))).toBe(
        '42501',
      );
      expect(await state(() => client.query('delete from application_message'))).toBe('42501');
      const rows = await client.query<{ n: number }>(
        'select (select count(*) from application_document where application_id = $1)::int + (select count(*) from application_message where application_id = $1)::int as n',
        [second],
      );
      expect(rows.rows[0]?.n).toBe(2);
    });
  });

  it('TC-R1-17-30 (todo) prb_app can select the todo rows only', async () => {
    await withAdmin(world, DRIVE, async (client) => {
      for (const [role, privilege, expected] of [
        ['prb_app', 'SELECT', true],
        ['prb_app', 'INSERT', false],
        ['prb_app', 'UPDATE', false],
        ['prb_app', 'DELETE', false],
        ['prb_app', 'TRUNCATE', false],
        ['prb_read', 'SELECT', false],
        ['prb_read', 'INSERT', false],
        ['prb_read', 'UPDATE', false],
        ['prb_read', 'DELETE', false],
        ['prb_read', 'TRUNCATE', false],
      ] as const) {
        const result = await client.query<{ has: boolean }>(
          'select has_table_privilege($1, $2, $3) as has',
          [role, `public.${TODO}`, privilege],
        );
        expect(result.rows[0]?.has, `${role} ${privilege}`).toBe(expected);
      }
    });
    await withLogin(world, APP, DRIVE, async (client) => {
      const state = (run: () => Promise<unknown>): Promise<unknown> =>
        sqlState(withTestActor(client, run));
      expect(
        await state(() =>
          client.query(
            "insert into document_todo (application_id, kind) values ($1, 'application_pdf')",
            [first],
          ),
        ),
      ).toBe('42501');
      expect(
        await state(() => client.query("update document_todo set kind = 'application_pdf'")),
      ).toBe('42501');
      expect(await state(() => client.query('delete from document_todo'))).toBe('42501');
    });
  });

  it('TC-R1-17-30 (todo) a submit and a complete application add their todo rows 1 time', async () => {
    const { pending, complete, draft } = await withLogin(world, APP, DRIVE, (client) =>
      withTestActor(client, async () => ({
        pending: await insertApplication(client, 'pending'),
        complete: await insertApplication(client, 'not_required'),
        draft: await insertApplication(client, 'pending', 'draft'),
      })),
    );
    expect(await todoOf([pending, complete, draft])).toEqual([
      { id: pending, kind: 'application_pdf' },
      { id: complete, kind: 'application_pdf' },
      { id: complete, kind: 'confirmation' },
    ]);
    // The payment makes the application complete: its confirmation row.
    await withLogin(world, APP, DRIVE, (client) =>
      withTestActor(client, () =>
        client.query("update application set payment_state = 'paid' where id = $1", [pending]),
      ),
    );
    expect(await todoOf([pending])).toEqual([
      { id: pending, kind: 'application_pdf' },
      { id: pending, kind: 'confirmation' },
    ]);
    // The insert of the PDF row and of the second confirmation row deletes the row of the job;
    // a later change of the application adds none again.
    await withLogin(world, APP, DRIVE, async (client) => {
      for (const id of [pending, complete]) {
        await withTestActor(client, () =>
          insertDocument(client, documentRow({ applicationId: id })),
        );
        await withTestActor(client, () =>
          insertMessage(client, messageRow({ applicationId: id, jobId: null, state: 'skipped' })),
        );
        expect(await todoOf([id])).toEqual([{ id, kind: 'confirmation' }]);
        await withTestActor(client, () =>
          insertMessage(
            client,
            messageRow({ applicationId: id, channel: 'email', jobId: null, state: 'skipped' }),
          ),
        );
      }
      await withTestActor(client, () =>
        client.query("update application set place = 'Howrah' where id = any($1::bigint[])", [
          [pending, complete],
        ]),
      );
      // An application with its 2 rows that becomes complete again gets no confirmation row.
      for (const paymentState of ['pending', 'paid']) {
        await withTestActor(client, () =>
          client.query('update application set payment_state = $2 where id = $1', [
            pending,
            paymentState,
          ]),
        );
      }
    });
    expect(await todoOf([pending, complete, draft])).toEqual([]);
    // The insert and the delete of a todo row write audit rows.
    await withAdmin(world, DRIVE, async (client) => {
      const result = await client.query<{ operation: string; n: number }>(
        "select operation, count(*)::int as n from audit_change where table_name = 'document_todo' and (coalesce(new_row, old_row) ->> 'application_id') = any($1::text[]) group by operation order by operation",
        [[pending, complete]],
      );
      expect(result.rows).toEqual([
        { operation: 'DELETE', n: 4 },
        { operation: 'INSERT', n: 4 },
      ]);
    });
  });

  it('TC-R1-17-30 (todo) the trigger also runs for a session with the triggers of the origin off', async () => {
    await withAdmin(world, DRIVE, async (client) => {
      const result = await client.query<{ table: string; enabled: string }>(
        "select tgrelid::regclass::text as table, tgenabled::text as enabled from pg_trigger where tgname = 'document_todo' order by 1",
      );
      expect(result.rows).toEqual([
        { table: 'application', enabled: 'A' },
        { table: 'application_document', enabled: 'A' },
        { table: 'application_message', enabled: 'A' },
      ]);
      await client.query('set session_replication_role = replica');
      try {
        const id = await insertApplication(client, 'not_required');
        expect(await todoOf([id])).toEqual([
          { id, kind: 'application_pdf' },
          { id, kind: 'confirmation' },
        ]);
      } finally {
        await client.query('set session_replication_role = origin');
      }
    });
  });

  it('TC-R1-17-29 the checks refuse a bad row', async () => {
    await withLogin(world, MIGRATOR, DRIVE, async (client) => {
      const documentState = (r: Document): Promise<unknown> => sqlState(insertDocument(client, r));
      const messageState = (r: Message): Promise<unknown> => sqlState(insertMessage(client, r));
      expect(await documentState(documentRow({ kind: 'admit_card' })), 'kind').toBe('23514');
      expect(await documentState(documentRow({ language: 'hi' })), 'language').toBe('23514');
      expect(
        await documentState(documentRow({ objectKey: `files/drive_a/${id26(500)}` })),
        'object_key',
      ).toBe('23514');
      expect(
        await documentState(documentRow({ digest: 'a'.repeat(63) })),
        'source_digest of 63 characters',
      ).toBe('23514');
      expect(await documentState(documentRow({ templateVersion: 0 })), 'template_version').toBe(
        '23514',
      );
      expect(await documentState(documentRow({ size: 0 })), 'size_bytes').toBe('23514');
      expect(await documentState(documentRow({ sha256: 'x' })), 'sha256').toBe('23514');
      expect(
        await messageState(messageRow({ state: 'queued', jobId: null })),
        'queued, no job_id',
      ).toBe('23514');
      expect(await messageState(messageRow({ state: 'skipped' })), 'skipped with a job_id').toBe(
        '23514',
      );
      expect(await messageState(messageRow({ channel: 'push' })), 'channel').toBe('23514');

      // The unique keys.
      const good = documentRow();
      await insertDocument(client, good);
      expect(
        await documentState(documentRow({ digest: good.digest })),
        'the same application, kind and source_digest',
      ).toBe('23505');
      expect(
        await documentState(documentRow({ objectKey: good.objectKey })),
        'the same object_key',
      ).toBe('23505');
      await insertMessage(client, messageRow({ channel: 'email', state: 'skipped', jobId: null }));
      expect(
        await messageState(messageRow({ channel: 'email' })),
        'the same application, kind and channel',
      ).toBe('23505');
    });
  });

  it('TC-R1-17-62 the 2 tables have the audit triggers', async () => {
    await withAdmin(world, DRIVE, async (client) => {
      const problems = await client.query('select * from audit_trigger_problems()');
      expect(problems.rows).toEqual([]);
      for (const table of [...TABLES, TODO]) {
        const triggers = await client.query<{ name: string }>(
          'select tgname::text as name from pg_trigger where tgrelid = $1::regclass and not tgisinternal order by tgname',
          [`public.${table}`],
        );
        const names = triggers.rows.map((r) => r.name);
        expect(names, table).toEqual(
          expect.arrayContaining(['audit_delete_guard', 'audit_row', 'audit_truncate']),
        );
      }
    });
    const count = (table: string): Promise<number> =>
      withAdmin(world, DRIVE, async (client) => {
        const r = await client.query<{ n: number }>(
          "select count(*)::int as n from audit_change where table_name = $1 and operation = 'INSERT'",
          [table],
        );
        return r.rows[0]?.n ?? -1;
      });
    const beforeDocument = await count('application_document');
    const beforeMessage = await count('application_message');
    await withLogin(world, APP, DRIVE, async (client) => {
      await withTestActor(client, () => insertDocument(client, documentRow()));
      await withTestActor(client, () =>
        insertMessage(client, messageRow({ channel: 'email', applicationId: second })),
      );
    });
    expect(await count('application_document')).toBe(beforeDocument + 1);
    expect(await count('application_message')).toBe(beforeMessage + 1);
  });
});

describe('R1-17 the migration 0015 on a database at 0012', () => {
  it('TC-R1-17-30 (todo) the migration adds the todo rows of the submitted applications', async () => {
    const dir = await testFolder('drive', {}, undefined, {
      only: [
        '0001_standard_schema',
        '0002_audit_log',
        '0003_outbox_summary',
        '0004_no_application_delete',
        '0005_audit_delete_guard',
        '0006_audit_redaction',
        '0007_application_draft',
        '0008_application_file',
        '0009_audit_read_index',
        '0010_draft_declarations',
        '0011_application_submit',
        '0012_application_fee_payment',
      ],
    });
    await world.stateC();
    await createDriveDatabase({ code: 'drive_a' }, { url: world.migratorUrl, migrationsDir: dir });
    const { pending, complete, paid, draft } = await withLogin(world, APP, DRIVE, (client) =>
      withTestActor(client, async () => ({
        pending: await insertApplication(client, 'pending'),
        complete: await insertApplication(client, 'not_required'),
        paid: await insertApplication(client, 'paid'),
        draft: await insertApplication(client, 'pending', 'draft'),
      })),
    );
    expect(await migrateAllDrives({ url: world.migratorUrl })).toMatchObject({
      status: 'ok',
      drives: [
        {
          code: 'drive_a',
          applied: [
            '0014_draft_summary_outbox',
            '0015_application_document',
            '0016_application_hold',
            '0018_application_edit',
            '0032_admin_drive_login',
            '0039_summary_edit_count',
            '0043_application_draft_pdf',
            '0045_read_view_answers',
            '0046_read_file_records',
          ],
        },
      ],
    });
    expect(await todoOf([pending, complete, paid, draft])).toEqual([
      { id: pending, kind: 'application_pdf' },
      { id: complete, kind: 'application_pdf' },
      { id: complete, kind: 'confirmation' },
      { id: paid, kind: 'application_pdf' },
      { id: paid, kind: 'confirmation' },
    ]);
  });
});
