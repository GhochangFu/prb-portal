// The command send-test-email (R1-110) on a real database as prb_app, with the ZeptoMail adapter
// against a stub server on 127.0.0.1. No test calls the real provider. The audit row comes before
// the message: without the row, nothing is sent.
import { APP_PASSWORD, SQL_USER_1, startAuditWorld, withAdmin } from '@prb/test-world';
import type { AuditWorld } from '@prb/test-world';
import { freePort, notifyTestEnv, startMailpit, testPassword } from '@prb/testing';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createZeptomailEmailAdapter } from '../src/index.js';
import { runNotifyCli } from '../src/run-cli.js';
import { mailpitMessages } from './support/mailpit-api.js';
import {
  answerWith,
  apiError,
  bodyOf,
  good,
  startZeptomailStub,
} from './support/zeptomail-stub.js';
import type { StubAnswer, StubRequest, ZeptomailStub } from './support/zeptomail-stub.js';

const CENTRAL = 'prb_central';
const KEY = testPassword('zeptomail');
const TO = 'known@example.test';
const REASON = 'R1-110 staging check';
const TEST_SUBJECT = 'WBPRB portal: test message';
const TEST_TEXT =
  'This is a test message from the WBPRB recruitment portal. It shows that the e-mail sender works. No action is necessary.';

let audit: AuditWorld;
let stub: ZeptomailStub;

beforeAll(async () => {
  audit = await startAuditWorld();
  await audit.stateA();
});

afterAll(async () => {
  await audit.stop();
});

beforeEach(async () => {
  stub = await startZeptomailStub();
});

afterEach(async () => {
  await stub.close();
});

interface Run {
  code: number;
  out: string[];
  err: string[];
}

interface RunOptions {
  to?: string;
  databaseUrl?: string;
  timeoutMs?: number; // the time limit of the adapter, default 2000
}

async function run(options: RunOptions = {}): Promise<Run> {
  const out: string[] = [];
  const err: string[] = [];
  const code = await runNotifyCli(
    ['send-test-email', '--to', options.to ?? TO, '--reason', REASON],
    {
      NODE_ENV: 'test',
      ...notifyTestEnv(),
      EMAIL_ADAPTER: 'zeptomail',
      ZEPTOMAIL_API_KEY: KEY,
      ZEPTOMAIL_API_URL: 'https://zeptomail.example.test',
      CENTRAL_DATABASE_URL: options.databaseUrl ?? audit.appUrl,
    },
    { out: (line) => out.push(line), err: (line) => err.push(line) },
    {
      emailAdapter: createZeptomailEmailAdapter({
        baseUrl: stub.url,
        apiKey: KEY,
        timeoutMs: options.timeoutMs ?? 2000,
      }),
    },
  );
  return { code, out, err };
}

type EventRow = Record<string, unknown>;

async function events(): Promise<EventRow[]> {
  return withAdmin(audit, CENTRAL, async (c) => {
    const result = await c.query<EventRow>(
      "select * from audit_event where action = 'notification.test_email' order by id",
    );
    return result.rows;
  });
}

async function logCount(): Promise<number> {
  return withAdmin(audit, CENTRAL, async (c) => {
    const result = await c.query<{ n: number }>('select count(*)::int as n from notification_log');
    return result.rows[0]?.n ?? -1;
  });
}

function referenceOf(request: StubRequest | undefined): unknown {
  if (request === undefined) throw new Error('no request');
  return bodyOf(request).client_reference;
}

function expectNoLeakText(text: string): void {
  for (const secret of [KEY, TO, TEST_TEXT, APP_PASSWORD, audit.appUrl, 'TM_3004']) {
    expect(text).not.toContain(secret);
  }
}

// An API error whose body repeats the key, the address and the text.
function errorAnswer(status: number): StubAnswer {
  return (request, response, index) =>
    answerWith(status, apiError(request))(request, response, index);
}

describe('send-test-email', () => {
  it('TC-R1-110-32 writes the audit row, then sends 1 message', async () => {
    const before = await events();
    const logBefore = await logCount();
    let rowsAtRequest = -1;
    stub.answer(async (request, response, index) => {
      rowsAtRequest = await withAdmin(audit, CENTRAL, async (c) => {
        const result = await c.query<{ n: number }>(
          'select count(*)::int as n from audit_event where request_id::text = $1',
          [referenceOf(request)],
        );
        return result.rows[0]?.n ?? -1;
      });
      await good()(request, response, index);
    });
    // The stub makes a query before it answers: a longer time limit.
    const result = await run({ to: ' Known@Example.Test ', timeoutMs: 5000 });

    expect(result.err).toEqual([]);
    expect(result.code).toBe(0);
    expect(rowsAtRequest).toBe(1);
    expect(stub.requests).toHaveLength(1);
    const [request] = stub.requests;
    if (request === undefined) throw new Error('no request');
    const reference = referenceOf(request);
    expect(bodyOf(request)).toMatchObject({
      to: [{ email_address: { address: TO } }],
      subject: TEST_SUBJECT,
      textbody: TEST_TEXT,
    });

    const rows = (await events()).slice(before.length);
    expect(rows).toHaveLength(1);
    const [row] = rows;
    expect(row).toMatchObject({
      action: 'notification.test_email',
      actor_role: 'system',
      actor_id: null,
      ip: null,
      reason: REASON,
      request_id: reference,
    });
    expect(row?.new_value).toStrictEqual({
      provider: 'zeptomail',
      recipientMasked: 'kn***@example.test',
    });
    expect(await logCount()).toBe(logBefore);

    expect(result.out).toHaveLength(1);
    expect(JSON.parse(result.out[0] ?? '')).toStrictEqual({
      event: 'test_email_accepted',
      provider: 'zeptomail',
      recipient: 'kn***@example.test',
      providerMessageId: 'req-1.A_b',
      reference,
    });
    expectNoLeakText(result.out.join('\n'));
    expectNoLeakText(JSON.stringify(row));
  });

  it.each<[string, StubAnswer, string]>([
    ['(a) 401', errorAnswer(401), 'zeptomail_key_refused'],
    ['(b) 400', errorAnswer(400), 'permanent_send_error'],
    ['(c) 503', errorAnswer(503), 'transient_send_error'],
    ['(d) no answer', () => undefined, 'transient_send_error'],
    ['(e) 201 with {}', answerWith(201, '{}'), 'zeptomail_unexpected_answer'],
  ])('TC-R1-110-33 %s gives the error code after 1 try', async (_name, answer, error) => {
    const before = await events();
    stub.answer(answer);
    const result = await run();

    expect(result.code).toBe(1);
    expect(stub.requests).toHaveLength(1);
    expect(result.out).toEqual([]);
    expect(result.err).toHaveLength(1);
    expect(JSON.parse(result.err[0] ?? '')).toStrictEqual({
      event: 'test_email_failed',
      error,
      reference: referenceOf(stub.requests[0]),
    });
    expect(result.err[0]).not.toContain('accepted');
    expect(await events()).toHaveLength(before.length + 1);
    expectNoLeakText(result.err.join('\n'));
  });

  // The name, the database URL and the cause of the line.
  it.each<[string, () => Promise<string>, string]>([
    [
      '(a) a port with no server',
      async () => {
        const url = new URL(audit.urlFor('prb_app', APP_PASSWORD, CENTRAL));
        url.port = String(await freePort());
        return url.href;
      },
      'ECONNREFUSED',
    ],
    [
      '(b) a wrong password',
      () => Promise.resolve(audit.urlFor('prb_app', testPassword('wrong'), CENTRAL)),
      '28P01',
    ],
    [
      '(c) a login that cannot insert an audit row',
      async () => {
        await audit.sqlUser1();
        return audit.urlFor(SQL_USER_1.user, SQL_USER_1.password, CENTRAL);
      },
      '42501',
    ],
  ])('TC-R1-110-34 %s: no audit row, and nothing is sent', async (_name, urlOf, cause) => {
    const databaseUrl = await urlOf();
    const before = await events();
    const result = await run({ databaseUrl });

    expect(result.code).toBe(1);
    expect(stub.requests).toHaveLength(0);
    expect(await events()).toHaveLength(before.length);
    expect(result.out).toEqual([]);
    expect(result.err).toHaveLength(1);
    expect(JSON.parse(result.err[0] ?? '')).toStrictEqual({
      event: 'test_email_failed',
      error: 'audit_log_error',
      cause,
    });
    const { password } = new URL(databaseUrl);
    expect(password).not.toBe('');
    for (const secret of [databaseUrl, password, decodeURIComponent(password), KEY, TO]) {
      expect(result.err[0]).not.toContain(secret);
    }
  });

  it('TC-R1-110-37 2 runs at the same time give 2 messages with 2 references', async () => {
    const before = await events();
    const results = await Promise.all([run(), run()]);

    expect(results.map((result) => result.code)).toEqual([0, 0]);
    expect(stub.requests).toHaveLength(2);
    const references = new Set(stub.requests.map(referenceOf));
    expect(references.size).toBe(2);
    const rows = (await events()).slice(before.length);
    expect(rows).toHaveLength(2);
    expect(new Set(rows.map((row) => row.request_id))).toEqual(references);
  });

  it('TC-R1-110-41 sends through the adapter that it makes from the settings', async () => {
    const mailpit = await startMailpit();
    try {
      const before = await events();
      const out: string[] = [];
      const err: string[] = [];
      const code = await runNotifyCli(
        ['send-test-email', '--to', TO, '--reason', REASON],
        {
          NODE_ENV: 'test',
          ...notifyTestEnv(),
          EMAIL_ADAPTER: 'smtp',
          SMTP_URL: mailpit.smtpUrl,
          CENTRAL_DATABASE_URL: audit.appUrl,
        },
        { out: (line) => out.push(line), err: (line) => err.push(line) },
      );
      expect(err).toEqual([]);
      expect(code).toBe(0);
      expect(JSON.parse(out[0] ?? '')).toMatchObject({
        event: 'test_email_accepted',
        provider: 'smtp',
      });
      const messages = await mailpitMessages(mailpit.apiUrl);
      expect(messages).toHaveLength(1);
      expect(messages[0]?.To.map((to) => to.Address)).toEqual([TO]);
      expect(messages[0]?.Subject).toBe(TEST_SUBJECT);
      expect(messages[0]?.Text.trim()).toBe(TEST_TEXT);
      const rows = (await events()).slice(before.length);
      expect(rows).toHaveLength(1);
      expect(rows[0]).toMatchObject({
        new_value: { provider: 'smtp', recipientMasked: 'kn***@example.test' },
      });
    } finally {
      await mailpit.stop();
    }
  });
});
