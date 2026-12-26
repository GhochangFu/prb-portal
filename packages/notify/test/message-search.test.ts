// R1-114 (owner decision D2 of 2026-12-23): the read of the saved messages with a real database, as
// the login prb_admin of the admin group. The database hides the text of a live code.
import { randomUUID } from 'node:crypto';
import { APP, SQL_USER_1, startAuditWorld, withAdmin, withLogin } from '@prb/test-world';
import type { AuditWorld } from '@prb/test-world';
import { notifyTestEnv } from '@prb/testing';
import { Kysely, PostgresDialect } from 'kysely';
import type { CompiledQuery } from 'kysely';
import pg from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  MESSAGE_LIMIT,
  NOTIFICATION_JOB,
  TEMPLATES,
  createFakeSmsAdapter,
  createMemoryEmailAdapter,
  createNotificationLogStore,
  createNotificationProcessor,
  encryptJobPayload,
  loadNotifyConfig,
  searchMessages,
} from '../src/index.js';
import type { SavedMessage } from '../src/index.js';
import { insertRow, savedRow } from './support/saved-messages.js';
import type { SavedRow } from './support/saved-messages.js';

const CENTRAL = 'prb_central';
const T0 = Date.parse('2026-12-28T06:30:00.000Z');
const TEN_YEARS_MS = 3653 * 86_400_000;
const MOBILE = '9876500001';
const EMAIL = 'a1@example.test';
const A1 = [MOBILE, EMAIL];
const CODE = '482915';
const OTP_TEXT = `Dear User, Your OTP for mobile verification is ${CODE}. WBPRBR`;

// T0 + seconds.
const at = (seconds: number): Date => new Date(T0 + seconds * 1000);

let world: AuditWorld;
let pool: pg.Pool;
let db: Kysely<unknown>;
// Each row that the database sent to the process, as text, and each statement.
let wire: string[] = [];
let statements: CompiledQuery[] = [];

function openAs(url: string): { pool: pg.Pool; db: Kysely<unknown> } {
  const opened = new pg.Pool({ connectionString: url, max: 1 });
  return {
    pool: opened,
    db: new Kysely<unknown>({
      dialect: new PostgresDialect({ pool: opened }),
      log: (event) => {
        statements.push(event.query);
      },
    }),
  };
}

beforeAll(async () => {
  world = await startAuditWorld();
  await world.stateA();
  await world.sqlUser1();
  ({ pool, db } = openAs(world.adminGroupUrl));
  pool.on('connect', (client) => {
    // The rows as they come from the network, before the driver reads them.
    const { connection } = client as unknown as { connection: NodeJS.EventEmitter };
    connection.on('dataRow', (message: { fields: unknown[] }) => {
      wire.push(message.fields.map(String).join('|'));
    });
  });
});

afterAll(async () => {
  await db.destroy();
  await world.stop();
});

beforeEach(async () => {
  await world.guardOff(CENTRAL, (c) => c.query('delete from public.notification_log'));
  wire = [];
  statements = [];
});

function insert(...rows: SavedRow[]): Promise<string[]> {
  return withAdmin(world, CENTRAL, async (client) => {
    const ids: string[] = [];
    for (const row of rows) ids.push(await insertRow(client, row));
    return ids;
  });
}

// The state S1 of the test-case file: an OTP with the end time T0 + seconds.
function otp(endsIn: number, change: Partial<SavedRow> = {}): SavedRow {
  return savedRow(MOBILE, at(-300), { messageText: OTP_TEXT, expiresAt: at(endsIn), ...change });
}

async function read(now = at(0), recipients = A1): Promise<SavedMessage[]> {
  return (await searchMessages(db, recipients, now)).items;
}

const states = (items: SavedMessage[]): string[] => items.map((item) => item.textState);

describe('the search of the saved messages', () => {
  it('TC-R1-114-03 gives the messages to the 2 values, newest first, with the saved values', async () => {
    const [n1, failed] = await insert(
      savedRow(EMAIL, at(-60), { messageText: 'Your application is complete.' }),
      savedRow(MOBILE, at(-120), {
        templateCode: 'application_complete_email_en',
        status: 'failed',
        errorCode: 'provider_refused',
        providerMessageId: null,
      }),
      savedRow('9876500002', at(-30)),
    );
    const answer = await searchMessages(db, A1, at(0));
    expect(answer).toStrictEqual({
      more: false,
      items: [
        {
          id: n1,
          queuedAt: at(-60).toISOString(),
          finishedAt: at(-59).toISOString(),
          channel: 'email',
          templateCode: 'application_complete_email_en',
          recipient: 'a1***@example.test',
          status: 'sent',
          provider: 'fake',
          providerMessageId: 'fake-1',
          errorCode: null,
          subject: 'Application complete',
          text: 'Your application is complete.',
          textState: 'shown',
          codeEndsAt: null,
        },
        {
          id: failed,
          queuedAt: at(-120).toISOString(),
          finishedAt: at(-119).toISOString(),
          channel: 'sms',
          templateCode: 'application_complete_email_en',
          recipient: '98******01',
          status: 'failed',
          provider: 'fake',
          providerMessageId: null,
          errorCode: 'provider_refused',
          subject: null,
          text: 'A text with no code.',
          textState: 'shown',
          codeEndsAt: null,
        },
      ],
    });
    expect(JSON.stringify(answer)).not.toContain(MOBILE);
    expect(JSON.stringify(answer)).not.toContain(EMAIL);
  });

  it('TC-R1-114-04 a code shows from 60 seconds after its end time', async () => {
    const ends = [-60.001, -60, -59.999, 0, 300];
    await insert(...ends.map((end, i) => otp(end, { queuedAt: at(-1000 - i) })));
    const items = await read();
    expect(states(items)).toEqual(['shown', 'shown', 'code_live', 'code_live', 'code_live']);
    for (const item of items.slice(0, 2)) {
      expect(item).toMatchObject({ text: OTP_TEXT, codeEndsAt: null });
    }
    for (const [i, item] of items.slice(2).entries()) {
      expect(item).toMatchObject({
        subject: null,
        text: null,
        codeEndsAt: at((ends[i + 2] ?? 0) + 60).toISOString(),
      });
    }
  });

  it('TC-R1-114-05 a code with no end time and an unknown template never show', async () => {
    const codes = [...TEMPLATES.sms, ...TEMPLATES.email].filter((t) =>
      t.variables.includes('code'),
    );
    expect(codes.some((t) => t.channel === 'sms')).toBe(true);
    expect(codes.some((t) => t.channel === 'email')).toBe(true);
    await insert(
      ...codes.map((t) =>
        savedRow(t.channel === 'sms' ? MOBILE : EMAIL, at(-10), {
          templateCode: t.code,
          messageText: OTP_TEXT,
        }),
      ),
      savedRow(MOBILE, at(-20), { templateCode: 'old_code_sms', messageText: OTP_TEXT }),
      savedRow(EMAIL, at(-30)),
    );
    for (const now of [at(0), new Date(T0 + TEN_YEARS_MS)]) {
      const items = await read(now);
      expect(items).toHaveLength(codes.length + 2);
      for (const item of items.slice(0, -1)) {
        expect(item, item.templateCode).toMatchObject({
          subject: null,
          text: null,
          textState: 'code_live',
          codeEndsAt: null,
        });
      }
      expect(items.at(-1)).toMatchObject({ textState: 'shown', text: 'A text with no code.' });
    }
  });

  it('TC-R1-114-06 the process never gets a live code from the database', async () => {
    await insert(
      otp(300),
      savedRow(EMAIL, at(-5), {
        templateCode: 'otp_registration_email',
        subject: '735260 is your code',
        messageText: '735260 is your OTP for WBPRB registration.',
        expiresAt: at(300),
      }),
    );
    expect(states(await read())).toEqual(['code_live', 'code_live']);
    expect(wire).toHaveLength(2);
    const got = wire.join('\n');
    for (const part of [CODE, '735260', 'Dear User', 'is your OTP', 'is your code']) {
      expect(got, part).not.toContain(part);
    }
    // The recorder works: after the end time the text is in the rows.
    await read(at(360));
    expect(wire.join('\n')).toContain(CODE);
  });

  it('TC-R1-114-07 the clock of the caller decides, not the clock of the database', async () => {
    for (const start of ['2020-01-01T00:00:00.000Z', '2040-01-01T00:00:00.000Z']) {
      const recipient = start.startsWith('2020') ? '9876500020' : '9876500040';
      const base = Date.parse(start);
      await insert(
        savedRow(recipient, new Date(base), {
          messageText: OTP_TEXT,
          expiresAt: new Date(base + 300_000),
        }),
      );
      expect(states(await read(new Date(base + 359_999), [recipient])), start).toEqual([
        'code_live',
      ]);
      expect(states(await read(new Date(base + 360_000), [recipient])), start).toEqual(['shown']);
    }
  });

  it('TC-R1-114-08 a row with no text is not_saved, and a row with no recipient is not found', async () => {
    await insert(
      savedRow(EMAIL, at(-1), {
        status: 'failed',
        errorCode: 'template_values',
        subject: null,
        messageText: null,
      }),
      otp(300, { messageText: null, queuedAt: at(-2) }),
      savedRow(MOBILE, at(-3), { recipient: null, messageText: null }),
    );
    expect(await read()).toMatchObject([
      { textState: 'not_saved', subject: null, text: null, errorCode: 'template_values' },
      { textState: 'not_saved', subject: null, text: null, codeEndsAt: null },
    ]);
  });

  it('TC-R1-114-09 the status and the purpose do not change the rule', async () => {
    await insert(
      otp(300, { status: 'failed', queuedAt: at(-1) }),
      otp(300, { status: 'expired', queuedAt: at(-2) }),
      otp(300, { purpose: 'notice', queuedAt: at(-3) }),
      otp(-60, { templateCode: 'old_code_sms', queuedAt: at(-4) }),
    );
    expect(states(await read())).toEqual(['code_live', 'code_live', 'code_live', 'shown']);
  });

  it('TC-R1-114-10 the code of a staff password reset is not in the answer', async () => {
    const config = loadNotifyConfig({ NODE_ENV: 'test', ...notifyTestEnv() });
    const email = createMemoryEmailAdapter();
    const run = createNotificationProcessor({
      store: createNotificationLogStore(world.appDb(CENTRAL, 1)),
      config,
      logger: { info: () => undefined, warn: () => undefined, error: () => undefined },
      sms: createFakeSmsAdapter(),
      email,
      now: () => at(-600),
    });
    const id = randomUUID();
    const data = encryptJobPayload(config.notifyJobKey, id, {
      templateCode: 'otp_staff_password_reset_email',
      channel: 'email',
      recipient: 'pa1@prb.example.test',
      variables: { code: '604118' },
      purpose: 'staff_password_reset',
      expiresAt: at(-60).toISOString(),
      queuedAt: at(-660).toISOString(),
    });
    await run({ id, name: NOTIFICATION_JOB, data, attemptsMade: 0, opts: { attempts: 1 } });
    expect(JSON.stringify(email.sent)).toContain('604118');

    const items = await read(at(0), ['pa1@prb.example.test']);
    expect(states(items)).toEqual(['shown']);
    expect(items[0]?.text).toContain('******');
    expect(JSON.stringify(items)).not.toContain('604118');
  });

  it('TC-R1-114-11 gives at most 100 messages, newest first, then the highest ID', async () => {
    expect(MESSAGE_LIMIT).toBe(100);
    // Oldest first. The rows 50 to 52 have the same time.
    const rows = Array.from({ length: 100 }, (_, i) =>
      savedRow(i % 2 === 0 ? MOBILE : EMAIL, at(i >= 50 && i <= 52 ? 50 : i), {
        templateCode: 'application_complete_email_en',
      }),
    );
    const ids = await insert(...rows);
    const newestFirst = [...ids].reverse();
    const first = await searchMessages(db, A1, at(1000));
    expect(first.more).toBe(false);
    expect(first.items.map((item) => item.id)).toEqual(newestFirst);

    const [last] = await insert(savedRow(EMAIL, at(200)));
    const second = await searchMessages(db, A1, at(1000));
    expect(second.more).toBe(true);
    expect(second.items.map((item) => item.id)).toEqual([last, ...newestFirst.slice(0, 99)]);
  });

  it('TC-R1-114-12 a value is only a parameter: no pattern and no SQL', async () => {
    await insert(savedRow(MOBILE, at(-1)), savedRow(EMAIL, at(-2)));
    const values = ['%', '987650000_', "' or 1=1--", ''];
    for (const value of values) {
      expect(await searchMessages(db, [value], at(0)), value).toEqual({ items: [], more: false });
    }
    expect(await searchMessages(db, [], at(0))).toEqual({ items: [], more: false });
    for (const { sql: text, parameters } of statements) {
      expect(text).not.toContain('or 1=1');
      expect(text).not.toContain('987650000_');
      expect(parameters.length).toBeGreaterThan(0);
    }
    expect(await read()).toHaveLength(2);
  });

  it('TC-R1-114-13 only prb_admin reads the messages, and it cannot change them', async () => {
    await insert(savedRow(MOBILE, at(-1)));
    for (const url of [world.appUrl, world.urlFor(SQL_USER_1.user, SQL_USER_1.password, CENTRAL)]) {
      const other = openAs(url);
      try {
        await expect(searchMessages(other.db, A1, at(0))).rejects.toMatchObject({ code: '42501' });
      } finally {
        await other.db.destroy();
      }
    }
    expect(world.appUrl).toContain(APP.user);
    const admin = new URL(world.adminGroupUrl);
    const login = { user: admin.username, password: decodeURIComponent(admin.password) };
    await withLogin(world, login, CENTRAL, async (client) => {
      await expect(
        client.query("update public.notification_log set message_text = 'x'"),
      ).rejects.toMatchObject({ code: '42501' });
      await expect(client.query('delete from public.notification_log')).rejects.toMatchObject({
        code: '42501',
      });
    });
    expect(await read()).toHaveLength(1);
  });
});
