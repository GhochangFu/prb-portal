// R1-22: the OTP of the edit (EO and EOV) and the verification token of the save (E): purpose
// application_edit, SMS only, the mobile number of the account; the limits of R1-05.
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type request from 'supertest';
import { describe, expect, it, vi } from 'vitest';
import type { ApiApp } from './account-world.js';
import {
  B1,
  DE,
  DE2,
  E1,
  E3,
  E_MID,
  applicationOf,
  body,
  editDrive,
  editSmsJobs,
  editToken,
  eo,
  eov,
  expectCode,
  expectPlainError,
  moveTo,
  plus,
  requestCode,
  rowsOf,
  save,
  submittedOn,
  textOf,
  again,
  type EditDrive,
  type Person,
  type Submitted,
} from './edit-world.js';
import { IPA, candidateKeys } from './login-lock-world.js';
import type { ProfileWorld } from './profile-world.js';
import { countsOf, useSubmitWorld } from './submit-world.js';

const world = useSubmitWorld();

// TC-R1-22-31: the next OTP code that randomInt of node:crypto gives (the OTP service makes a code
// from 1 call of randomInt). Empty: the real randomInt. A code is never written to a log.
const nextCodes = vi.hoisted((): number[] => []);
vi.mock('node:crypto', async (original) => {
  const crypto = await original<typeof import('node:crypto')>();
  // The forms with numbers only (the OTP service calls randomInt(min, max)).
  const real = crypto.randomInt as unknown as (...args: number[]) => number;
  const randomInt = (...args: number[]): number => nextCodes.shift() ?? real(...args);
  return { ...crypto, default: { ...crypto, randomInt }, randomInt };
});

async function setup(...codes: EditDrive[]): Promise<{ w: ProfileWorld; c: ApiApp }> {
  const w = world();
  const list: EditDrive[] = codes.length === 0 ? [DE] : codes;
  for (const code of list) await editDrive(w, code);
  return { w, c: await w.c() };
}

async function inWindow(
  w: ProfileWorld,
  c: ApiApp,
  code: EditDrive = DE,
  person: Person = E1,
): Promise<Submitted> {
  const a = await submittedOn(w, c, code, person);
  await moveTo(w, c, a, E_MID);
  return a;
}

// A wrong 6-digit code: not the issued one.
function wrongOf(code: string): string {
  return code === '123456' ? '654321' : '123456';
}

function tokenOf(res: request.Response): string {
  expect(res.status, res.text).toBe(200);
  const token = (res.body as { verificationToken?: unknown }).verificationToken;
  if (typeof token !== 'string') throw new Error('no token');
  return token;
}

/** The row, the edit rows and the counts do not change (no write). */
async function unchanged(w: ProfileWorld, code: string, a: Submitted) {
  const row = await applicationOf(w, code, a.id);
  const edits = await rowsOf(w, code, 'application_edit');
  const counts = await countsOf(w, code, a.id);
  return async (): Promise<void> => {
    expect(await applicationOf(w, code, a.id)).toStrictEqual(row);
    expect(await rowsOf(w, code, 'application_edit')).toStrictEqual(edits);
    expect(await countsOf(w, code, a.id)).toStrictEqual(counts);
  };
}

describe('the OTP of the edit', () => {
  it('TC-R1-22-27 EO with {}: 202; 1 SMS job to the mobile of the account; no e-mail; no code in the answer', async () => {
    const { w, c } = await setup();
    const a = await inWindow(w, c);
    const res = await eo(c, a.cookie, DE);
    expect(res.status, res.text).toBe(202);
    expect(res.body).toStrictEqual({ expiresInSeconds: 600, resendAfterSeconds: 60 });
    expect(res.text).not.toMatch(/[0-9]{6}/);
    const jobs = await editSmsJobs(w);
    expect(jobs).toHaveLength(1);
    expect(jobs[0]?.recipient).toMatch(/9876620001$/);
    const all = await w.jobPayloads();
    expect(
      all.filter((job) => job.channel === 'email' && job.purpose === 'application_edit'),
    ).toEqual([]);
  });

  it('TC-R1-22-28 EO takes no mobile from the body; the SMS goes to the mobile of the account now', async () => {
    const { w, c } = await setup();
    const a = await inWindow(w, c);
    // Test-case difference: the mobile number changes as the database owner (the result of the
    // R1-06 contact change), so the session stays.
    await w.pg.guardOff('prb_central', async (client) => {
      await client.query('update public.candidate_account set mobile = $2 where id = $1', [
        a.id,
        '9876620011',
      ]);
    });
    const bad = await eo(c, a.cookie, DE, { mobile: '9876620003' });
    expectCode(bad, 400, 'bad_request');
    expectPlainError(bad);
    expect(await editSmsJobs(w)).toEqual([]);
    expect((await eo(c, a.cookie, DE)).status).toBe(202);
    const jobs = await editSmsJobs(w);
    expect(jobs).toHaveLength(1);
    expect(jobs[0]?.recipient).toMatch(/9876620011$/);
  });

  it('TC-R1-22-29 EOV: a wrong code 422 otp_invalid; a bad form 400; the right code 200 with a token', async () => {
    const { w, c } = await setup();
    const a = await inWindow(w, c);
    const otp = await requestCode(w, c, a, DE);
    const wrong = await eov(c, a.cookie, DE, wrongOf(otp));
    expectCode(wrong, 422, 'otp_invalid');
    expectPlainError(wrong);
    for (const bad of ['12a456', '']) {
      const res = await eov(c, a.cookie, DE, bad);
      expectCode(res, 400, 'bad_request');
      expectPlainError(res);
    }
    expect(tokenOf(await eov(c, a.cookie, DE, otp)).length).toBeGreaterThan(0);
  });

  it('TC-R1-22-30 the code is valid for 600 s', async () => {
    const { w, c } = await setup();
    const a = await inWindow(w, c);
    const otp = await requestCode(w, c, a, DE);
    await moveTo(w, c, a, plus(E_MID, 599.999));
    tokenOf(await eov(c, a.cookie, DE, otp));
    // (b) A new EO at E_MID + 610 s; its code at + 600 s after it.
    const start = plus(E_MID, 610);
    await moveTo(w, c, a, start);
    const late = await requestCode(w, c, a, DE);
    await moveTo(w, c, a, plus(start, 600));
    expectCode(await eov(c, a.cookie, DE, late), 422, 'otp_invalid');
  });

  it('TC-R1-22-31 5 wrong codes use up the tries; a new EO gives a new code', async () => {
    const { w, c } = await setup();
    const a = await inWindow(w, c);
    const otp = await requestCode(w, c, a, DE);
    for (let n = 0; n < 5; n += 1) {
      expectCode(await eov(c, a.cookie, DE, wrongOf(otp)), 422, 'otp_invalid');
    }
    expectCode(await eov(c, a.cookie, DE, otp), 422, 'otp_invalid');
    await moveTo(w, c, a, plus(E_MID, 61));
    // The new code is fixed and differs from the old code, so the check of the old code is
    // always made.
    const other = (Number(otp) + 1) % 1_000_000;
    nextCodes.push(other);
    const fresh = await requestCode(w, c, a, DE);
    expect(nextCodes).toEqual([]);
    expect(fresh).toBe(String(other).padStart(6, '0'));
    expect(fresh).not.toBe(otp);
    expectCode(await eov(c, a.cookie, DE, otp), 422, 'otp_invalid');
    tokenOf(await eov(c, a.cookie, DE, fresh));
  });

  it('TC-R1-22-32 the token: absent 400; unknown or expired 422 verification_invalid; 1 edit only', async () => {
    const { w, c } = await setup(DE, DE2);
    const a = await inWindow(w, c);
    const token = await editToken(w, c, a, DE);
    const check = await unchanged(w, DE, a);
    const absent = await save(c, a.cookie, DE, { version: 1, changes: { service_years: 5 } });
    expectCode(absent, 400, 'bad_request');
    const unknown = await save(c, a.cookie, DE, B1('x'));
    expectCode(unknown, 422, 'verification_invalid');
    expectPlainError(unknown);
    await moveTo(w, c, a, plus(E_MID, 600));
    expectCode(await save(c, a.cookie, DE, B1(token)), 422, 'verification_invalid');
    await check();
    // (d) On D_E2: the token saves 1 edit only.
    const b = await inWindow(w, c, DE2, again(E1, 1));
    const once = await editToken(w, c, b, DE2);
    await moveTo(w, c, b, plus(E_MID, 10));
    expect((await save(c, b.cookie, DE2, B1(once))).status).toBe(200);
    const after = await unchanged(w, DE2, b);
    const second = await save(c, b.cookie, DE2, body(once, { service_years: 6 }, 2));
    expectCode(second, 422, 'verification_invalid');
    await after();
  });

  it('TC-R1-22-33 a token of another purpose or another recipient: 422; the token is not consumed', async () => {
    const { w, c } = await setup();
    const e3 = await submittedOn(w, c, DE, E3);
    const a = await inWindow(w, c);
    await moveTo(w, c, e3, E_MID);
    const own = await editToken(w, c, e3, DE);
    // The resend time of R1-05 is for the recipient: 61 s between the OTP of each purpose.
    await moveTo(w, c, a, plus(E_MID, 61));
    const reset = await w.tok('password_reset', 'sms', E1.mobile, { direct: true });
    await moveTo(w, c, a, plus(E_MID, 122));
    const contact = await w.tok('contact_change', 'sms', E1.mobile, { direct: true });
    const check = await unchanged(w, DE, a);
    for (const token of [reset, contact, own]) {
      expectCode(await save(c, a.cookie, DE, B1(token)), 422, 'verification_invalid');
    }
    await check();
    const otp = w.otpService();
    for (const [purpose, recipient, token] of [
      ['password_reset', E1.mobile, reset],
      ['contact_change', E1.mobile, contact],
      ['application_edit', E3.mobile, own],
    ] as const) {
      expect(
        await otp.checkVerification({ purpose, channel: 'sms', recipient, token }),
        purpose,
      ).toBe(true);
    }
  });

  it('TC-R1-22-34 the limits of R1-05: resend 60 s, 5 an hour; a wrong edit OTP does not lock the log-in', async () => {
    const { w, c } = await setup();
    const a = await inWindow(w, c);
    // (a) A second EO at + 30 s.
    await requestCode(w, c, a, DE);
    await moveTo(w, c, a, plus(E_MID, 30));
    const soon = await eo(c, a.cookie, DE);
    expectCode(soon, 429, 'too_many_requests');
    expectPlainError(soon);
    expect(soon.headers['retry-after']).toBe('30');
    expect(await editSmsJobs(w)).toHaveLength(1);
    // (b) 6 EO in 1 hour with 61 s between them: the 6th 429.
    let at = plus(E_MID, 61);
    for (let n = 2; n <= 5; n += 1) {
      await moveTo(w, c, a, at);
      expect((await eo(c, a.cookie, DE)).status, String(n)).toBe(202);
      at = plus(at, 61);
    }
    await moveTo(w, c, a, at);
    const sixth = await eo(c, a.cookie, DE);
    expectCode(sixth, 429, 'too_many_requests');
    expect(Number(sixth.headers['retry-after'])).toBeGreaterThan(0);
    expect(await editSmsJobs(w)).toHaveLength(5);
    // (c) 5 wrong codes, then the log-in.
    const last = (await editSmsJobs(w)).at(-1)?.code ?? '';
    for (let n = 0; n < 5; n += 1) {
      expectCode(await eov(c, a.cookie, DE, wrongOf(last)), 422, 'otp_invalid');
    }
    const keys = candidateKeys(w, `account:${a.id}`, IPA);
    expect(await w.redis.hget(keys.account, 'count')).toBeNull();
    expect(await w.redis.hget(keys.pair, 'delayedUntil')).toBeNull();
    a.cookie = await w.login(c, a.mobile, a.password);
    expect(a.cookie.length).toBeGreaterThan(0);
  });

  it('TC-R1-22-35 no fixed code: 000000 and 666666 give 422; no answer holds the issued code', async () => {
    const { w, c } = await setup();
    const a = await inWindow(w, c);
    let at = E_MID;
    const texts: string[] = [];
    const issued = async (): Promise<string> => {
      await moveTo(w, c, a, at);
      const res = await eo(c, a.cookie, DE);
      expect(res.status, res.text).toBe(202);
      texts.push(textOf(res));
      return (await editSmsJobs(w)).at(-1)?.code ?? '';
    };
    let otp = await issued();
    while (otp === '000000' || otp === '666666') {
      at = plus(at, 61);
      otp = await issued();
    }
    for (const fixed of ['000000', '666666']) {
      const res = await eov(c, a.cookie, DE, fixed);
      expectCode(res, 422, 'otp_invalid');
      texts.push(textOf(res));
    }
    const ok = await eov(c, a.cookie, DE, otp);
    texts.push(textOf(ok));
    const saved = await save(c, a.cookie, DE, B1(tokenOf(ok)));
    expect(saved.status, saved.text).toBe(200);
    texts.push(textOf(saved));
    for (const text of texts) expect(text).not.toContain(otp);
    // The files of the item call no Math.random.
    const dir = fileURLToPath(new URL('../src/application/', import.meta.url));
    for (const file of readdirSync(dir).filter((name) => name.startsWith('application-edit'))) {
      expect(readFileSync(join(dir, file), 'utf8'), file).not.toContain('Math.random');
    }
  });
});
