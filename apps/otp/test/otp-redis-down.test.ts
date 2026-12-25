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
      // Without the random request ID and the time: they can have these digits by chance.
      expect(JSON.stringify({ ...line, requestId: '', time: '' })).not.toContain('98765');
    }

    await w.own.startServer();
    // Each try uses a new number. A try in the first moments after the restart can write the
    // Redis state and then fail to add its job (the queue connection is not ready yet): its
    // number then has a resend wait, and a second try for it gives 429.
    const end = Date.now() + 15_000;
    let next = 0;
    const tryRequest = () =>
      app.post(REQUEST, {
        purpose: 'registration',
        channel: 'sms',
        recipient: `98765100${String(next++).padStart(2, '0')}`,
      });
    let res = await tryRequest();
    while (res.status === 500 && Date.now() < end) {
      await new Promise((resolve) => setTimeout(resolve, 250));
      res = await tryRequest();
    }
    expect(res.status).toBe(202);
    expect(res.text).toBe(ACC);
  });
});
