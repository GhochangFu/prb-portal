// R1-22: the OTP of the edit (EO and EOV) and the verification tokens of the save (E): purpose
// application_edit; owner answer Q5 (b) of 2026-12-18: 1 SMS OTP to the mobile number and 1 e-mail
// OTP to the e-mail address of the account, both necessary for a save; the limits of R1-05.
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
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
  editEmailJobs,
  editSmsJobs,
  editToken,
  eo,
  eov,
  eovBody,
  expectCode,
  expectPlainError,
  moveTo,
  plus,
  requestCode,
  requestCodes,
  rowsOf,
  save,
  submittedOn,
  textOf,
  tokenOf,
  again,
  type EditDrive,
  type EditProof,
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
  it('TC-R1-22-27 EO with {}: 202; 1 SMS job to the mobile and 1 e-mail job to the e-mail address of the account; no code in the answer', async () => {
    const { w, c } = await setup();
    const a = await inWindow(w, c);
    const res = await eo(c, a.cookie, DE);
    expect(res.status, res.text).toBe(202);
    expect(res.body).toStrictEqual({ expiresInSeconds: 600, resendAfterSeconds: 60 });
    expect(res.text).not.toMatch(/[0-9]{6}/);
    const jobs = await editSmsJobs(w);
    expect(jobs).toHaveLength(1);
    expect(jobs[0]?.recipient).toMatch(/9876620001$/);
    const mails = await editEmailJobs(w);
    expect(mails).toHaveLength(1);
    expect(mails[0]?.recipient).toBe(E1.email);
    const all = await w.jobPayloads();
    expect(all.filter((job) => job.purpose === 'application_edit')).toHaveLength(2);
    // 2 codes of their own.
    expect(mails[0]?.code).toMatch(/^[0-9]{6}$/);
  });

  it('TC-R1-22-28 EO takes no mobile and no e-mail from the body; the codes go to the mobile and the e-mail of the account now', async () => {
    const { w, c } = await setup();
    const a = await inWindow(w, c);
    // Test-case difference: the mobile number and the e-mail address change as the database owner
    // (the result of the R1-06 contact change), so the session stays.
    await w.pg.guardOff('prb_central', async (client) => {
      await client.query(
        'update public.candidate_account set mobile = $2, email = $3 where id = $1',
        [a.id, '9876620011', 'new.e1@example.test'],
      );
    });
    for (const extra of [{ mobile: '9876620003' }, { email: 'e3@example.test' }]) {
      const bad = await eo(c, a.cookie, DE, extra);
      expectCode(bad, 400, 'bad_request');
      expectPlainError(bad);
    }
    expect(await editSmsJobs(w)).toEqual([]);
    expect(await editEmailJobs(w)).toEqual([]);
    expect((await eo(c, a.cookie, DE)).status).toBe(202);
    const jobs = await editSmsJobs(w);
    expect(jobs).toHaveLength(1);
    expect(jobs[0]?.recipient).toMatch(/9876620011$/);
    const mails = await editEmailJobs(w);
    expect(mails.map((job) => job.recipient)).toStrictEqual(['new.e1@example.test']);
  });

  it('TC-R1-22-29 EOV: a wrong code 422 otp_invalid; a bad form 400; the right code of each channel 200 with a token', async () => {
    const { w, c } = await setup();
    const a = await inWindow(w, c);
    const otp = await requestCodes(w, c, a, DE);
    for (const channel of ['sms', 'email'] as const) {
      const wrong = await eov(c, a.cookie, DE, wrongOf(otp[channel]), { channel });
      expectCode(wrong, 422, 'otp_invalid');
      expectPlainError(wrong);
    }
    // The code of 1 channel is not the code of the other channel.
    if (otp.sms !== otp.email) {
      expectCode(await eov(c, a.cookie, DE, otp.sms, { channel: 'email' }), 422, 'otp_invalid');
    }
    for (const bad of ['12a456', '']) {
      const res = await eov(c, a.cookie, DE, bad);
      expectCode(res, 400, 'bad_request');
      expectPlainError(res);
    }
    for (const bad of [
      { code: otp.sms },
      { channel: 'whatsapp', code: otp.sms },
      { channel: 'sms', code: otp.sms, mobile: E1.mobile },
    ]) {
      expectCode(await eovBody(c, a.cookie, DE, bad), 400, 'bad_request');
    }
    const sms = tokenOf(await eov(c, a.cookie, DE, otp.sms, { channel: 'sms' }));
    const email = tokenOf(await eov(c, a.cookie, DE, otp.email, { channel: 'email' }));
    expect(sms.length).toBeGreaterThan(0);
    expect(email).not.toBe(sms);
  });

  it('TC-R1-22-30 the codes are valid for 600 s', async () => {
    const { w, c } = await setup();
    const a = await inWindow(w, c);
    const otp = await requestCodes(w, c, a, DE);
    await moveTo(w, c, a, plus(E_MID, 599.999));
    tokenOf(await eov(c, a.cookie, DE, otp.sms));
    tokenOf(await eov(c, a.cookie, DE, otp.email, { channel: 'email' }));
    // (b) A new EO at E_MID + 610 s; its codes at + 600 s after it.
    const start = plus(E_MID, 610);
    await moveTo(w, c, a, start);
    const late = await requestCodes(w, c, a, DE);
    await moveTo(w, c, a, plus(start, 600));
    expectCode(await eov(c, a.cookie, DE, late.sms), 422, 'otp_invalid');
    expectCode(await eov(c, a.cookie, DE, late.email, { channel: 'email' }), 422, 'otp_invalid');
  });

  it('TC-R1-22-31 5 wrong codes use up the tries of the channel; a new EO gives new codes', async () => {
    const { w, c } = await setup();
    const a = await inWindow(w, c);
    const first = await requestCodes(w, c, a, DE);
    const otp = first.sms;
    for (let n = 0; n < 5; n += 1) {
      expectCode(await eov(c, a.cookie, DE, wrongOf(otp)), 422, 'otp_invalid');
    }
    expectCode(await eov(c, a.cookie, DE, otp), 422, 'otp_invalid');
    // The tries of the SMS code are not the tries of the e-mail code.
    tokenOf(await eov(c, a.cookie, DE, first.email, { channel: 'email' }));
    for (let n = 0; n < 5; n += 1) {
      expectCode(
        await eov(c, a.cookie, DE, wrongOf(first.email), { channel: 'email' }),
        422,
        'otp_invalid',
      );
    }
    await moveTo(w, c, a, plus(E_MID, 61));
    // The new codes are fixed and differ from the old codes, so the check of the old code is
    // always made. EO issues the SMS code first, then the e-mail code.
    const otherSms = (Number(otp) + 1) % 1_000_000;
    const otherEmail = (Number(first.email) + 1) % 1_000_000;
    nextCodes.push(otherSms, otherEmail);
    const fresh = await requestCodes(w, c, a, DE);
    expect(nextCodes).toEqual([]);
    expect(fresh.sms).toBe(String(otherSms).padStart(6, '0'));
    expect(fresh.email).toBe(String(otherEmail).padStart(6, '0'));
    expectCode(await eov(c, a.cookie, DE, otp), 422, 'otp_invalid');
    tokenOf(await eov(c, a.cookie, DE, fresh.sms));
    tokenOf(await eov(c, a.cookie, DE, fresh.email, { channel: 'email' }));
  });

  it('TC-R1-22-32 the tokens: absent 400; unknown or expired 422 verification_invalid; both necessary; 1 edit only', async () => {
    const { w, c } = await setup(DE, DE2);
    const a = await inWindow(w, c);
    const proof = await editToken(w, c, a, DE);
    const check = await unchanged(w, DE, a);
    const changes = { service_years: 5 };
    for (const absent of [
      { version: 1, changes },
      { version: 1, changes, smsToken: proof.smsToken },
      { version: 1, changes, emailToken: proof.emailToken },
      { version: 1, changes, verificationToken: proof.smsToken },
    ]) {
      expectCode(await save(c, a.cookie, DE, absent), 400, 'bad_request');
    }
    const unknown = await save(c, a.cookie, DE, B1('x'));
    expectCode(unknown, 422, 'verification_invalid');
    expectPlainError(unknown);
    // 1 right token of 2 is not enough (legacy §5.5), and the right token stays.
    for (const half of [
      { smsToken: proof.smsToken, emailToken: 'x' },
      { smsToken: 'x', emailToken: proof.emailToken },
      { smsToken: proof.smsToken, emailToken: proof.smsToken },
      { smsToken: proof.emailToken, emailToken: proof.emailToken },
    ]) {
      expectCode(await save(c, a.cookie, DE, B1(half)), 422, 'verification_invalid');
    }
    const otp = w.otpService();
    expect(
      await otp.checkVerification({
        purpose: 'application_edit',
        channel: 'sms',
        recipient: E1.mobile,
        token: proof.smsToken,
      }),
    ).toBe(true);
    expect(
      await otp.checkVerification({
        purpose: 'application_edit',
        channel: 'email',
        recipient: E1.email,
        token: proof.emailToken,
      }),
    ).toBe(true);
    await moveTo(w, c, a, plus(E_MID, 600));
    expectCode(await save(c, a.cookie, DE, B1(proof)), 422, 'verification_invalid');
    await check();
    // (d) On D_E2: the 2 tokens save 1 edit only.
    const b = await inWindow(w, c, DE2, again(E1, 1));
    const once = await editToken(w, c, b, DE2);
    await moveTo(w, c, b, plus(E_MID, 10));
    expect((await save(c, b.cookie, DE2, B1(once))).status).toBe(200);
    const after = await unchanged(w, DE2, b);
    const second = await save(c, b.cookie, DE2, body(once, { service_years: 6 }, 2));
    expectCode(second, 422, 'verification_invalid');
    await after();
  });

  it('TC-R1-22-33 a token of another purpose, another recipient or another channel: 422; the token is not consumed', async () => {
    const { w, c } = await setup();
    const e3 = await submittedOn(w, c, DE, E3);
    const a = await inWindow(w, c);
    await moveTo(w, c, e3, E_MID);
    const own = await editToken(w, c, e3, DE);
    const mine = await editToken(w, c, a, DE);
    // The resend time of R1-05 is for the recipient: 61 s between the OTP of each purpose.
    await moveTo(w, c, a, plus(E_MID, 61));
    const reset = await w.tok('password_reset', 'sms', E1.mobile, { direct: true });
    const contactEmail = await w.tok('contact_change', 'email', E1.email, { direct: true });
    await moveTo(w, c, a, plus(E_MID, 122));
    const contact = await w.tok('contact_change', 'sms', E1.mobile, { direct: true });
    const check = await unchanged(w, DE, a);
    const proofs: EditProof[] = [
      { smsToken: reset, emailToken: mine.emailToken },
      { smsToken: contact, emailToken: mine.emailToken },
      { smsToken: own.smsToken, emailToken: mine.emailToken },
      { smsToken: mine.smsToken, emailToken: contactEmail },
      { smsToken: mine.smsToken, emailToken: own.emailToken },
      { smsToken: mine.emailToken, emailToken: mine.smsToken },
    ];
    for (const proof of proofs) {
      expectCode(await save(c, a.cookie, DE, B1(proof)), 422, 'verification_invalid');
    }
    await check();
    const otp = w.otpService();
    for (const [purpose, channel, recipient, token] of [
      ['password_reset', 'sms', E1.mobile, reset],
      ['contact_change', 'sms', E1.mobile, contact],
      ['contact_change', 'email', E1.email, contactEmail],
      ['application_edit', 'sms', E3.mobile, own.smsToken],
      ['application_edit', 'email', E3.email, own.emailToken],
      ['application_edit', 'sms', E1.mobile, mine.smsToken],
      ['application_edit', 'email', E1.email, mine.emailToken],
    ] as const) {
      expect(
        await otp.checkVerification({ purpose, channel, recipient, token }),
        `${purpose} ${channel}`,
      ).toBe(true);
    }
  });

  it('TC-R1-122-15 the edit names the limit of the day, and sends no code', async () => {
    const w = world();
    w.configure({ OTP_RECIPIENT_DAY_LIMIT: '1' });
    await editDrive(w, DE);
    const c = await w.c();
    const a = await inWindow(w, c);
    await requestCode(w, c, a, DE);
    await moveTo(w, c, a, plus(E_MID, 61));
    const refused = await eo(c, a.cookie, DE);
    expectCode(refused, 429, 'daily_limit_reached');
    expectPlainError(refused);
    // E_MID is 12:00 in India: 12 hours to the next Indian day.
    expect(refused.headers['retry-after']).toBe(String(12 * 3600 - 61));
    expect(await editSmsJobs(w)).toHaveLength(1);
    expect(await editEmailJobs(w)).toHaveLength(1);
  });

  it('TC-R1-22-34 the limits of R1-05: resend 60 s, 5 an hour, for the SMS and the e-mail; a wrong edit OTP does not lock the log-in', async () => {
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
    expect(await editEmailJobs(w)).toHaveLength(1);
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
    expect(await editEmailJobs(w)).toHaveLength(5);
    // (c) 5 wrong codes of each channel, then the log-in.
    const last = (await editSmsJobs(w)).at(-1)?.code ?? '';
    const lastEmail = (await editEmailJobs(w)).at(-1)?.code ?? '';
    for (let n = 0; n < 5; n += 1) {
      expectCode(await eov(c, a.cookie, DE, wrongOf(last)), 422, 'otp_invalid');
      expectCode(
        await eov(c, a.cookie, DE, wrongOf(lastEmail), { channel: 'email' }),
        422,
        'otp_invalid',
      );
    }
    const keys = candidateKeys(w, `account:${a.id}`, IPA);
    expect(await w.redis.hget(keys.account, 'count')).toBeNull();
    expect(await w.redis.hget(keys.pair, 'delayedUntil')).toBeNull();
    a.cookie = await w.login(c, a.mobile, a.password);
    expect(a.cookie.length).toBeGreaterThan(0);
  });

  it('TC-R1-22-35 no fixed code: 000000 and 666666 give 422; no answer holds an issued code', async () => {
    const { w, c } = await setup();
    const a = await inWindow(w, c);
    let at = E_MID;
    const texts: string[] = [];
    const fixedCodes = ['000000', '666666'];
    const issued = async (): Promise<{ sms: string; email: string }> => {
      await moveTo(w, c, a, at);
      const res = await eo(c, a.cookie, DE);
      expect(res.status, res.text).toBe(202);
      texts.push(textOf(res));
      return {
        sms: (await editSmsJobs(w)).at(-1)?.code ?? '',
        email: (await editEmailJobs(w)).at(-1)?.code ?? '',
      };
    };
    let otp = await issued();
    while (fixedCodes.includes(otp.sms) || fixedCodes.includes(otp.email)) {
      at = plus(at, 61);
      otp = await issued();
    }
    for (const channel of ['sms', 'email'] as const) {
      for (const fixed of fixedCodes) {
        const res = await eov(c, a.cookie, DE, fixed, { channel });
        expectCode(res, 422, 'otp_invalid');
        texts.push(textOf(res));
      }
    }
    const sms = await eov(c, a.cookie, DE, otp.sms);
    const email = await eov(c, a.cookie, DE, otp.email, { channel: 'email' });
    texts.push(textOf(sms), textOf(email));
    const saved = await save(
      c,
      a.cookie,
      DE,
      B1({ smsToken: tokenOf(sms), emailToken: tokenOf(email) }),
    );
    expect(saved.status, saved.text).toBe(200);
    texts.push(textOf(saved));
    for (const text of texts) {
      expect(text).not.toContain(otp.sms);
      expect(text).not.toContain(otp.email);
    }
    // The files of the item call no Math.random.
    const dir = fileURLToPath(new URL('../src/application/', import.meta.url));
    for (const file of readdirSync(dir).filter((name) => name.startsWith('application-edit'))) {
      expect(readFileSync(join(dir, file), 'utf8'), file).not.toContain('Math.random');
    }
  });

  it('R1-22 P16 d an e-mail address in its resend time: EO 429 until both channels can send', async () => {
    const { w, c } = await setup();
    const a = await inWindow(w, c);
    // An OTP of another purpose to the e-mail address of the account (R1-06 contact change) at
    // E_MID: the resend time of R1-05 is for the recipient.
    const other = await w.otpService().requestOtp({
      purpose: 'contact_change',
      channel: 'email',
      recipient: E1.email,
      ip: '203.0.113.9',
    });
    expect(other.status).toBe('accepted');
    await moveTo(w, c, a, plus(E_MID, 20));
    const res = await eo(c, a.cookie, DE);
    expectCode(res, 429, 'too_many_requests');
    expectPlainError(res);
    // The SMS went first (its code stays valid but is not enough); the wait is the longer of the
    // wait of the e-mail (40 s) and the resend time of the new SMS (60 s).
    expect(res.headers['retry-after']).toBe('60');
    expect(await editSmsJobs(w)).toHaveLength(1);
    expect(await editEmailJobs(w)).toEqual([]);
    await moveTo(w, c, a, plus(E_MID, 80));
    const codes = await requestCodes(w, c, a, DE);
    expect(codes.email).toMatch(/^[0-9]{6}$/);
  });

  it('R1-22 P16 e an account with no e-mail address: EO, EOV and E 409 email_required; no OTP job; no write', async () => {
    const { w, c } = await setup();
    const a = await inWindow(w, c);
    const proof = await editToken(w, c, a, DE);
    // E7 of the test-case file: the e-mail address of the account is empty (a legacy account),
    // set as the database owner, so the session stays.
    await w.pg.guardOff('prb_central', async (client) => {
      await client.query("update public.candidate_account set email = '' where id = $1", [a.id]);
    });
    const sms = (await editSmsJobs(w)).length;
    const check = await unchanged(w, DE, a);
    await moveTo(w, c, a, plus(E_MID, 61));
    const otp = await eo(c, a.cookie, DE);
    expectCode(otp, 409, 'email_required');
    expectPlainError(otp);
    expect(await editSmsJobs(w)).toHaveLength(sms);
    for (const channel of ['sms', 'email'] as const) {
      expectCode(await eov(c, a.cookie, DE, '123456', { channel }), 409, 'email_required');
    }
    expectCode(await save(c, a.cookie, DE, B1(proof)), 409, 'email_required');
    await check();
  });
});
