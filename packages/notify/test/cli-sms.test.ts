// The command send-test-sms (R1-110) on a real database as prb_app, with the relay adapter against
// a stub server on 127.0.0.1. No test calls the real relay. The audit row comes before the message:
// without the row, nothing is sent.
import { APP_PASSWORD, SQL_USER_1, startAuditWorld, withAdmin } from '@prb/test-world';
import type { AuditWorld } from '@prb/test-world';
import { freePort, notifyTestEnv } from '@prb/testing';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createSmsRelayAdapter } from '../src/index.js';
import { runNotifyCli } from '../src/run-cli.js';
import { answerWith, bodyOf, relayEcho, relayGood, startStub } from './support/sms-relay-stub.js';
import type { Stub, StubAnswer } from './support/sms-relay-stub.js';

const CENTRAL = 'prb_central';
const NUMBER = '9876500001';
const REASON = 'R1-110 staging check';
const TEST_TEXT =
  'Dear User, Your OTP for mobile verification in West Bengal Police Recruitment Board is TEST valid upto TEST. Please do not share it with anyone. WBPRBR';

let audit: AuditWorld;
let stub: Stub;

beforeAll(async () => {
  audit = await startAuditWorld();
  await audit.stateA();
});

afterAll(async () => {
  await audit.stop();
});

beforeEach(async () => {
  stub = await startStub(relayGood());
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
    ['send-test-sms', '--to', options.to ?? NUMBER, '--reason', REASON],
    {
      NODE_ENV: 'test',
      ...notifyTestEnv(),
      SMS_ADAPTER: 'relay',
      SMS_RELAY_URL: 'https://sms-relay.example.test',
      CENTRAL_DATABASE_URL: options.databaseUrl ?? audit.appUrl,
    },
    { out: (line) => out.push(line), err: (line) => err.push(line) },
    {
      smsAdapter: createSmsRelayAdapter({
        baseUrl: stub.url,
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
      "select * from audit_event where action = 'notification.test_sms' order by id",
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

function expectNoLeakText(text: string): void {
  const host = stub.url.slice('http://'.length);
  for (const secret of [NUMBER, TEST_TEXT, APP_PASSWORD, audit.appUrl, 'relay-echo', host]) {
    expect(text).not.toContain(secret);
  }
}

// An error whose body repeats the number and the text.
function errorAnswer(status: number): StubAnswer {
  return (request, response, index) =>
    answerWith(status, relayEcho(request))(request, response, index);
}

describe('send-test-sms', () => {
  it.each([
    ['(a)', '9876500001'],
    ['(b)', '+91 98765-00001'],
  ])('TC-R1-110-66 %s writes the audit row, then sends 1 message', async (_name, to) => {
    const before = await events();
    const logBefore = await logCount();
    let rowsAtRequest = -1;
    stub.answer(async (request, response, index) => {
      rowsAtRequest = (await events()).length;
      await relayGood()(request, response, index);
    });
    // The stub makes a query before it answers: a longer time limit.
    const result = await run({ to, timeoutMs: 5000 });

    expect(result.err).toEqual([]);
    expect(result.code).toBe(0);
    expect(rowsAtRequest).toBe(before.length + 1);
    expect(stub.requests).toHaveLength(1);
    const [request] = stub.requests;
    if (request === undefined) throw new Error('no request');
    expect(bodyOf(request)).toStrictEqual({
      Data: {
        senderId: 'WBPRBR#1207166005457296983#implicit',
        template_id: null,
        message: TEST_TEXT,
        mobileNumbers: NUMBER,
      },
    });

    const rows = (await events()).slice(before.length);
    expect(rows).toHaveLength(1);
    const [row] = rows;
    expect(row).toMatchObject({
      action: 'notification.test_sms',
      actor_role: 'system',
      actor_id: null,
      ip: null,
      reason: REASON,
      request_id: expect.any(String) as string,
    });
    expect(row?.new_value).toStrictEqual({ provider: 'relay', recipientMasked: '98******01' });
    expect(await logCount()).toBe(logBefore);

    expect(result.out).toHaveLength(1);
    expect(JSON.parse(result.out[0] ?? '')).toStrictEqual({
      event: 'test_sms_accepted',
      provider: 'relay',
      recipient: '98******01',
      providerMessageId: 'msg-1.A_b',
      reference: row?.request_id,
    });
    expectNoLeakText(result.out.join('\n'));
    expectNoLeakText(JSON.stringify(row));
  });

  it.each<[string, StubAnswer, string]>([
    ['(a) 403', errorAnswer(403), 'sms_relay_ip_refused'],
    ['(b) 400', errorAnswer(400), 'permanent_send_error'],
    ['(c) 503', errorAnswer(503), 'transient_send_error'],
    ['(d) no answer', () => undefined, 'transient_send_error'],
    ['(e) 200 with {}', answerWith(200, '{}'), 'sms_relay_not_accepted'],
  ])('TC-R1-110-67 %s gives the error code after 1 try', async (_name, answer, error) => {
    const before = await events();
    stub.answer(answer);
    const result = await run();

    expect(result.code).toBe(1);
    expect(stub.requests).toHaveLength(1);
    expect(result.out).toEqual([]);
    const rows = (await events()).slice(before.length);
    expect(rows).toHaveLength(1);
    expect(result.err).toHaveLength(1);
    expect(rows[0]?.request_id).toEqual(expect.any(String));
    expect(JSON.parse(result.err[0] ?? '')).toStrictEqual({
      event: 'test_sms_failed',
      error,
      reference: rows[0]?.request_id,
    });
    // The code sms_relay_not_accepted has the word, so the check is on the line without the code.
    expect(result.err[0]?.replace(error, '')).not.toContain('accepted');
    expectNoLeakText(result.err.join('\n'));
    expectNoLeakText(JSON.stringify(rows[0]));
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
      '(b) a login that cannot insert an audit row',
      async () => {
        await audit.sqlUser1();
        return audit.urlFor(SQL_USER_1.user, SQL_USER_1.password, CENTRAL);
      },
      '42501',
    ],
  ])('TC-R1-110-68 %s: no audit row, and nothing is sent', async (_name, urlOf, cause) => {
    const databaseUrl = await urlOf();
    const before = await events();
    const result = await run({ databaseUrl });

    expect(result.code).toBe(1);
    expect(stub.requests).toHaveLength(0);
    expect(await events()).toHaveLength(before.length);
    expect(result.out).toEqual([]);
    expect(result.err).toHaveLength(1);
    expect(JSON.parse(result.err[0] ?? '')).toStrictEqual({
      event: 'test_sms_failed',
      error: 'audit_log_error',
      cause,
    });
    const { password } = new URL(databaseUrl);
    expect(password).not.toBe('');
    for (const secret of [databaseUrl, password, decodeURIComponent(password), NUMBER]) {
      expect(result.err[0]).not.toContain(secret);
    }
  });
});
