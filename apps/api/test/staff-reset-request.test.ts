// The request of the staff password reset (R1-45): POST /admin/v1/password-reset/otp. The answers
// do not show whether an e-mail has an account that can reset (Review Focus 5): the same status,
// body, header names, Redis work and timing class for each e-mail. Real PostgreSQL and Redis (the
// staff world); the clock of the app is the clock of the world.
import { performance } from 'node:perf_hooks';
import { describe, expect, it } from 'vitest';
import { headerNames, ipn, step1Of } from './login-lock-staff-world.js';
import { staffRedisCommands } from './login-trust-staff-world.js';
import {
  ACC_BODY,
  RESET_OTP,
  RESET_TEMPLATE,
  RQ,
  clearResetKeys,
  codeOf,
  expectAcc,
  resetApp,
  seedReset,
} from './staff-reset-world.js';
import {
  IPA,
  IPB,
  ME,
  Q2,
  UA,
  eventsOf,
  expectError,
  expectNoSecret,
  records,
  setCookiesOf,
  staffRow,
  useStaffWorld,
} from './staff-world.js';

const world = useStaffWorld();

const PA1 = 'pa1@prb.example.test';
const NOBODY = 'nobody@prb.example.test';
const REQUESTED = 'staff.password_reset_requested';
// The keys of each log line of the logger (pino and the base of the group).
const LOGGER_KEYS = ['level', 'time', 'pid', 'hostname', 'group', 'msg'];

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1
    ? (sorted[middle] ?? 0)
    : ((sorted[middle - 1] ?? 0) + (sorted[middle] ?? 0)) / 2;
}

// The body of an answer without its request ID.
function withoutRequestId(body: unknown): Record<string, unknown> {
  const rest = { ...(body as Record<string, unknown>) };
  delete rest.requestId;
  return rest;
}

describe('POST /admin/v1/password-reset/otp', () => {
  it('TC-R1-45-10 a request of PA1 gives ACC, 1 job with a code and 1 audit row', async () => {
    const w = world();
    const pa1 = await w.seed('PA1');
    const { m, jobs } = await resetApp(w);
    const session = await w.sessionFor(m, pa1);
    const hashBefore = (await staffRow(w, pa1.account.id))?.password_hash;
    const before = await w.auditCounts();

    const res = await RQ(m, PA1);
    expectAcc(res);
    expect(jobs.list).toHaveLength(1);
    expect(jobs.list[0]).toMatchObject({
      templateCode: RESET_TEMPLATE,
      channel: 'email',
      recipient: PA1,
    });
    expect(Object.keys(jobs.list[0]?.variables ?? {})).toEqual(['code']);
    const code = codeOf(jobs, PA1);
    expect(code).toMatch(/^[0-9]{6}$/);
    expectNoSecret(res.text, [code, PA1, 'pa1']);

    expect(await w.auditCounts()).toEqual({ event: before.event + 1, change: before.change });
    const rows = await w.auditEvents(REQUESTED);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      actor_role: 'anonymous',
      actor_id: null,
      object_type: 'staff_account',
      object_id: pa1.account.id,
      ip: IPA,
      device: UA,
      new_value: { result: 'sent' },
      request_id: res.headers['x-request-id'],
    });
    expect((await staffRow(w, pa1.account.id))?.password_hash).toBe(hashBefore);
    expect((await m.send('get', ME, { cookie: session })).status).toBe(200);
  });

  it('TC-R1-45-11 a known, an unknown, a disabled, a vle_operator and a no-2FA e-mail give the same answer and the same Redis work', async () => {
    const w = world();
    await w.seed('PA1');
    await w.seed('VO1');
    await w.seed('PU3');
    await seedReset(w, 'PD1');
    const { m, jobs } = await resetApp(w);
    // A first request loads the scripts of Redis, so that each recorded request runs the same
    // commands (no NOSCRIPT retry in the first one).
    expectAcc(await RQ(m, 'warm-up@prb.example.test', { ip: ipn(9) }));
    const warmRows = (await w.auditEvents(REQUESTED)).length;
    const commands = staffRedisCommands(m);
    const emails = [
      PA1,
      NOBODY,
      'pd1@prb.example.test',
      'vo1@prb.example.test',
      'pu3@prb.example.test',
    ];
    const answers = [];
    const lists = [];
    for (const [index, email] of emails.entries()) {
      commands.clear();
      const res = await RQ(m, email, { ip: ipn(index + 1) });
      lists.push(commands.list.map((entry) => ({ ...entry })));
      answers.push(res);
    }
    commands.restore();
    for (const res of answers) {
      expectAcc(res);
      expect(res.text).toBe(answers[0]?.text);
      expect(headerNames(res)).toEqual(headerNames(answers[0] ?? res));
    }
    expect(lists[0]?.length).toBeGreaterThan(0);
    for (const list of lists) expect(list).toEqual(lists[0]);
    expect(jobs.list).toHaveLength(1);
    expect(jobs.list[0]?.recipient).toBe(PA1);

    const rows = (await w.auditEvents(REQUESTED)).slice(warmRows);
    const ids = await w.central(
      async (c) =>
        (await c.query<{ email: string; id: string }>('select email, id from public.staff_account'))
          .rows,
    );
    const idOf = (email: string): string | undefined => ids.find((row) => row.email === email)?.id;
    expect(rows.map((row) => [row.object_id, row.new_value])).toEqual([
      [idOf(PA1), { result: 'sent' }],
      [null, { result: 'no_account' }],
      [idOf('pd1@prb.example.test'), { result: 'not_allowed' }],
      [idOf('vo1@prb.example.test'), { result: 'not_allowed' }],
      [idOf('pu3@prb.example.test'), { result: 'not_allowed' }],
    ]);
  });

  it('TC-R1-45-12 (timing) the 4 paths have the same timing class', async ({ annotate }) => {
    const w = world();
    await w.seed('PA1');
    await w.seed('VO1');
    await seedReset(w, 'PD1');
    const { m } = await resetApp(w);
    const before = await w.auditCounts();
    const paths = [PA1, NOBODY, 'pd1@prb.example.test', 'vo1@prb.example.test'];
    const timed = async (email: string): Promise<number> => {
      const start = performance.now();
      const res = await RQ(m, email);
      const ms = performance.now() - start;
      expect(res.status).toBe(202);
      await clearResetKeys(w);
      return ms;
    };
    let requests = 0;
    for (let round = 0; round < 5; round += 1) {
      for (const email of paths) {
        await timed(email);
        requests += 1;
      }
    }
    const times = new Map<string, number[]>(paths.map((email) => [email, []]));
    for (let round = 0; round < 30; round += 1) {
      for (const email of paths) {
        times.get(email)?.push(await timed(email));
        requests += 1;
      }
    }
    const medians = Object.fromEntries(
      paths.map((email): [string, number] => [
        email.split('@')[0] ?? email,
        Math.round(median(times.get(email) ?? []) * 10) / 10,
      ]),
    );
    await annotate(`medians in ms: ${JSON.stringify(medians)}`);
    process.stdout.write(`TC-R1-45-12 medians in ms ${JSON.stringify(medians)}\n`);
    const base = median(times.get(PA1) ?? []);
    for (const email of paths) {
      expect(Math.abs(median(times.get(email) ?? []) - base), email).toBeLessThan(50);
    }
    // Each request writes exactly 1 audit_event row.
    expect(await w.auditCounts()).toEqual({
      event: before.event + requests,
      change: before.change,
    });
  });

  it('TC-R1-45-13 (a) the job of a spelling goes to the stored address', async () => {
    const w = world();
    await w.seed('PA1');
    const { m, jobs } = await resetApp(w);
    expectAcc(await RQ(m, ' PA1@PRB.Example.Test '));
    expect(jobs.resets().map((job) => job.recipient)).toEqual([PA1]);
  });

  it('TC-R1-45-13 (b) 2 spellings of 1 e-mail are 1 subject of the limit', async () => {
    const w = world();
    await w.seed('PA1');
    const { m } = await resetApp(w);
    for (const [second, email] of [
      [0, PA1],
      [1, PA1],
      [2, PA1],
      [3, 'PA1@prb.example.test'],
      [4, 'PA1@prb.example.test'],
    ] as const) {
      w.at(second);
      expectAcc(await RQ(m, email));
    }
    w.at(5);
    const res = await RQ(m, PA1);
    expectError(res, 429, 'too_many_requests');
    expect(res.headers['retry-after']).toBe('59');
  });

  it('TC-R1-45-14 the bad requests give 400, 415 or 403 and do no work', async () => {
    const w = world();
    const pa1 = await w.seed('PA1');
    const sa1 = await w.seed('SA1');
    const { m, jobs } = await resetApp(w);
    const session = await w.sessionFor(m, pa1);
    const before = await w.auditCounts();
    const dump = await w.dump();
    const long = `${'a'.repeat(64)}@${'b'.repeat(63)}.${'c'.repeat(63)}.${'d'.repeat(62)}`;
    expect(long).toHaveLength(255);

    const bad: [string, () => ReturnType<typeof m.send>, number, string][] = [
      ['a', () => m.send('post', RESET_OTP), 400, 'bad_request'],
      ['b', () => m.send('post', RESET_OTP, { body: {} }), 400, 'bad_request'],
      ['c', () => RQ(m, ''), 400, 'bad_request'],
      ['d', () => RQ(m, 42), 400, 'bad_request'],
      ['f', () => RQ(m, long), 400, 'bad_request'],
      [
        'g',
        () => m.send('post', RESET_OTP, { body: { email: PA1, id: sa1.account.id } }),
        400,
        'bad_request',
      ],
      [
        'h',
        () =>
          m.send('post', RESET_OTP, {
            body: JSON.stringify({ email: PA1 }),
            headers: { 'Content-Type': 'text/plain' },
          }),
        415,
        'unsupported_media_type',
      ],
      ['i', () => RQ(m, PA1, { origin: 'https://evil.example' }), 403, 'forbidden'],
      ['j', () => RQ(m, PA1, { origin: null, cookie: session }), 403, 'forbidden'],
    ];
    for (const [name, call, status, error] of bad) {
      const res = await call();
      expect(res.status, name).toBe(status);
      expectError(res, status, error);
    }
    expect(jobs.list).toEqual([]);
    expect(await w.auditCounts()).toEqual(before);
    expect(await w.dump()).toBe(dump);

    // (e) 254 characters, local part 64, labels 63, 63 and 61: an e-mail with no account.
    const e = `${'a'.repeat(64)}@${'b'.repeat(63)}.${'c'.repeat(63)}.${'d'.repeat(61)}`;
    expect(e).toHaveLength(254);
    expectAcc(await RQ(m, e));
    expect(jobs.list).toEqual([]);
    expect((await w.auditEvents(REQUESTED)).map((row) => row.new_value)).toEqual([
      { result: 'no_account' },
    ]);
  });

  it('TC-R1-45-15 the code and the e-mail are in no answer, log line, Redis key or value, or audit row', async () => {
    const w = world();
    const pa1 = await w.seed('PA1');
    const { m, jobs } = await resetApp(w);
    const res = await RQ(m, PA1);
    expectAcc(res);
    const code = codeOf(jobs, PA1);
    const answer = JSON.stringify({ headers: res.headers, body: res.text });
    const logs = m.logs.lines.join('\n');
    const dump = await w.dump();
    // The rows of the request (the seed rows of the test have the e-mail of the account).
    const requestId = res.headers['x-request-id'];
    const audit = JSON.stringify([
      (await w.auditEvents()).filter((row) => row.action !== 'test.seed'),
      (await w.auditChanges()).filter((row) => row.request_id === requestId),
    ]);
    expect(audit).toContain(REQUESTED);
    // Redis has the OTP state (a keyed hash of the code); the queue has the job encrypted.
    expect(dump).toContain('otp:state:staff_password_reset:');
    for (const text of [answer, logs, dump, audit]) expectNoSecret(text, [code, PA1]);

    const lines = eventsOf(m, 'staff_password_reset_requested');
    expect(lines).toHaveLength(1);
    const line = lines[0] ?? {};
    expect(line).toMatchObject({
      result: 'sent',
      accountId: pa1.account.id,
      requestId: res.headers['x-request-id'],
    });
    const own = Object.keys(line).filter((key) => !LOGGER_KEYS.includes(key));
    expect(own.sort()).toEqual(['accountId', 'event', 'requestId', 'result']);
    expect(records(m).length).toBeGreaterThan(0);
  });

  it('TC-R1-45-16 the delay of an e-mail and an IP address grows, the same for an unknown e-mail', async () => {
    const w = world();
    await w.seed('PA1');
    const { m, jobs } = await resetApp(w);
    const refusals: Record<string, Awaited<ReturnType<typeof RQ>>[]> = { [PA1]: [], [NOBODY]: [] };
    // The steps of nobody@… start at T0+1000: the clock does not go back.
    for (const [base, email] of [
      [0, PA1],
      [1000, NOBODY],
    ] as const) {
      const at = (second: number): void => {
        w.at(base + second);
      };
      for (const second of [0, 1, 2, 3, 4]) {
        at(second);
        expectAcc(await RQ(m, email));
      }
      const rows = (await w.auditCounts()).event;
      const states = (await w.keys('otp:state:*')).length;
      at(5);
      const first = await RQ(m, email);
      expectError(first, 429, 'too_many_requests');
      expect(first.headers['retry-after']).toBe('59');
      expect(setCookiesOf(first)).toEqual([]);
      at(64);
      expectAcc(await RQ(m, email));
      const rowsAt64 = (await w.auditCounts()).event;
      expect(rowsAt64).toBe(rows + 1);
      at(65);
      const second = await RQ(m, email);
      expectError(second, 429, 'too_many_requests');
      expect(second.headers['retry-after']).toBe('119');
      // A 429 writes no audit row and makes no OTP state.
      expect((await w.auditCounts()).event).toBe(rowsAt64);
      expect((await w.keys('otp:state:*')).length).toBe(states);
      refusals[email]?.push(first, second);
    }
    const [a, b] = [refusals[PA1] ?? [], refusals[NOBODY] ?? []];
    for (const index of [0, 1]) {
      const x = a[index];
      const y = b[index];
      if (x === undefined || y === undefined) throw new Error('no answer');
      expect(withoutRequestId(x.body)).toEqual(withoutRequestId(y.body));
      expect(headerNames(x)).toEqual(headerNames(y));
      expect(x.headers['retry-after']).toBe(y.headers['retry-after']);
    }
    // The jobs of PA1: only the requests that the OTP cooldown allows (T0 and T0+64).
    expect(jobs.resets().filter((job) => job.recipient === PA1).length).toBe(2);
  });

  it('TC-R1-45-16 (IPB) another IP address is not refused by the delay of IPA', async () => {
    const w = world();
    await w.seed('PA1');
    const { m, jobs } = await resetApp(w);
    for (const second of [0, 1, 2, 3, 4]) {
      w.at(second);
      expectAcc(await RQ(m, PA1));
    }
    w.at(5);
    expectError(await RQ(m, PA1), 429, 'too_many_requests');
    w.at(6);
    expectAcc(await RQ(m, PA1, { ip: IPB }));
    w.at(64);
    expectAcc(await RQ(m, PA1));
    expect(jobs.resets()).toHaveLength(2);
  });

  it('TC-R1-45-17 20 requests from 20 IP addresses lock the e-mail for 60 s, the same for an unknown e-mail', async () => {
    const w = world();
    await w.seed('PA1');
    const { m } = await resetApp(w);
    const answers: Record<string, unknown[]> = {};
    // The steps of nobody@… start at T0+1000: the clock does not go back.
    for (const [base, email] of [
      [0, PA1],
      [1000, NOBODY],
    ] as const) {
      w.at(base);
      for (let n = 1; n <= 20; n += 1) expectAcc(await RQ(m, email, { ip: ipn(n) }));
      w.at(base + 1);
      const refused = await RQ(m, email);
      expectError(refused, 429, 'too_many_requests');
      expect(refused.headers['retry-after']).toBe('59');
      w.at(base + 60);
      expectAcc(await RQ(m, email));
      answers[email] = [withoutRequestId(refused.body), headerNames(refused)];
    }
    expect(answers[PA1]).toEqual(answers[NOBODY]);
  });

  it('TC-R1-45-18 (a) the OTP cooldown gives ACC and no job, the row has limited', async () => {
    const w = world();
    w.configure({ OTP_IP_LIMIT: '5' });
    await w.seed('PA1');
    const { m, jobs } = await resetApp(w);
    const first = await RQ(m, PA1);
    w.at(30);
    const second = await RQ(m, PA1);
    for (const res of [first, second]) {
      expectAcc(res);
      expect(res.headers['retry-after']).toBeUndefined();
    }
    expect(jobs.resets()).toHaveLength(1);
    expect((await w.auditEvents(REQUESTED)).map((row) => row.new_value)).toEqual([
      { result: 'sent' },
      { result: 'limited' },
    ]);
  });

  it('TC-R1-45-18 (b) the recipient limit gives ACC and no job after 5 jobs', async () => {
    const w = world();
    w.configure({ OTP_IP_LIMIT: '5' });
    await w.seed('PA1');
    const { m, jobs } = await resetApp(w);
    for (let n = 0; n < 6; n += 1) {
      w.at(n * 60);
      const res = await RQ(m, PA1, { ip: ipn(n + 1) });
      expectAcc(res);
      expect(res.headers['retry-after']).toBeUndefined();
    }
    expect(jobs.resets()).toHaveLength(5);
  });

  it('TC-R1-45-18 (c) the IP limit gives ACC and no job', async () => {
    const w = world();
    w.configure({ OTP_IP_LIMIT: '5' });
    await w.seed('PA1');
    const { m, jobs } = await resetApp(w);
    const answers = [];
    for (let n = 1; n <= 5; n += 1)
      answers.push(await RQ(m, `unknown${String(n)}@prb.example.test`));
    answers.push(await RQ(m, PA1, { ip: IPB }));
    expect(jobs.resets()).toHaveLength(1);
    answers.push(await RQ(m, PA1));
    expect(jobs.resets()).toHaveLength(1);
    for (const res of answers) {
      expectAcc(res);
      expect(res.headers['retry-after']).toBeUndefined();
    }
  });

  it('TC-R1-45-19 (a) a login lock and a login delay of PA1 do not stop the reset request', async () => {
    const w = world();
    const pa1 = await w.seed('PA1');
    const { m, jobs } = await resetApp(w);
    // 5 wrong step 1 from IPA (the pair delay), then 15 from 15 other addresses (the account lock).
    for (let i = 0; i < 5; i += 1) expect((await step1Of(m, PA1, Q2)).status).toBe(401);
    for (let n = 1; n <= 15; n += 1) expect((await step1Of(m, PA1, Q2, ipn(n))).status).toBe(401);
    w.at(1);
    expectError(await step1Of(m, PA1, pa1.password), 429, 'too_many_requests');
    expectAcc(await RQ(m, PA1));
    expect(jobs.resets()).toHaveLength(1);
  });

  it('TC-R1-45-19 (b) 20 reset requests do not lock the login', async () => {
    const w = world();
    const pa1 = await w.seed('PA1');
    const { m } = await resetApp(w);
    for (let n = 1; n <= 20; n += 1) expectAcc(await RQ(m, PA1, { ip: ipn(n) }));
    w.at(1);
    const res = await step1Of(m, PA1, pa1.password);
    expect(res.status).toBe(200);
    expect(res.body).toStrictEqual({ next: 'totp' });
  });

  it('TC-R1-45-20 SQL text in X-Forwarded-For or in the e-mail gives 400 and does no work', async () => {
    const w = world();
    await w.seed('PA1');
    const { m, jobs } = await resetApp(w);
    const dump = await w.dump();
    const before = await w.auditCounts();
    const count = (): Promise<number> =>
      w.central(
        async (c) =>
          (await c.query<{ n: number }>('select count(*)::int as n from public.staff_account'))
            .rows[0]?.n ?? -1,
      );
    const accounts = await count();
    const answers = [
      await RQ(m, PA1, { ip: "1.2.3.4'; drop table staff_account;--" }),
      await RQ(m, "pa1@prb.example.test'; drop table staff_account;--"),
    ];
    for (const res of answers) {
      expectError(res, 400, 'bad_request');
      expect(res.text.toLowerCase()).not.toContain('drop table');
    }
    expect(jobs.list).toEqual([]);
    expect(await w.auditCounts()).toEqual(before);
    expect(await w.dump()).toBe(dump);
    expect(await count()).toBe(accounts);
  });

  it('TC-R1-45-42 2 requests at the same time give 1 job and 2 rows', async () => {
    const w = world();
    await w.seed('PA1');
    const { m, jobs } = await resetApp(w);
    const answers = await Promise.all([RQ(m, PA1), RQ(m, PA1)]);
    for (const res of answers) expectAcc(res);
    expect(jobs.resets()).toHaveLength(1);
    const results = (await w.auditEvents(REQUESTED)).map(
      (row) => (row.new_value as { result: string }).result,
    );
    expect(results.sort()).toEqual(['limited', 'sent']);
  });

  it('TC-R1-45-10 (body) the body ACC has exactly 3 keys', () => {
    expect(Object.keys(ACC_BODY)).toEqual(['status', 'expiresInSeconds', 'resendAfterSeconds']);
  });
});
