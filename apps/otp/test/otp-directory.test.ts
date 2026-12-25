// The real recipient directory of the OTP service (R1-06, R1-05 O16, owner answer Q2): the login
// prb_otp_dir reads only candidate_has_mobile(text). The answer does not show whether an account
// exists (Review Focus 5).
import type request from 'supertest';
import { describe, expect, it } from 'vitest';
import { loadOtpAppConfig } from '../src/config.js';
import { ACC, REQUEST, T0_R106, expectAccepted, expectError, useOtpApiWorld } from './otp-world.js';
import type { OtpApiWorld } from './otp-world.js';

const world = useOtpApiWorld({ postgres: true, t0: T0_R106 });

// A1 of the test-case file. The other numbers of the tests have no account.
const A1 = {
  name: 'ANANYA MONDAL',
  dateOfBirth: '2003-08-14',
  mobile: '9876500001',
  email: 'ananya@example.test',
};

// Seeds A1 one time for the test file.
async function withA1(w: OtpApiWorld): Promise<void> {
  const found = await w.central(async (c) => {
    const result = await c.query('select 1 from candidate_account where mobile = $1', [A1.mobile]);
    return result.rows.length > 0;
  });
  if (!found) await w.seed(A1);
}

const otpBody = (purpose: string, channel: string, recipient: string) => ({
  purpose,
  channel,
  recipient,
});

function headerNames(res: request.Response): string[] {
  return Object.keys(res.headers).sort();
}

describe('the real recipient directory', () => {
  it('TC-R1-06-12 the OTP request for a taken value gives the same answer', async () => {
    const w = world();
    await withA1(w);
    await w.startW();
    const app = await w.candidate({ directory: 'real' });
    const answers = [
      await app.post(REQUEST, otpBody('registration', 'sms', '9876500001')),
      await app.post(REQUEST, otpBody('registration', 'sms', '9876500003')),
    ];
    w.at(60);
    answers.push(
      await app.post(REQUEST, otpBody('registration', 'email', 'ananya@example.test')),
      await app.post(REQUEST, otpBody('registration', 'email', 'free@example.test')),
    );
    const names = headerNames(answers[0] as request.Response);
    // Each answer without a device cookie sets a new one: the same header names.
    expect(names).toContain('set-cookie');
    for (const res of answers) {
      expect({ status: res.status, text: res.text }).toEqual({ status: 202, text: ACC });
      expect(headerNames(res)).toEqual(names);
    }
    await w.idle();
    expect(w.fs.sent.map((message) => message.to).sort()).toEqual([
      '+919876500001',
      '+919876500003',
    ]);
    expect(w.fe.sent.map((message) => message.to).sort()).toEqual([
      'ananya@example.test',
      'free@example.test',
    ]);
  });

  // This test stops the PostgreSQL of the file: it is the last test of the file.
  it('TC-R1-06-68 the real directory decides the password reset, and a lost database gives 500', async () => {
    const w = world();
    await withA1(w);
    await w.startW();
    const settings = loadOtpAppConfig({
      NODE_ENV: 'test',
      OTP_PORT: '3100',
      REDIS_URL: w.own.url,
      OTP_DIRECTORY_DATABASE_URL: w.otpDirUrl(),
      LOG_LEVEL: 'info',
      ...w.env,
    });
    const app = await w.candidate({ settings, directory: 'real' });
    const known = await app.post(REQUEST, otpBody('password_reset', 'sms', '9876500001'));
    const unknown = await app.post(REQUEST, otpBody('password_reset', 'sms', '9876500003'));
    expectAccepted(known);
    expectAccepted(unknown);
    await w.idle();
    expect(w.fs.sent.map((message) => message.to)).toEqual(['+919876500001']);
    const jobs = (await w.jobs()).length;

    await w.stopPostgres();
    const lost = await app.post(REQUEST, otpBody('password_reset', 'sms', '9876500002'));
    expectError(lost, 500, 'internal_error');
    expect(await w.redis.exists(w.stateKey('password_reset', 'sms', '9876500002'))).toBe(0);
    expect(await w.jobs()).toHaveLength(jobs);
    const failed = app.logs.lines.filter((line) => line.includes('"otp_request_failed"'));
    expect(failed).toHaveLength(1);
    const { requestId, time, ...line } = JSON.parse(failed[0] ?? '{}') as Record<string, unknown>;
    expect(requestId).toBe(lost.headers['x-request-id']);
    expect(time).toBeDefined();
    // Without the random request ID and the time: they can have these digits by chance.
    expect(JSON.stringify(line)).not.toContain('98765');
    expect(failed[0]).not.toContain('recipient');
  });
});
