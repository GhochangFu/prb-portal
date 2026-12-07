// A Redis that does not answer gives a safe error, and the route works again when Redis is back
// (R1-05, legacy problem 10).
import { describe, expect, it } from 'vitest';
import { ACC, REQUEST, expectError, useOtpApiWorld } from './otp-world.js';

const world = useOtpApiWorld();

interface LogLine {
  level: number;
  event?: string;
  errorName?: string;
  requestId?: string;
}

describe('POST /candidate/v1/otp/request without Redis', () => {
  it('TC-R1-05-17 a Redis that does not answer gives a safe error', async () => {
    const w = world();
    const app = await w.candidate();
    const { hostname, port } = new URL(w.own.url);
    await w.own.stopServer();

    const answers = [
      await app.post(REQUEST, { purpose: 'registration', channel: 'sms', recipient: '9876500001' }),
      await app.post(REQUEST, {
        purpose: 'password_reset',
        channel: 'sms',
        recipient: '9876500002',
      }),
    ];
    for (const res of answers) {
      expectError(res, 500, 'internal_error');
      for (const detail of ['stack', 'ECONN', hostname, port]) {
        expect(res.text).not.toContain(detail);
      }
    }

    const failed = app.logs.lines.filter((line) => line.includes('"otp_request_failed"'));
    expect(failed).toHaveLength(2);
    for (const [i, text] of failed.entries()) {
      const line = JSON.parse(text) as LogLine;
      expect(line.event).toBe('otp_request_failed');
      expect(line.level).toBe(50);
      expect(typeof line.errorName).toBe('string');
      expect(line.requestId).toBe(answers[i]?.headers['x-request-id']);
      expect(text).not.toContain('98765');
    }

    await w.own.startServer();
    const end = Date.now() + 15_000;
    let res = await app.post(REQUEST, {
      purpose: 'registration',
      channel: 'sms',
      recipient: '9876500003',
    });
    while (res.status === 500 && Date.now() < end) {
      await new Promise((resolve) => setTimeout(resolve, 250));
      res = await app.post(REQUEST, {
        purpose: 'registration',
        channel: 'sms',
        recipient: '9876500003',
      });
    }
    expect(res.status).toBe(202);
    expect(res.text).toBe(ACC);
  });
});
