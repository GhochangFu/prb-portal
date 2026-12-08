// The registration, steps 1 and 2 (R1-06, owner decision 3): the start with the name, the date of
// birth and the mobile number (OTP token), and the e-mail step (OTP token). The draft is only in
// Redis: no account and no audit row before the complete. A taken mobile number or e-mail address
// gives 409 only after its token is consumed (owner answer Q5, Review Focus 5).
import { createHmac, randomUUID } from 'node:crypto';
import type { Channel } from '@prb/notify';
import type request from 'supertest';
import { describe, expect, it } from 'vitest';
import { UUID_V4 } from './helpers.js';
import {
  IPA,
  IPC,
  P1,
  T0,
  eventsOf,
  expectError,
  expectNoSecret,
  randomToken,
  useAccountWorld,
  type AccountWorld,
  type ApiApp,
} from './account-world.js';
import { CODE_PATTERN } from './account-flows.js';
import {
  ANANYA,
  REGISTRATION_ID,
  REG_COMPLETE,
  REG_EMAIL,
  REG_START,
  accountCount,
  draftKeys,
  draftOf,
  onlyDraft,
  readyDraft,
  startDraft,
  withoutRequestId,
} from './registration-helpers.js';

const world = useAccountWorld();

const MS = 1000;

function startOf(
  app: ApiApp,
  body: Record<string, unknown>,
  options: { ip?: string } = {},
): Promise<request.Response> {
  return app.send('post', REG_START, { body, ...options });
}

function emailOf(app: ApiApp, body: Record<string, unknown>): Promise<request.Response> {
  return app.send('post', REG_EMAIL, { body });
}

function completeOf(app: ApiApp, body: Record<string, unknown>): Promise<request.Response> {
  return app.send('post', REG_COMPLETE, { body });
}

// consumeVerification of the OTP service of the world (purpose registration).
function consumes(
  w: AccountWorld,
  channel: Channel,
  recipient: string,
  token: string,
): Promise<boolean> {
  return w.otpService().consumeVerification({
    purpose: 'registration',
    channel,
    recipient,
    token,
  });
}

// A registration token of a mobile number with the request and the verify at the given times (in
// seconds after T0). The OTP service of the world sends the code; the code comes from FS.
async function smsTokenAt(
  w: AccountWorld,
  mobile: string,
  requestAt: number,
  verifyAt: number,
): Promise<string> {
  await w.startW();
  const target = { purpose: 'registration', channel: 'sms', recipient: mobile } as const;
  const before = w.fs.sent.length;
  w.at(requestAt);
  const requested = await w.otpService().requestOtp({ ...target, ip: IPC });
  expect(requested.status).toBe('accepted');
  await w.idle();
  const message = w.fs.sent
    .slice(before)
    .filter((m) => m.to === `+91${mobile}`)
    .at(-1);
  const code = CODE_PATTERN.exec(message?.text ?? '')?.[1];
  if (code === undefined) throw new Error('no OTP message for the mobile number');
  w.at(verifyAt);
  const verified = await w.otpService().verifyOtp({ ...target, code, ip: IPC });
  if (!('verified' in verified) || !verified.verified) throw new Error('no verify');
  return verified.verificationToken;
}

// The Redis keys of the OTP tokens.
async function tokenKeys(w: AccountWorld): Promise<string[]> {
  return w.keys('otp:token:*');
}

describe('the registration start and the e-mail step', () => {
  it('TC-R1-06-13 the start of a registration makes a draft and no account', async () => {
    const w = world();
    const c = await w.c();
    const t1 = await w.tok('registration', 'sms', '9876500003', { direct: true });
    const before = await w.auditCounts();

    w.at(30);
    const res = await startOf(c, { ...ANANYA, verificationToken: t1 }, { ip: IPA });
    expect(res.status).toBe(201);
    const body = res.body as { registrationId: string; expiresInSeconds: number };
    expect(Object.keys(body).sort()).toEqual(['expiresInSeconds', 'registrationId']);
    expect(body.registrationId).toMatch(REGISTRATION_ID);
    expect(body.expiresInSeconds).toBe(1800);

    // The token is consumed.
    expect(await consumes(w, 'sms', '9876500003', t1)).toBe(false);

    // 1 draft key: the keyed hash of the registrationId, never the registrationId.
    const keys = await draftKeys(w);
    expect(keys).toHaveLength(1);
    const key = keys[0] ?? '';
    expect(key).not.toContain(body.registrationId);
    expect(key).toBe(
      `reg:draft:${createHmac('sha256', w.env.SESSION_HMAC_KEY ?? '')
        .update(`registration:${body.registrationId}`)
        .digest('hex')}`,
    );
    expect(await onlyDraft(w)).toStrictEqual({
      name: 'ANANYA MONDAL',
      dateOfBirth: '2003-08-14',
      mobile: '9876500003',
      expiresAt: T0 + 30 * MS + 1800 * MS,
    });
    // The life of the key is REGISTRATION_DRAFT_TTL_SECONDS + 60 (only for the clean-up).
    const ttl = await w.redis.ttl(key);
    expect(ttl).toBeGreaterThan(1800);
    expect(ttl).toBeLessThanOrEqual(1860);

    // No account and no audit row.
    expect(await accountCount(w)).toBe(0);
    expect(await w.auditCounts()).toEqual(before);

    const lines = eventsOf(c, 'registration_started');
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatchObject({
      recipientMasked: '98******03',
      ip: IPA,
      requestId: res.headers['x-request-id'],
    });
    expect(lines[0]?.requestId).toMatch(UUID_V4);
    expectNoSecret(c.logs.text, [
      t1,
      body.registrationId,
      '9876500003',
      'ANANYA MONDAL',
      'Ananya Mondal',
      '2003-08-14',
    ]);
  });

  it('TC-R1-06-14 only a valid token of the same mobile number starts a registration', async () => {
    const w = world();
    await w.seedA1();
    const c = await w.c();
    // T1 for (a) to (e) (it is consumed in (c)), a second token of 9876500003 for (f) and T1' for
    // (g) and (h). The cooldown of the OTP request is 60 s: the requests are at T0-240, T0-120 and
    // T0. The tokens of (f) and of (g) are verified at T0.
    w.at(-240);
    const t1 = await w.tok('registration', 'sms', '9876500003', { direct: true });
    const tf = await smsTokenAt(w, '9876500003', -120, 0);
    const t1b = await smsTokenAt(w, '9876500003', 0, 0);
    w.at(0);
    const t2 = await w.tok('registration', 'email', 'x@example.test', { direct: true });
    const t3 = await w.tok('password_reset', 'sms', '9876500001', { direct: true });

    const refused: request.Response[] = [];
    const expectRefused = async (body: Record<string, unknown>): Promise<void> => {
      const res = await startOf(c, body);
      expectError(res, 422, 'verification_invalid');
      expect(await draftKeys(w)).toEqual([]);
      refused.push(res);
    };
    // (a) an e-mail token, (b) a token of another purpose, (c) T1 with another mobile number,
    // (d) a random text of the token form, (e) the first 42 characters of T1.
    await expectRefused({ ...ANANYA, verificationToken: t2 });
    await expectRefused({ ...ANANYA, verificationToken: t3 });
    await expectRefused({ ...ANANYA, mobile: '9876500004', verificationToken: t1 });
    await expectRefused({ ...ANANYA, verificationToken: randomToken() });
    await expectRefused({ ...ANANYA, verificationToken: t1.slice(0, 42) });
    // (f) a token at the end of its life (verified at T0, used at T0+600).
    w.at(600);
    await expectRefused({ ...ANANYA, verificationToken: tf });

    // (g) T1' at T0+599: 201. (h) T1' again: 422.
    w.at(599);
    const started = await startOf(c, { ...ANANYA, verificationToken: t1b });
    expect(started.status).toBe(201);
    expect(await draftKeys(w)).toHaveLength(1);
    const again = await startOf(c, { ...ANANYA, verificationToken: t1b });
    expectError(again, 422, 'verification_invalid');
    expect(await draftKeys(w)).toHaveLength(1);
    refused.push(again);

    // The bodies of (a) to (f) and (h) are the same except the request ID.
    expect(refused).toHaveLength(7);
    const first = withoutRequestId(refused[0] as request.Response);
    for (const res of refused) expect(withoutRequestId(res)).toBe(first);
    expectNoSecret(c.logs.text, [t1, t1b, tf, t2, t3]);
  });

  it('TC-R1-06-15 a taken mobile number gives 409 only after the token is consumed', async () => {
    const w = world();
    await w.seedA1();
    const c = await w.c();
    const before = await w.auditCounts();

    const t1 = await w.tok('registration', 'sms', '9876500001', { direct: true });
    const first = await startOf(c, { ...ANANYA, mobile: '9876500001', verificationToken: t1 });
    expectError(first, 409, 'account_exists');
    expect(await consumes(w, 'sms', '9876500001', t1)).toBe(false);

    // The same number in another form, with a token after the cooldown.
    w.at(60);
    const t2 = await w.tok('registration', 'sms', '+91 98765 00001', { direct: true });
    const second = await startOf(c, {
      ...ANANYA,
      mobile: '+91 98765 00001',
      verificationToken: t2,
    });
    expectError(second, 409, 'account_exists');
    expect(await consumes(w, 'sms', '9876500001', t2)).toBe(false);

    expect(await draftKeys(w)).toEqual([]);
    expect(await accountCount(w)).toBe(1);
    expect(await w.auditCounts()).toEqual(before);
    expect(eventsOf(c, 'registration_started')).toEqual([]);
  });

  it('TC-R1-06-16 the e-mail step needs the OTP token of the same address', async () => {
    const w = world();
    await w.seedA2();
    const c = await w.c();
    const r = await startDraft(w, c);
    const draft = await onlyDraft(w);
    const t4 = await w.tok('registration', 'email', 'ananya@example.test', { direct: true });
    const t5 = await w.tok('registration', 'email', 'other@example.test', { direct: true });
    const t6 = await w.tok('registration', 'sms', '9876500006', { direct: true });

    // (a) the token of another address, (b) an SMS token.
    for (const token of [t5, t6]) {
      const res = await emailOf(c, {
        registrationId: r,
        email: 'ananya@example.test',
        verificationToken: token,
      });
      expectError(res, 422, 'verification_invalid');
      expect(await onlyDraft(w)).toStrictEqual(draft);
    }

    // (c) an unknown registrationId, and an ID of another form: 422 registration_expired, and T4
    // is not consumed (no OTP token changes).
    const tokens = await tokenKeys(w);
    expect(tokens).toHaveLength(1);
    for (const registrationId of [randomToken(), 'x', `${r.slice(0, 42)}!`]) {
      const res = await emailOf(c, {
        registrationId,
        email: 'ananya@example.test',
        verificationToken: t4,
      });
      expectError(res, 422, 'registration_expired');
      expect(await tokenKeys(w)).toEqual(tokens);
    }
    expect(await onlyDraft(w)).toStrictEqual(draft);

    // (d) the normal form of the address: 204, the draft has the address, T4 is consumed.
    const res = await emailOf(c, {
      registrationId: r,
      email: 'Ananya@Example.TEST ',
      verificationToken: t4,
    });
    expect(res.status).toBe(204);
    expect(res.text).toBe('');
    expect(await onlyDraft(w)).toStrictEqual({ ...draft, email: 'ananya@example.test' });
    expect(await consumes(w, 'email', 'ananya@example.test', t4)).toBe(false);
    expect(await accountCount(w)).toBe(1);
    expectNoSecret(c.logs.text, [r, t4, t5, t6, 'ananya@example.test']);
  });

  it('TC-R1-06-22 2 starts with 1 token at the same time make 1 draft', async () => {
    const w = world();
    const c = await w.c();
    const t1 = await w.tok('registration', 'sms', '9876500003', { direct: true });
    const body = { ...ANANYA, verificationToken: t1 };
    const answers = await Promise.all([startOf(c, body), startOf(c, body)]);
    expect(answers.map((res) => res.status).sort()).toEqual([201, 422]);
    const refused = answers.find((res) => res.status === 422);
    if (refused === undefined) throw new Error('no 422 answer');
    expectError(refused, 422, 'verification_invalid');
    expect(await draftKeys(w)).toHaveLength(1);
  });

  it('TC-R1-06-28 a body with an extra key or a long value is refused', async () => {
    const w = world();
    const c = await w.c();
    const extras: Record<string, unknown> = {
      accountId: randomUUID(),
      registrationNumber: 'WBPRB26R0000001',
      role: 'admin',
      isVerified: true,
    };

    // The start route.
    const t1 = await w.tok('registration', 'sms', '9876500004', { direct: true });
    const start = { ...ANANYA, mobile: '9876500004', verificationToken: t1 };
    const startBodies: Record<string, unknown>[] = [
      ...Object.entries(extras).map(([key, value]) => ({ ...start, [key]: value })),
      { ...start, mobile: '9876500004'.padEnd(21, ' ') },
    ];
    expect(startBodies.at(-1)?.mobile).toHaveLength(21);
    for (const body of startBodies) expectError(await startOf(c, body), 400, 'bad_request');

    // The refused names of TC-R1-06-24: the answer has no part of the name.
    const names = [
      'Abcdefghij'.repeat(10) + 'K',
      '',
      '   ',
      'Ananya2',
      'Ananya\u202eMondal',
      'Ananya অনন্যা',
      "Robert'); DROP TABLE candidate_account;--",
    ];
    for (const name of names) {
      const res = await startOf(c, { ...start, name });
      expectError(res, 400, 'bad_request');
      const parts = name.split(/[\s'();-]+/).filter((part) => part.length >= 4);
      for (const part of [name.trim(), ...parts].filter((text) => text !== '')) {
        expect(res.text).not.toContain(part);
      }
    }
    // The refused dates of TC-R1-06-27 (the clock is T0, 2026-12-08 IST).
    const dates = [
      '2003-02-29',
      '1899-12-31',
      '2012-12-09',
      '2027-01-01',
      '14-08-2003',
      '২০০৩-০৮-১৪',
      '',
    ];
    for (const dateOfBirth of dates) {
      expectError(await startOf(c, { ...start, dateOfBirth }), 400, 'bad_request');
    }
    expect(await draftKeys(w)).toEqual([]);

    // The e-mail route, with a draft of another mobile number.
    const r = await startDraft(w, c);
    const draft = await onlyDraft(w);
    const t4 = await w.tok('registration', 'email', 'ananya@example.test', { direct: true });
    const email = { registrationId: r, email: 'ananya@example.test', verificationToken: t4 };
    const emailBodies: Record<string, unknown>[] = [
      ...Object.entries(extras).map(([key, value]) => ({ ...email, [key]: value })),
      { ...email, email: `${'a'.repeat(65)}@example.test` },
    ];
    for (const body of emailBodies) expectError(await emailOf(c, body), 400, 'bad_request');
    expect(await onlyDraft(w)).toStrictEqual(draft);

    // The complete route, with a draft that has the e-mail step (another address, so T4 stays).
    const ready = await readyDraft(w, c, { mobile: '9876500005' });
    const readyBefore = await draftOf(w, ready);
    expect(readyBefore?.email).toBe('m9876500005@example.test');
    const complete = { registrationId: ready, password: P1 };
    // 513 UTF-16 units. 512 units pass the body check, and the password rule refuses them.
    const tooLong = P1 + 'x'.repeat(513 - P1.length);
    expect(tooLong).toHaveLength(513);
    const completeBodies: Record<string, unknown>[] = [
      ...Object.entries(extras).map(([key, value]) => ({ ...complete, [key]: value })),
      { ...complete, password: tooLong },
    ];
    for (const body of completeBodies) expectError(await completeOf(c, body), 400, 'bad_request');
    expectError(
      await completeOf(c, { ...complete, password: tooLong.slice(0, 512) }),
      422,
      'password_too_long',
    );
    expect(await draftOf(w, ready)).toStrictEqual(readyBefore);

    // No account, and each token still consumes.
    expect(await accountCount(w)).toBe(0);
    expect(await consumes(w, 'sms', '9876500004', t1)).toBe(true);
    expect(await consumes(w, 'email', 'ananya@example.test', t4)).toBe(true);
  });
});
