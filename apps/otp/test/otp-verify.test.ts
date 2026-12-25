// The verify route POST /candidate/v1/otp/verify (R1-05): one-time tokens, the limit on tries, the
// verify limit for each IP address and no fixed code. "The code" is variables.code of the job of
// the queue (item plan P6). The wrong codes are literals; freshOtp() asks again when the real code
// is equal to one of them.
import { describe, expect, it } from 'vitest';
import type request from 'supertest';
import { loadOtpConfig } from '@prb/notify';
import { accountTestEnv } from '@prb/testing';
import { loadOtpAppConfig } from '../src/config.js';
import {
  IPA,
  IPB,
  KEYRE,
  REQUEST,
  VERIFY,
  expectAccepted,
  expectError,
  expectInvalid,
  expectLimited,
  useOtpApiWorld,
} from './otp-world.js';
import type { OtpApiWorld } from './otp-world.js';

const world = useOtpApiWorld();

const TOKEN = /^[A-Za-z0-9_-]{43}$/;

const sms = (recipient: string) => ({ purpose: 'registration', channel: 'sms', recipient });
const verifyBody = (recipient: string, code: unknown) => ({ ...sms(recipient), code });

// The 15 keys of OtpConfig.
const OTP_CONFIG_KEYS = [
  'attempts',
  'backoffMs',
  'ipLimit',
  'ipWindowSeconds',
  'notifyJobKey',
  'otpHmacKey',
  'otpMaxTries',
  'otpTtlSeconds',
  'recipientDayLimit',
  'recipientLimit',
  'recipientWindowSeconds',
  'resendCooldownSeconds',
  'verificationTtlSeconds',
  'verifyIpLimit',
  'verifyIpWindowSeconds',
];

// A 200 answer with exactly the keys verified and verificationToken. Returns the token.
function expectVerified(res: request.Response): string {
  expect(res.status).toBe(200);
  const body = res.body as { verified: unknown; verificationToken: unknown };
  expect(Object.keys(body)).toEqual(['verified', 'verificationToken']);
  expect(body.verified).toBe(true);
  expect(body.verificationToken).toMatch(TOKEN);
  return String(body.verificationToken);
}

async function triesOf(w: OtpApiWorld, mobile: string): Promise<string | null> {
  return w.redis.hget(w.stateKey('registration', 'sms', mobile), 'tries');
}

// The text of each body and each header value of an answer.
function answerTexts(res: request.Response): string[] {
  return [res.text, ...Object.values(res.headers as Record<string, string | string[]>).flat()];
}

// The code with each digit in another script of digits (for example U+09E6 for Bengali 0).
function digitsFrom(zero: number, code: string): string {
  return Array.from(code, (digit) => String.fromCharCode(zero + Number(digit))).join('');
}

const BENGALI_ZERO = 0x09e6;
const FULL_WIDTH_ZERO = 0xff10;

// The 10 bad codes of TC-R1-05-25. undefined: no key code.
const BAD_CODES: [string, (code: string) => unknown][] = [
  ['the first 5 digits', (c) => c.slice(0, 5)],
  ['the code with 0 added', (c) => `${c}0`],
  ['an empty text', () => ''],
  ['the code after a space', (c) => ` ${c}`],
  ['the code with a space in the middle', (c) => `${c.slice(0, 3)} ${c.slice(3)}`],
  ['the code in Bengali digits', (c) => digitsFrom(BENGALI_ZERO, c)],
  ['the code in full-width digits', (c) => digitsFrom(FULL_WIDTH_ZERO, c)],
  ['the code as a JSON number', (c) => Number(c)],
  ['null', () => null],
  ['no key code', () => undefined],
];

describe('POST /candidate/v1/otp/verify', () => {
  it('TC-R1-05-11 no answer holds the code', async () => {
    const w = world();
    const app = await w.candidate();
    const { mobile, code, res: accepted } = await w.freshOtp(app, ['000001']);
    w.at(10);
    const answers = [
      accepted,
      await app.post(REQUEST, sms(mobile)),
      await app.post(VERIFY, verifyBody(mobile, '000001')),
      await app.post(VERIFY, verifyBody(mobile, code.slice(0, 5))),
      await app.post(VERIFY, verifyBody(mobile, code)),
    ];
    expectAccepted(answers[0] as request.Response);
    expect(answers[1]?.status).toBe(429);
    expectInvalid(answers[2] as request.Response);
    expectError(answers[3] as request.Response, 400, 'bad_request');
    expectVerified(answers[4] as request.Response);
    for (const res of answers) {
      for (const text of answerTexts(res)) expect(text).not.toContain(code);
    }
  });

  it('TC-R1-05-19 a right code gives a token and removes the OTP state', async () => {
    const w = world();
    const app = await w.candidate();
    expectAccepted(await app.post(REQUEST, sms('9876500001')));
    const code = w.codeOf(await w.jobOf('9876500001'));
    w.at(10);
    expectVerified(await app.post(VERIFY, verifyBody('9876500001', code)));
    expect(await w.redis.exists(w.stateKey('registration', 'sms', '9876500001'))).toBe(0);
    expect(await w.keys('otp:cooldown:*')).toHaveLength(1);
    expect(await w.keys('otp:rcpt:*')).toHaveLength(1);
    expect(await w.keys('otp:ip:req:*')).toHaveLength(1);
    expect((await w.keys('otp:ip:req:*'))[0]).toMatch(KEYRE);
  });

  it('TC-R1-05-20 a used code is refused', async () => {
    const w = world();
    const app = await w.candidate();
    expectAccepted(await app.post(REQUEST, sms('9876500001')));
    const code = w.codeOf(await w.jobOf('9876500001'));
    w.at(10);
    expectVerified(await app.post(VERIFY, verifyBody('9876500001', code)));
    for (let i = 0; i < 3; i += 1) {
      const res = await app.post(VERIFY, verifyBody('9876500001', code));
      expectInvalid(res);
      expect(res.text).not.toContain('verificationToken');
    }
  });

  it('TC-R1-05-21 no fixed code and no master code', async () => {
    const w = world();
    const app = await w.candidate();
    const { mobile, code } = await w.freshOtp(app, ['000000', '666666', '123456']);
    for (const wrong of ['000000', '666666', '123456']) {
      expectInvalid(await app.post(VERIFY, verifyBody(mobile, wrong)));
    }
    expect(await triesOf(w, mobile)).toBe('3');
    expectVerified(await app.post(VERIFY, verifyBody(mobile, code)));
  });

  it.each(BAD_CODES)('TC-R1-05-25 a malformed code is not a try: %s', async (_name, bad) => {
    const w = world();
    const app = await w.candidate();
    const { mobile, code } = await w.freshOtp(app, ['000001']);
    const badCode = bad(code);
    const body = badCode === undefined ? sms(mobile) : verifyBody(mobile, badCode);
    expectError(await app.post(VERIFY, body), 400, 'bad_request');
    expect(await triesOf(w, mobile)).toBe('0');
    for (let i = 0; i < 4; i += 1) {
      expectInvalid(await app.post(VERIFY, verifyBody(mobile, '000001')));
    }
    expectVerified(await app.post(VERIFY, verifyBody(mobile, code)));
  });

  it.each(['test', 'development'])(
    'TC-R1-05-26 no setting gives a fixed code (NODE_ENV=%s)',
    async (nodeEnv) => {
      const w = world();
      const env = {
        NODE_ENV: nodeEnv,
        OTP_PORT: '3100',
        REDIS_URL: w.own.url,
        OTP_DIRECTORY_DATABASE_URL: 'postgres://prb_otp_dir@127.0.0.1:1/prb_central',
        LOG_LEVEL: 'info',
        ...accountTestEnv(),
        ...w.env,
        OTP_FIXED_CODE: '000000',
        OTP_MASTER_CODE: '666666',
        OTP_BYPASS: 'true',
        MASTER_OTP: '000000',
        OTP_TEST_CODE: '123456',
      };
      const settings = loadOtpAppConfig(env);
      expect(Object.keys(settings.otp).sort()).toEqual(OTP_CONFIG_KEYS);
      expect(Object.keys(loadOtpConfig(env)).sort()).toEqual(OTP_CONFIG_KEYS);
      const app = await w.candidate({ settings });
      const { mobile, code } = await w.freshOtp(app, ['000000', '666666', '123456', '111111']);
      for (const wrong of ['000000', '666666', '123456', '111111']) {
        expectInvalid(await app.post(VERIFY, verifyBody(mobile, wrong)));
      }
      expectInvalid(await app.post(VERIFY, verifyBody('9876500003', '000000')));
      expectVerified(await app.post(VERIFY, verifyBody(mobile, code)));
    },
  );

  // Owner decision O12: the default of OTP_VERIFY_IP_LIMIT is 240.
  it('TC-R1-05-33 the verify limit for each IP address', async () => {
    const w = world();
    const app = await w.candidate();
    const mobiles = Array.from({ length: 49 }, (_, i) => String(9876520000 + i));
    for (const mobile of mobiles) expectAccepted(await app.post(REQUEST, sms(mobile), IPB));
    const codes = new Map<string, string>();
    for (const mobile of mobiles) codes.set(mobile, w.codeOf(await w.jobOf(mobile)));

    for (const mobile of mobiles.slice(0, 48)) {
      const wrong = ['000001', '000002', '000003', '000004', '000005', '000006']
        .filter((c) => c !== codes.get(mobile))
        .slice(0, 5);
      for (const c of wrong) expectInvalid(await app.post(VERIFY, verifyBody(mobile, c), IPA));
    }
    const last = '9876520048';
    const right = verifyBody(last, codes.get(last));
    expectLimited(await app.post(VERIFY, right, IPA), 600);
    expect(await triesOf(w, last)).toBe('0');
    expectVerified(await app.post(VERIFY, right, IPB));
  });

  it('TC-R1-06-02 a code is valid until second 599 and refused at second 600', async () => {
    const w = world();
    const app = await w.candidate();
    const codes = new Map<string, string>();
    for (const mobile of ['9876500003', '9876500004']) {
      expectAccepted(await app.post(REQUEST, sms(mobile), IPA));
      codes.set(mobile, w.codeOf(await w.jobOf(mobile)));
    }
    w.at(599);
    expectVerified(await app.post(VERIFY, verifyBody('9876500003', codes.get('9876500003')), IPA));
    w.at(600);
    expectInvalid(await app.post(VERIFY, verifyBody('9876500004', codes.get('9876500004')), IPA));
  });

  it('TC-R1-05-34 the limits refuse after the configured count; an expired code is refused', async () => {
    const w = world();
    w.configure({
      OTP_RECIPIENT_LIMIT: '1',
      OTP_MAX_TRIES: '1',
      OTP_TTL_SECONDS: '60',
      OTP_RESEND_COOLDOWN_SECONDS: '30',
    });
    const app = await w.candidate();

    // Part 1.
    const { mobile, code, res } = await w.freshOtp(app, ['000001']);
    expectAccepted(res, '{"status":"accepted","expiresInSeconds":60,"resendAfterSeconds":30}');
    w.at(10);
    // The cooldown (20 s) and the recipient limit (3590 s) both refuse: the longest wait (P11).
    expectLimited(await app.post(REQUEST, sms(mobile)), 3590);
    w.at(30);
    expectLimited(await app.post(REQUEST, sms(mobile)), 3570);
    expectInvalid(await app.post(VERIFY, verifyBody(mobile, '000001')));
    expect(await w.redis.exists(w.stateKey('registration', 'sms', mobile))).toBe(0);
    expectInvalid(await app.post(VERIFY, verifyBody(mobile, code)));

    // Part 2: an expired code.
    await w.redis.flushall();
    w.at(0);
    expectAccepted(
      await app.post(REQUEST, sms('9876500003')),
      '{"status":"accepted","expiresInSeconds":60,"resendAfterSeconds":30}',
    );
    const expired = w.codeOf(await w.jobOf('9876500003'));
    w.at(60);
    expectInvalid(await app.post(VERIFY, verifyBody('9876500003', expired)));
  });

  it('TC-R1-05-37 10 right verifies at the same time give 1 token', async () => {
    const w = world();
    const app = await w.candidate();
    expectAccepted(await app.post(REQUEST, sms('9876500001')));
    const code = w.codeOf(await w.jobOf('9876500001'));
    const answers = await Promise.all(
      Array.from({ length: 10 }, () => app.post(VERIFY, verifyBody('9876500001', code))),
    );
    const verified = answers.filter((res) => res.status === 200);
    expect(verified).toHaveLength(1);
    expectVerified(verified[0] as request.Response);
    const refused = answers.filter((res) => res.status !== 200);
    expect(refused).toHaveLength(9);
    for (const res of refused) expectInvalid(res);
    expect(await w.keys('otp:token:*')).toHaveLength(1);
  });
});
