// No signal of the public contact request steps (R1-105, Review Focus 5: "the response does not
// show whether an account exists"): the same answer and the same work for a real request and for
// each other case, and the rules of the input before a read of an account.
import { withAudit } from '@prb/audit';
import { endRequest, type ContactRequest } from '@prb/contact-requests';
import supertest from 'supertest';
import { describe, expect, it, onTestFinished, vi } from 'vitest';
import {
  ACC,
  IPA,
  ORIGIN,
  P1,
  UA,
  expectError,
  type AccountInput,
  type AccountWorld,
} from './account-world.js';
import { recordWork, type Work } from './contact-request-work.js';
import {
  CODES,
  COMPLETE,
  N1,
  NOBODY,
  PERSON_1,
  PERSON_2,
  appDb,
  at,
  codeJobs,
  contactOf,
  expectInvalid,
  expectNoNewCodes,
  openFor,
  postCodes,
  postComplete,
  seedA1,
  seedBoth,
  seedContext,
  seedStaff,
  sendCodes,
  useContactRequestWorld,
  type Person,
} from './contact-request-world.js';
import { runtimeOf } from './login-lock-world.js';

const world = useContactRequestWorld();

const WRONG = { mobileCode: '000000', emailCode: '000000' };
const HOUR = 3600;
const QUEUE_DELAY_MS = 500;
const A3: AccountInput = {
  name: 'রহিম শেখ'.normalize('NFC'),
  dateOfBirth: '1998-05-02',
  mobile: '9876500003',
  email: 'a3@example.test',
  password: P1,
};
const PERSON_3: Person = { registrationNo: 'WBPRB26R0000003', dateOfBirth: '1998-05-02' };

interface Case {
  name: string;
  person: Person;
  ip: string;
  seconds: number;
  prepare?: (w: AccountWorld, rm: ContactRequest) => Promise<void>;
}

// Each case has its own address, and (f) its own hour: a counter of an earlier case has no effect.
const CASES: Case[] = [
  { name: 'a: A1 with RM', person: PERSON_1, ip: '203.0.113.101', seconds: 0 },
  {
    name: 'b: a wrong date of birth',
    person: { ...PERSON_1, dateOfBirth: '2003-08-15' },
    ip: '203.0.113.102',
    seconds: 0,
  },
  { name: 'c: no account', person: NOBODY, ip: '203.0.113.103', seconds: 0 },
  { name: 'd: no request', person: PERSON_2, ip: '203.0.113.104', seconds: 0 },
  { name: 'e: a request in its wait', person: PERSON_3, ip: '203.0.113.105', seconds: 0 },
  {
    name: 'f: a cancelled request',
    person: PERSON_1,
    ip: '203.0.113.106',
    seconds: HOUR,
    async prepare(w, rm) {
      const endedBy = await seedStaff(w);
      await withAudit(appDb(w), seedContext(), (trx) =>
        endRequest(trx, {
          id: rm.id,
          state: 'cancelled',
          endedBy,
          endText: 'Wrong person',
          now: w.now(),
        }),
      );
    },
  },
];

// A1 with RM, A2 with no request, A3 with a request for both values.
async function seedCases(w: AccountWorld): Promise<ContactRequest> {
  const [a1] = await seedBoth(w);
  const a3 = await w.seedAccount(A3);
  expect(a3.registrationNo).toBe(PERSON_3.registrationNo);
  const rm = await openFor(w, a1, 'mobile');
  await openFor(w, a3, 'both', { newMobile: '9876533333', newEmail: 'new.a3@example.test' });
  return rm;
}

// The values of the headers that are different for each request.
const OWN_HEADERS = ['date', 'x-request-id', 'set-cookie'];

// An answer without the values that are different for each request.
function answerOf(res: supertest.Response): unknown {
  const requestId = res.headers['x-request-id'] ?? '';
  // The ETag is a digest of the body: it is different when the body has the request ID.
  const own = res.text.includes(requestId) ? [...OWN_HEADERS, 'etag'] : OWN_HEADERS;
  const headers = Object.entries(res.headers as Record<string, unknown>)
    .map(([name, value]) => [name, own.includes(name) ? 'any' : value])
    .sort(([a], [b]) => String(a).localeCompare(String(b)));
  return { status: res.status, headers, text: res.text.replaceAll(requestId, 'any') };
}

describe('no signal of the public steps', () => {
  it('TC-R1-105-40 each case gives the same answers, and only the real request sends codes', async () => {
    const w = world();
    const rm = await seedCases(w);
    const c = await w.c();
    const answers: { name: string; codes: unknown; complete: unknown }[] = [];
    for (const { name, person, ip, seconds, prepare } of CASES) {
      at(w, seconds);
      await prepare?.(w, rm);
      const codes = await postCodes(c, person, { ip });
      expect(codes.status, name).toBe(202);
      expect(codes.text, name).toBe(ACC);
      if (name.startsWith('a')) {
        await vi.waitFor(async () => {
          expect(await codeJobs(w)).toHaveLength(2);
        });
      }
      const complete = await postComplete(c, person, WRONG, { ip });
      expectInvalid(complete);
      answers.push({ name, codes: answerOf(codes), complete: answerOf(complete) });
    }
    await expectNoNewCodes(w, 2);
    expect((await codeJobs(w)).map((job) => job.recipient).sort()).toEqual(
      [N1, 'a1@example.test'].sort(),
    );
    for (const { name, codes, complete } of answers) {
      expect(codes, name).toEqual(answers[0]?.codes);
      expect(complete, name).toEqual(answers[0]?.complete);
    }
  });

  it('TC-R1-105-41 each case runs the same SQL statements and Redis commands before the answer', async () => {
    const w = world();
    const rm = await seedCases(w);
    const c = await w.c();
    // A test hook: each job waits before it goes into the queue.
    const { notifier } = runtimeOf(c);
    const enqueue = notifier.enqueue.bind(notifier);
    let queued = 0;
    vi.spyOn(notifier, 'enqueue').mockImplementation(async (job) => {
      await new Promise((resolve) => setTimeout(resolve, QUEUE_DELAY_MS));
      const result = await enqueue(job);
      queued += 1;
      return result;
    });
    // The first use of each script on the connection sends its text: before the recorder starts.
    const other = { ...NOBODY, registrationNo: 'WBPRB26R0000098' };
    expect((await postCodes(c, other)).status).toBe(202);
    expectInvalid(await postComplete(c, other, WRONG));
    const recorder = await recordWork(w, c);
    onTestFinished(() => {
      recorder.stop();
    });

    const works: { name: string; steps: Record<string, Work> }[] = [];
    for (const { name, person, ip, seconds, prepare } of CASES) {
      at(w, seconds);
      await prepare?.(w, rm);
      // A complete with no code set, the codes, and a complete with a wrong pair.
      const empty = await recorder.of(() => postComplete(c, person, WRONG, { ip }));
      const start = Date.now();
      const codes = await recorder.of(async () => {
        const res = await postCodes(c, person, { ip });
        if (name.startsWith('a')) {
          expect(Date.now() - start).toBeLessThan(QUEUE_DELAY_MS);
          expect(queued).toBe(0);
        }
        return res;
      });
      expect(codes.res.status, name).toBe(202);
      if (name.startsWith('a')) {
        await vi.waitFor(
          () => {
            expect(queued).toBe(2);
          },
          { timeout: 5000 },
        );
      }
      const wrong = await recorder.of(() => postComplete(c, person, WRONG, { ip }));
      for (const { res } of [empty, wrong]) expectInvalid(res);
      works.push({
        name,
        steps: { empty: empty.before, codes: codes.before, wrong: wrong.before },
      });
    }
    expect(queued).toBe(2);

    const first = works[0]?.steps;
    // The recorder sees the work: the reads, the scripts and the commands in the scripts.
    for (const step of ['empty', 'codes', 'wrong']) {
      const work = first?.[step];
      expect(work?.sql.length, step).toBe(4);
      expect(
        work?.redis.some((line) => line.startsWith('client script ')),
        step,
      ).toBe(true);
      expect(
        work?.redis.some((line) => line.startsWith('lua incr cr:acct:')),
        step,
      ).toBe(true);
    }
    expect(first?.codes?.redis.some((line) => line.startsWith('lua hset cr:pair:'))).toBe(true);
    expect(first?.wrong?.redis.some((line) => line.startsWith('lua hincrby cr:pair:'))).toBe(true);
    for (const { name, steps } of works) expect(steps, name).toEqual(first);
  });
});

describe('the input of the public steps', () => {
  it('TC-R1-105-42 a registration number in small letters is the same number', async () => {
    const w = world();
    const a1 = await seedA1(w);
    await openFor(w, a1, 'mobile');
    const c = await w.c();
    const small = { ...PERSON_1, registrationNo: 'wbprb26r0000001' };
    const sent = await sendCodes(w, c, small);
    expect(sent.mobile).toBe(N1);
    expect((await postComplete(c, small, sent)).status).toBe(204);
    expect((await contactOf(w, a1.id)).mobile).toBe(N1);
  });

  it('TC-R1-105-42 a form error gives the same 400 for a real and an unknown number, with no SQL', async () => {
    const w = world();
    await openFor(w, await seedA1(w), 'mobile');
    w.configure({ BOT_CHECK_IP_FREE: '1000' });
    const c = await w.c();
    const recorder = await recordWork(w, c);
    onTestFinished(() => {
      recorder.stop();
    });
    let count = 0;
    const refused = async (path: string, body: Record<string, unknown>, label: string) => {
      count += 1;
      const ip = `198.51.100.${String(count)}`; // the limit of an address has no effect
      const { res, before } = await recorder.of(() => c.send('post', path, { body, ip }));
      expectError(res, 400, 'bad_request');
      expect(before.sql, label).toEqual([]);
      return answerOf(res);
    };

    // The recorder sees the reads of a good body.
    const good = await recorder.of(() => postCodes(c, NOBODY));
    expect(good.res.status).toBe(202);
    expect(good.before.sql).toHaveLength(4);

    const steps: [string, Record<string, unknown>][] = [
      [CODES, {}],
      [COMPLETE, WRONG],
    ];
    const answers: unknown[] = [];
    for (const [path, codes] of steps) {
      for (const registrationNo of ['WBPRB26R000000', '9876500001', '9876599999', '']) {
        answers.push(
          await refused(path, { ...PERSON_1, ...codes, registrationNo }, `${path} number`),
        );
      }
      for (const person of [PERSON_1, NOBODY]) {
        for (const dateOfBirth of ['2003-02-29', '14-08-2003', '']) {
          answers.push(
            await refused(path, { ...person, ...codes, dateOfBirth }, `${path} ${dateOfBirth}`),
          );
        }
      }
    }
    for (const person of [PERSON_1, NOBODY]) {
      for (const code of ['12345', '1234567', '১২৩৪৫৬']) {
        for (const field of ['mobileCode', 'emailCode']) {
          answers.push(await refused(COMPLETE, { ...person, ...WRONG, [field]: code }, field));
        }
      }
    }
    for (const answer of answers) expect(answer).toEqual(answers[0]);
    await expectNoNewCodes(w);
  });

  it('TC-R1-105-42 another Origin gives 403 and another content type gives 415', async () => {
    const w = world();
    await openFor(w, await seedA1(w), 'mobile');
    const c = await w.c();
    const sendText = (path: string, body: unknown) =>
      supertest(c.server)
        .post(path)
        .set('X-Forwarded-For', IPA)
        .set('User-Agent', UA)
        .set('Origin', ORIGIN)
        .set('Content-Type', 'text/plain')
        .send(JSON.stringify(body));
    for (const person of [PERSON_1, NOBODY]) {
      for (const [path, body] of [
        [CODES, person],
        [COMPLETE, { ...person, ...WRONG }],
      ] as const) {
        const evil = await c.send('post', path, { body, origin: 'https://evil.example' });
        expectError(evil, 403, 'forbidden');
        expectError(await sendText(path, body), 415, 'unsupported_media_type');
      }
    }
    await expectNoNewCodes(w);
  });
});
