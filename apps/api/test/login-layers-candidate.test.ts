// The 2 layers of the candidate login limit (R1-72): a 429 or a 401 does not show that the mobile
// number and the registration number are 1 account. A refusal of the hidden layer (the account, or
// a decoy of a text with no account) gives the 401 of a wrong password after 1 verify of the dummy
// hash, and the visible layer of each login text gives the 429 of R1-46.
import type request from 'supertest';
import { describe, expect, it } from 'vitest';
import {
  A1,
  P1,
  P2,
  P3,
  eventsOf,
  expectError,
  sessionTokenOf,
  useAccountWorld,
} from './account-world.js';
import {
  IPA,
  IPB,
  IPC,
  candidateKeys,
  delay,
  dummyOf,
  expectEqualAnswers,
  expectRefused,
  expectWrong401,
  ipn,
  loginFrom,
  noSessionCheck,
  pairCount,
  recordingHasher,
  wrongLogin,
} from './login-lock-world.js';
import { lock, redisCommands, trustOf } from './login-trust-world.js';

const world = useAccountWorld();
const BOT_FREE = { BOT_CHECK_IP_FREE: '1000', BOT_CHECK_DEVICE_FREE: '1000' };
const LOCKED = 'account.login_locked';
const ARGON2_T1 = { memoryKib: 19456, timeCost: 1, parallelism: 1 };
const M1 = '9876500001';
const R1 = 'WBPRB26R0000001';
const M2 = '9876500002';
// P2 is a wrong password of A1 and the right password of A2. P3 is a wrong password of A2.

async function setUp(options: { a1T1?: boolean } = {}) {
  const w = world();
  w.configure(BOT_FREE);
  const a1 =
    options.a1T1 === true ? await w.seedAccount({ ...A1, argon2: ARGON2_T1 }) : await w.seedA1();
  const a2 = await w.seedA2();
  const calls = { hash: 0, verify: [] as string[] };
  const c = await w.c({ hasher: recordingHasher(calls) });
  return { w, a1, a2, c, calls };
}

// The verify calls of 1 request.
async function verifiesOf<T>(
  calls: { verify: string[] },
  send: () => Promise<T>,
): Promise<{ res: T; verify: string[] }> {
  const before = calls.verify.length;
  const res = await send();
  return { res, verify: calls.verify.slice(before) };
}

type Answer = request.Response;
type Command = { name: string; keys: number | null };

// The runs of TC-R1-72-20, -21, -23 and -24: all runs of 1 case are in 1 test, each run in a new
// world (world().reset()), so each test passes alone and in the full file (owner answer Q7 of
// 2026-12-22).
const RUNS_TIMEOUT = 300_000;

// Runs each function in a new world, in order, and gives the results.
async function eachInNewWorld<T>(runs: (() => Promise<T>)[]): Promise<T[]> {
  const results: T[] = [];
  for (const [index, run] of runs.entries()) {
    if (index > 0) await world().reset();
    results.push(await run());
  }
  return results;
}

describe('the 2 layers of the candidate login: no link between the 2 texts', () => {
  async function run20(
    run: string,
    text: string,
    wrong: string,
  ): Promise<{ sixth: Answer; last: Answer; commands: Command[] }> {
    const { w, a2, c, calls } = await setUp();
    await delay(c, w, M1, IPA);
    const cmd = redisCommands(c);
    try {
      w.at(1);
      cmd.clear();
      const { res: sixth, verify } = await verifiesOf(calls, () => loginFrom(c, text, wrong, IPA));
      expectWrong401(sixth);
      expect(verify).toEqual([run === '2' ? a2.passwordHash : dummyOf(c)]);
      const commands = cmd.list.map(({ name, keys }) => ({ name, keys }));
      w.at(2);
      for (let i = 0; i < 4; i += 1) expectWrong401(await loginFrom(c, text, wrong, IPA));
      w.at(3);
      const last = await loginFrom(c, text, wrong, IPA);
      expectRefused(last, 59);
      return { sixth, last, commands };
    } finally {
      cmd.restore();
    }
  }

  it(
    'TC-R1-72-20 the other text of an account gets the answers of a text of another account (runs 1 to 4)',
    async () => {
      const [first, ...others] = await eachInNewWorld([
        () => run20('1', R1, P2),
        () => run20('2', M2, P3),
        () => run20('3', 'WBPRB26R0000009', P2),
        () => run20('4', '9876500003', P2),
      ]);
      if (first === undefined) throw new Error('no run');
      expect(others).toHaveLength(3);
      for (const other of others) {
        expectEqualAnswers(other.sixth, first.sixth);
        expectEqualAnswers(other.last, first.last);
        expect(other.commands).toEqual(first.commands);
      }
    },
    RUNS_TIMEOUT,
  );

  async function run21(run: string): Promise<Answer> {
    const { w, a1, a2, c, calls } = await setUp();
    if (run === '1') await delay(c, w, R1, IPA);
    else await delay(c, w, a2.registrationNo, IPA, P3);
    w.at(1);
    const { res, verify } = await verifiesOf(calls, () => loginFrom(c, M1, P2, IPA));
    expectWrong401(res);
    expect(verify).toEqual([run === '1' ? dummyOf(c) : a1.passwordHash]);
    return res;
  }

  it(
    'TC-R1-72-21 the other order: a delay of the registration number does not show on the mobile number (runs 1 and 2)',
    async () => {
      const [first, second] = await eachInNewWorld([() => run21('1'), () => run21('2')]);
      if (first === undefined || second === undefined) throw new Error('no run');
      expectEqualAnswers(second, first);
    },
    RUNS_TIMEOUT,
  );

  it('TC-R1-72-22 a hidden refusal checks no password and makes no session', async () => {
    const { w, c, calls } = await setUp({ a1T1: true });
    await delay(c, w, M1, IPA);
    const counts = await w.auditCounts();
    const noSession = await noSessionCheck(c, w);
    calls.verify.length = 0;
    // (a)
    w.at(1);
    const answers = [await loginFrom(c, R1, P1, IPA)];
    // (b)
    w.at(2);
    answers.push(...(await Promise.all([loginFrom(c, R1, P1, IPA), loginFrom(c, R1, P1, IPA)])));
    // (c)
    w.at(59.999);
    answers.push(await loginFrom(c, R1, P1, IPA));
    for (const res of answers) {
      expectWrong401(res);
      await noSession(res);
    }
    const dummy = dummyOf(c);
    expect(calls.verify).toEqual([dummy, dummy, dummy, dummy]);
    expect(calls.hash).toBe(0);
    expect(await w.auditEvents('account.password_rehash')).toEqual([]);
    expect(await w.auditCounts()).toEqual(counts);
    // (d)
    w.at(60);
    const res = await loginFrom(c, R1, P1, IPA);
    expect(res.status).toBe(200);
    sessionTokenOf(res);
    expect(trustOf(res)).toBeDefined();
    expect(res.body).toStrictEqual({ registrationNumber: 'WBPRB26R0000001' });
  });

  it('TC-R1-72-22 (e) the hidden delay is for 1 IP address', async () => {
    const { w, c } = await setUp({ a1T1: true });
    await delay(c, w, M1, IPA);
    w.at(1);
    expect((await loginFrom(c, R1, P1, IPB)).status).toBe(200);
  });

  // Run 1: the other text of A1 (the full checks). Gives the answer of its first try.
  async function run23First(): Promise<Answer> {
    const { w, c, calls } = await setUp();
    await lock(c, w, M1);
    w.at(1);
    const first = await loginFrom(c, R1, P2, ipn(21));
    expectWrong401(first);
    const noSession = await noSessionCheck(c, w);
    const { res: right, verify } = await verifiesOf(calls, () => loginFrom(c, R1, P1, ipn(22)));
    expectWrong401(right);
    await noSession(right);
    expect(verify).toEqual([dummyOf(c)]);
    expectRefused(await loginFrom(c, M1, P1, ipn(23)), 59);
    w.at(60);
    expect((await loginFrom(c, R1, P1, ipn(24))).status).toBe(200);
    return first;
  }

  // Run 2: the text of another account (A2) after the lock of M1.
  async function run23Second(): Promise<Answer> {
    const { w, c } = await setUp();
    await lock(c, w, M1);
    w.at(1);
    const res = await loginFrom(c, M2, P3, ipn(21));
    expectWrong401(res);
    return res;
  }

  it(
    'TC-R1-72-23 an account lock does not show on the other text (runs 1 and 2)',
    async () => {
      const [first, second] = await eachInNewWorld([run23First, run23Second]);
      if (first === undefined || second === undefined) throw new Error('no run');
      expectEqualAnswers(second, first);
    },
    RUNS_TIMEOUT,
  );

  async function run24(run: string): Promise<Answer[]> {
    const { w, c } = await setUp();
    await lock(c, w, M1);
    w.at(1);
    const answers: Answer[] = [];
    for (let n = 21; n <= 40; n += 1) {
      answers.push(
        run === '1' ? await wrongLogin(c, R1, ipn(n)) : await loginFrom(c, M2, P3, ipn(n)),
      );
    }
    answers.push(
      run === '1' ? await loginFrom(c, R1, P1, ipn(41)) : await loginFrom(c, M2, P2, ipn(41)),
    );
    for (const res of answers.slice(0, 20)) expectWrong401(res);
    const last = answers[20];
    if (last === undefined) throw new Error('no answer');
    expectRefused(last, 60);
    return answers;
  }

  it(
    'TC-R1-72-24 the visible lock of the other text comes as for another account (runs 1 and 2)',
    async () => {
      const [first, second] = await eachInNewWorld([() => run24('1'), () => run24('2')]);
      if (first === undefined || second === undefined) throw new Error('no run');
      expect(second).toHaveLength(21);
      second.forEach((res, index) => {
        const other = first[index];
        if (other === undefined) throw new Error('no answer');
        expectEqualAnswers(res, other);
      });
    },
    RUNS_TIMEOUT,
  );

  it('TC-R1-72-25 the delay and the lock of a text give 429 on that text, as in R1-46', async () => {
    // (a)
    const { w, c, calls } = await setUp();
    await delay(c, w, R1, IPA);
    w.at(1);
    const noSession = await noSessionCheck(c, w);
    const { res, verify } = await verifiesOf(calls, () => loginFrom(c, R1, P1, IPA));
    expectRefused(res, 59);
    await noSession(res);
    expect(verify).toEqual([dummyOf(c)]);
    expectWrong401(await loginFrom(c, M1, P1, IPA));
  });

  it('TC-R1-72-25 (b) the lock of the registration number gives 429 on it', async () => {
    const { w, c } = await setUp();
    await lock(c, w, R1);
    w.at(1);
    expectRefused(await loginFrom(c, R1, P1, IPA), 59);
  });

  it('TC-R1-72-25 (c1) a pair delay of the registration number does not stop the owner on another IP address', async () => {
    const { w, c } = await setUp();
    for (let i = 0; i < 5; i += 1) {
      expectError(await wrongLogin(c, R1, IPA), 401, 'unauthorized');
    }
    w.at(1);
    expectRefused(await loginFrom(c, R1, P1, IPA), 59);
    const other = await loginFrom(c, R1, P1, IPB);
    expect(other.status).toBe(200);
    sessionTokenOf(other);
    expect(await w.auditEvents(LOCKED)).toHaveLength(1);
  });

  it('TC-R1-72-25 (c2) the delay of the registration number grows 60, 120, 240, 480, 900', async () => {
    const { w, a1, c } = await setUp();
    const counts = await w.auditCounts();
    const wrongAt = async (seconds: number) => {
      w.at(seconds);
      expectError(await wrongLogin(c, R1, IPA), 401, 'unauthorized');
    };
    for (const seconds of [0, 1, 2, 3, 4]) await wrongAt(seconds);
    w.at(63);
    expectRefused(await wrongLogin(c, R1, IPA), 1);
    for (const seconds of [64, 184, 424, 904, 1804]) await wrongAt(seconds);
    w.at(2703);
    expectRefused(await loginFrom(c, R1, P1, IPA), 1);
    w.at(2704);
    expect((await loginFrom(c, R1, P1, IPA)).status).toBe(200);
    await wrongAt(2705);
    const keys = candidateKeys(w, `account:${a1.id}`, IPA);
    expect(await w.redis.hget(keys.pair, 'delayedUntil')).toBeNull();

    const lines = eventsOf(c, 'login_locked');
    expect(lines.map((line) => line.seconds)).toEqual([60, 120, 240, 480, 900, 900]);
    for (const line of lines) expect(line.loginMasked).toBe('WBPRB26*******');
    const rows = await w.auditEvents(LOCKED);
    expect(rows.map((row) => row.new_value)).toEqual(
      [60, 900, 900].map((seconds) => ({ scope: 'account_ip', seconds })),
    );
    expect(await w.auditCounts()).toEqual({ event: counts.event + 3, change: counts.change });
  });

  it('TC-R1-72-25 (c3) the 20th try of the registration number from all IP addresses locks it for 60 s', async () => {
    const { w, c } = await setUp();
    let twentieth = '';
    for (let n = 1; n <= 20; n += 1) {
      const res = await wrongLogin(c, R1, ipn(n));
      expectError(res, 401, 'unauthorized');
      twentieth = String(res.headers['x-request-id']);
    }
    w.at(1);
    expectRefused(await loginFrom(c, R1, P1, ipn(21)), 59);
    expectRefused(await loginFrom(c, R1, P1, IPA), 59);
    w.at(59);
    expectRefused(await loginFrom(c, R1, P1, IPA), 1);
    w.at(60);
    expect((await loginFrom(c, R1, P1, IPA)).status).toBe(200);
    const rows = await w.auditEvents(LOCKED);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      new_value: { scope: 'account', seconds: 60 },
      request_id: twentieth,
    });
    for (const key of await w.keys('login:lim:p:*')) {
      expect(await w.redis.hget(key, 'delayedUntil')).toBeNull();
    }
  });

  it('TC-R1-72-26 mixed texts and IP addresses do not give more password checks', async () => {
    const { w, a1, c, calls } = await setUp();
    for (let k = 1; k <= 30; k += 1) {
      expectWrong401(await wrongLogin(c, k % 2 === 1 ? M1 : R1, ipn(k)));
    }
    const dummy = dummyOf(c);
    expect(calls.verify.slice(0, 20)).toEqual(Array.from({ length: 20 }, () => a1.passwordHash));
    expect(calls.verify.slice(20, 30)).toEqual(Array.from({ length: 10 }, () => dummy));
    w.at(1);
    const noSession = await noSessionCheck(c, w);
    for (const res of [await loginFrom(c, R1, P1, ipn(31)), await loginFrom(c, M1, P1, ipn(32))]) {
      expectWrong401(res);
      await noSession(res);
    }
    w.at(60);
    expect((await loginFrom(c, M1, P1, ipn(33))).status).toBe(200);
  });

  it('TC-R1-72-26 (b) 5 wrong logins of each text from 1 IP address check the password 5 times', async () => {
    const { w, a1, c, calls } = await setUp();
    for (let i = 0; i < 5; i += 1) expectWrong401(await wrongLogin(c, M1));
    for (let i = 0; i < 5; i += 1) expectWrong401(await wrongLogin(c, R1));
    expect(calls.verify.filter((hash) => hash === a1.passwordHash)).toHaveLength(5);
    w.at(1);
    expectRefused(await loginFrom(c, M1, P1, IPA), 59);
    expectRefused(await loginFrom(c, R1, P1, IPA), 59);
  });

  it.each(Array.from({ length: 20 }, (_, index) => String(index + 1)))(
    'TC-R1-72-27 20 wrong logins of 2 texts at the same time check the password 5 times (run %s)',
    async () => {
      const { w, a1, c, calls } = await setUp();
      const rows = (await w.auditEvents(LOCKED)).length;
      const answers = await Promise.all([
        ...Array.from({ length: 10 }, () => wrongLogin(c, M1, IPA)),
        ...Array.from({ length: 10 }, () => wrongLogin(c, R1, IPA)),
      ]);
      const wrong = answers.filter((res) => res.status === 401);
      const refused = answers.filter((res) => res.status === 429);
      expect(wrong).toHaveLength(10);
      expect(refused).toHaveLength(10);
      for (const res of wrong) expectWrong401(res);
      for (const res of refused) expectRefused(res, 60);
      const dummy = dummyOf(c);
      expect(calls.verify.filter((hash) => hash === a1.passwordHash)).toHaveLength(5);
      expect(calls.verify.filter((hash) => hash === dummy)).toHaveLength(15);
      expect(calls.verify).toHaveLength(20);
      for (const subject of [`login:${M1}`, `login:${R1}`, `account:${a1.id}`]) {
        expect(await pairCount(w, subject, IPA)).toBe('5');
      }
      const added = (await w.auditEvents(LOCKED)).slice(rows);
      expect(added).toHaveLength(1);
      expect(added[0]?.new_value).toEqual({ scope: 'account_ip', seconds: 60 });
    },
  );

  it('TC-R1-72-28 a known and an unknown login text do the same Redis work', async () => {
    const { w, c } = await setUp();
    // 1 login before the spy: the scripts are loaded on the connection.
    await wrongLogin(c, '9876500004', IPB);
    const cmd = redisCommands(c);
    try {
      let first: { res: Answer; list: Command[] } | undefined;
      for (const [text, password] of [
        [M1, P2],
        ['9876500003', P2],
        ['WBPRB26R0000009', P2],
        [R1, P2],
      ] as const) {
        const keys = await w.keys('login:lim:*');
        if (keys.length > 0) await w.redis.del(...keys);
        cmd.clear();
        const res = await loginFrom(c, text, password, IPA);
        expectWrong401(res);
        const list = cmd.list.map(({ name, keys: count }) => ({ name, keys: count }));
        expect(await w.keys('login:lim:a:*')).toHaveLength(2);
        expect(await w.keys('login:lim:p:*')).toHaveLength(2);
        expect(await w.keys('login:lim:*')).toHaveLength(4);
        if (first === undefined) {
          first = { res, list };
        } else {
          expect(list).toEqual(first.list);
          expectEqualAnswers(res, first.res);
        }
      }
    } finally {
      cmd.restore();
    }
  });

  it('TC-R1-72-28 (count) 1 try counts 1 time on each layer', async () => {
    const { c } = await setUp();
    for (let i = 0; i < 5; i += 1) expectWrong401(await wrongLogin(c, '9876500003', IPA));
    expectRefused(await wrongLogin(c, '9876500003', IPA), 60);
  });

  it('TC-R1-72-29 the spellings of 1 text are 1 visible subject', async () => {
    const { w, c, calls } = await setUp();
    // (a)
    for (const text of [M1, '+91 98765 00001', '+919876500001', M1, '+91 98765 00001']) {
      expectWrong401(await wrongLogin(c, text, IPA));
    }
    expectRefused(await loginFrom(c, '+919876500001', P1, IPA), 60);
    // (b)
    for (let i = 0; i < 4; i += 1) expectWrong401(await wrongLogin(c, 'wbprb26r0000001', IPB));
    expectWrong401(await wrongLogin(c, R1, IPB));
    expectRefused(await loginFrom(c, R1, P1, IPB), 60);
    // (c)
    expect((await loginFrom(c, M1, P1, IPC)).status).toBe(200);
    // (d) Not a login text: 400 and no take.
    const before = await w.dump();
    const verifies = calls.verify.length;
    for (let i = 0; i < 5; i += 1) {
      expectError(await loginFrom(c, '৯৮৭৬৫০০০০১', P1, IPA), 400, 'bad_request');
      expectError(await loginFrom(c, 'WBPRB২৬R0000001', P1, IPA), 400, 'bad_request');
    }
    expect(calls.verify).toHaveLength(verifies);
    expect(await w.dump()).toBe(before);
  });

  it('TC-R1-72-50 a hidden refusal runs exactly 1 verify of the dummy hash and makes no hash', async () => {
    const { w, c, calls } = await setUp();
    await delay(c, w, M1, IPA);
    w.at(1);
    const dummy = dummyOf(c);
    const h1 = await verifiesOf(calls, () => loginFrom(c, R1, P2, IPA));
    expectWrong401(h1.res);
    const h2 = await verifiesOf(calls, () => loginFrom(c, R1, P1, IPA));
    expectWrong401(h2.res);
    const v = await verifiesOf(calls, () => loginFrom(c, M1, P1, IPA));
    expectRefused(v.res, 59);
    for (const { verify } of [h1, h2, v]) expect(verify).toEqual([dummy]);
    expect(calls.hash).toBe(0);

    const before = calls.verify.length;
    const answers = await Promise.all(Array.from({ length: 10 }, () => loginFrom(c, R1, P2, IPA)));
    const wrong = answers.filter((res) => res.status === 401);
    const refused = answers.filter((res) => res.status === 429);
    expect(wrong).toHaveLength(3);
    expect(refused).toHaveLength(7);
    for (const res of wrong) expectWrong401(res);
    for (const res of refused) expectRefused(res, 60);
    expect(calls.verify.slice(before)).toEqual(Array.from({ length: 10 }, () => dummy));
    expect(calls.hash).toBe(0);
  });
});
