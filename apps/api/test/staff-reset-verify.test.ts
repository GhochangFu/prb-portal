// The verify of the staff password reset (R1-45): POST /admin/v1/password-reset/verify. A wrong,
// ended or used code gives 422 otp_invalid; the verify limit set gives 429 for each e-mail (Review
// Focus 5). Real PostgreSQL and Redis (the staff world).
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApp } from '../src/app.factory.js';
import { LogCapture, testConfig } from './helpers.js';
import { headerNames, ipn } from './login-lock-staff-world.js';
import {
  RESET_VERIFY,
  RQ,
  RV,
  clearResetKeys,
  codeOf,
  expectAcc,
  otherCode,
  resetApp,
  seedReset,
} from './staff-reset-world.js';
import { IPA, IPB, expectError, useStaffWorld } from './staff-world.js';

const world = useStaffWorld();

const PA1 = 'pa1@prb.example.test';
const NOBODY = 'nobody@prb.example.test';
const TOKEN = /^[A-Za-z0-9_-]{43}$/;

function expectVerified(res: request.Response): void {
  expect(res.status).toBe(200);
  expect(Object.keys(res.body as object)).toEqual(['verified', 'verificationToken']);
  const body = res.body as { verified: unknown; verificationToken: string };
  expect(body.verified).toBe(true);
  expect(body.verificationToken).toMatch(TOKEN);
}

function expectInvalid(res: request.Response): void {
  expectError(res, 422, 'otp_invalid');
}

describe('POST /admin/v1/password-reset/verify', () => {
  it('TC-R1-45-21 (a) 4 wrong codes, then the right code gives a token', async () => {
    const w = world();
    await w.seed('PA1');
    const { m, jobs } = await resetApp(w);
    expectAcc(await RQ(m, PA1));
    const code = codeOf(jobs, PA1);
    for (let n = 1; n <= 4; n += 1)
      expectInvalid(await RV(m, PA1, otherCode(code), { ip: ipn(n) }));
    expectVerified(await RV(m, PA1, code, { ip: ipn(5) }));
  });

  it('TC-R1-45-21 (b) 5 wrong codes end the state, and no fixed code is accepted', async () => {
    const w = world();
    await w.seed('PA1');
    const { m, jobs } = await resetApp(w);
    expectAcc(await RQ(m, PA1));
    const code = codeOf(jobs, PA1);
    for (let n = 1; n <= 5; n += 1)
      expectInvalid(await RV(m, PA1, otherCode(code), { ip: ipn(n) }));
    expectInvalid(await RV(m, PA1, code, { ip: ipn(6) }));

    // A new request: no fixed OTP. The test asks a new code while the code is 1 of the 2.
    let second = 60;
    let fresh: string;
    do {
      w.at(second);
      expectAcc(await RQ(m, PA1, { ip: ipn(7) }));
      fresh = codeOf(jobs, PA1);
      second += 60;
    } while (fresh === '000000' || fresh === '666666');
    expectInvalid(await RV(m, PA1, '000000', { ip: ipn(8) }));
    expectInvalid(await RV(m, PA1, '666666', { ip: ipn(9) }));
  });

  it('TC-R1-45-22 (a) the code is valid until its end', async () => {
    const w = world();
    await w.seed('PA1');
    const { m, jobs } = await resetApp(w);
    expectAcc(await RQ(m, PA1));
    w.at(599.999);
    expectVerified(await RV(m, PA1, codeOf(jobs, PA1)));
  });

  it('TC-R1-45-22 (b) the code ends after 600 s', async () => {
    const w = world();
    await w.seed('PA1');
    const { m, jobs } = await resetApp(w);
    expectAcc(await RQ(m, PA1));
    w.at(600);
    expectInvalid(await RV(m, PA1, codeOf(jobs, PA1)));
  });

  it('TC-R1-45-23 (a) a code is valid 1 time', async () => {
    const w = world();
    await w.seed('PA1');
    const { m, jobs } = await resetApp(w);
    expectAcc(await RQ(m, PA1));
    const code = codeOf(jobs, PA1);
    expectVerified(await RV(m, PA1, code));
    expectInvalid(await RV(m, PA1, code));
  });

  it('TC-R1-45-23 (b) a new code replaces the old code', async () => {
    const w = world();
    await w.seed('PA1');
    const { m, jobs } = await resetApp(w);
    expectAcc(await RQ(m, PA1));
    const c1 = codeOf(jobs, PA1);
    w.at(60);
    expectAcc(await RQ(m, PA1));
    const c2 = codeOf(jobs, PA1);
    expect(jobs.resets()).toHaveLength(2);
    if (c1 !== c2) expectInvalid(await RV(m, PA1, c1));
    expectVerified(await RV(m, PA1, c2));
  });

  it('TC-R1-45-23 (c) the code of PA1 is not valid for another e-mail or for the candidate reset', async () => {
    const w = world();
    await w.seed('PA1');
    await w.seed('PU1');
    const { m, jobs } = await resetApp(w);
    expectAcc(await RQ(m, PA1));
    const c1 = codeOf(jobs, PA1);
    expectInvalid(await RV(m, 'pa2@prb.example.test', c1));
    expectInvalid(await RV(m, 'pu1@prb.example.test', c1));

    let candidate: INestApplication | undefined;
    try {
      candidate = await createApp(
        testConfig('candidate', { postgresUrl: w.pg.appUrl, redisUrl: w.ownRedis.url }),
        { logStream: new LogCapture() },
      );
      await candidate.init();
      const res = await request(candidate.getHttpServer() as Parameters<typeof request>[0])
        .post('/candidate/v1/password-reset/verify')
        .set('Origin', 'https://portal.prb.example.test')
        .send({ login: PA1, dateOfBirth: '2003-08-14', code: c1 });
      expectError(res, 400, 'bad_request');
      expect(JSON.stringify(res.body)).not.toContain('verificationToken');
    } finally {
      await candidate?.close();
    }
    // The code of PA1 still verifies for PA1.
    expectVerified(await RV(m, PA1, c1));
  });

  it('TC-R1-45-24 5 wrong codes from 1 address give a delay, the same for an unknown e-mail', async () => {
    const w = world();
    await w.seed('PA1');
    const { m, jobs } = await resetApp(w);
    expectAcc(await RQ(m, PA1));
    expectAcc(await RQ(m, NOBODY));
    const code = codeOf(jobs, PA1);
    for (let second = 1; second <= 5; second += 1) {
      w.at(second);
      expectInvalid(await RV(m, PA1, otherCode(code)));
      expectInvalid(await RV(m, NOBODY, otherCode(code)));
    }
    w.at(6);
    const refused = [await RV(m, PA1, code), await RV(m, NOBODY, code)];
    for (const res of refused) {
      expectError(res, 429, 'too_many_requests');
      expect(res.headers['retry-after']).toBe('59');
    }
    const [a, b] = refused;
    if (a === undefined || b === undefined) throw new Error('no answer');
    expect(headerNames(a)).toEqual(headerNames(b));
    expect(Object.keys(a.body as object)).toEqual(Object.keys(b.body as object));

    w.at(61);
    expectAcc(await RQ(m, PA1, { ip: IPB }));
    expectVerified(await RV(m, PA1, codeOf(jobs, PA1), { ip: IPB }));
  });

  it('TC-R1-45-25 the bad bodies give 400 and do no work', async () => {
    const w = world();
    await w.seed('PA1');
    const { m, jobs } = await resetApp(w);
    expectAcc(await RQ(m, PA1));
    const dump = await w.dump();
    const bodies: unknown[] = [
      { email: PA1, code: '' },
      { email: PA1, code: '12345' },
      { email: PA1, code: '1234567' },
      { email: PA1, code: '12a456' },
      { email: PA1, code: '১২৩৪৫৬' },
      { email: PA1, code: 123456 },
      { code: '123456' },
    ];
    for (const body of bodies) {
      expectError(await m.send('post', RESET_VERIFY, { body }), 400, 'bad_request');
    }
    expect(await w.dump()).toBe(dump);
    expectVerified(await RV(m, PA1, codeOf(jobs, PA1)));
  });

  it('TC-R1-45-26 2 verifies of 1 code at the same time give 1 token', async () => {
    const w = world();
    await w.seed('PA1');
    const { m, jobs } = await resetApp(w);
    for (let run = 0; run < 20; run += 1) {
      await clearResetKeys(w);
      expectAcc(await RQ(m, PA1));
      const code = codeOf(jobs, PA1);
      const answers = await Promise.all([RV(m, PA1, code), RV(m, PA1, code)]);
      const statuses = answers.map((res) => res.status).sort();
      expect(statuses, `run ${String(run)}`).toEqual([200, 422]);
      for (const res of answers) {
        if (res.status === 200) expectVerified(res);
        else expectInvalid(res);
      }
    }
  });

  it('TC-R1-45-13 (verify) the code of a spelling verifies with the stored address', async () => {
    const w = world();
    await w.seed('PA1');
    const { m, jobs } = await resetApp(w);
    expectAcc(await RQ(m, ' PA1@PRB.Example.Test '));
    expectVerified(await RV(m, PA1, codeOf(jobs, PA1)));
  });

  it('TC-R1-45-34 (d) a disabled account gets no code, and no code verifies', async () => {
    const w = world();
    await seedReset(w, 'PD1');
    const { m, jobs } = await resetApp(w);
    expectAcc(await RQ(m, 'pd1@prb.example.test'));
    expect(jobs.list).toEqual([]);
    for (let n = 0; n <= 9; n += 1) {
      expectInvalid(await RV(m, 'pd1@prb.example.test', `00000${String(n)}`, { ip: ipn(n + 1) }));
    }
  });

  it('TC-R1-45-21 (origin) a verify with no Origin or another Origin gives 403', async () => {
    const w = world();
    await w.seed('PA1');
    const { m, jobs } = await resetApp(w);
    expectAcc(await RQ(m, PA1));
    const code = codeOf(jobs, PA1);
    const dump = await w.dump();
    expectError(await RV(m, PA1, code, { origin: null }), 403, 'forbidden');
    expectError(await RV(m, PA1, code, { origin: 'https://evil.example' }), 403, 'forbidden');
    expect(await w.dump()).toBe(dump);
    expectVerified(await RV(m, PA1, code, { ip: IPA }));
  });
});
