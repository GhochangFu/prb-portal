// R1-17 drive migration 0013 (lead decision L5): the tables application_document and
// application_message. prb_app has SELECT and INSERT only. The runner adds the audit triggers.
// @prb/db cannot use @prb/test-world (it depends on @prb/db): the world of this package gives the
// state A of the plan (prb_central and the drive drive_a with all files).
import type pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { withTestActor } from './support/actor.js';
import { driveDb, historyOf, withAdmin, withLogin } from './support/clients.js';
import { sqlState } from './support/errors.js';
import { APP_PASSWORD, MIGRATOR_PASSWORD, startWorld, type World } from './support/world.js';

const APP = { user: 'prb_app', password: APP_PASSWORD };
const MIGRATOR = { user: 'prb_migrator', password: MIGRATOR_PASSWORD };
const DRIVE = driveDb('drive_a');
const TABLES = ['application_document', 'application_message'] as const;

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

describe('R1-17 the drive migration 0013_application_document', () => {
  it('R1-17 L5 the migration 0013 is in the history', async () => {
    await withAdmin(world, DRIVE, async (client) => {
      const names = (await historyOf(client)).map((r) => r.name);
      expect(names).toContain('0013_application_document');
      expect(names.at(-1)).toBe('0013_application_document');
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
      for (const table of TABLES) {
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
