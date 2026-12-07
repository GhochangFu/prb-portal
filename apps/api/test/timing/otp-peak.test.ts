// The OTP peak of design 5.2: 2,601 OTP rows in 1 minute. "A spike must not slow the application
// form." This file runs in the timing run of apps/api (vitest.timing.config.ts, 1 file at a time).
import { describe, expect, it } from 'vitest';
import { REQUEST, useOtpApiWorld } from '../otp-world.js';
import { atEvenRate, listen, percentile, stats, timedPost } from './timing.js';

const world = useOtpApiWorld({ postgres: true, realClock: true });

const COUNT = 2601;
const STEP_MS = 23; // 2,601 requests in 60 s
const FIRST_MOBILE = 9877000000;
const IP_COUNT = 26;
const P95_LIMIT_MS = 250;
const SENT_LIMIT_MS = 120_000;
const POLL_MS = 200;
const PINO_ERROR = 50;

describe('the OTP peak', () => {
  it('TC-R1-05-55 2,601 OTP requests in 1 minute', async ({ annotate }) => {
    const w = world();
    w.configure({ OTP_IP_LIMIT: '10000' });
    await w.startW();
    const app = await w.candidate();
    const url = await listen(app);

    const sentCount = async () =>
      w.central(async (c) => {
        const result = await c.query<{ n: number }>(
          "select count(*)::int as n from notification_log where status = 'sent'",
        );
        return result.rows[0]?.n ?? 0;
      });

    const first = Date.now();
    const answers = await atEvenRate(COUNT, STEP_MS, (i) =>
      timedPost(
        url,
        REQUEST,
        { purpose: 'registration', channel: 'sms', recipient: String(FIRST_MOBILE + i) },
        `198.51.100.${String((i % IP_COUNT) + 1)}`,
      ),
    );
    const sendSeconds = (Date.now() - first) / 1000;

    // Wait until W sent all messages, or until 120 s from the first request.
    let rows = await sentCount();
    while ((w.fs.sent.length < COUNT || rows < COUNT) && Date.now() - first < SENT_LIMIT_MS) {
      await new Promise((resolve) => setTimeout(resolve, POLL_MS));
      rows = await sentCount();
    }
    const doneSeconds = (Date.now() - first) / 1000;
    const times = answers.map((answer) => answer.ms);
    await annotate(
      JSON.stringify({ sendSeconds, doneSeconds, answerMs: stats(times), rows }),
      'timing',
    );

    expect(answers.filter((answer) => answer.status !== 202)).toEqual([]);
    expect(percentile(times, 95)).toBeLessThan(P95_LIMIT_MS);
    expect(w.fs.sent).toHaveLength(COUNT);
    expect(new Set(w.fs.sent.map((message) => message.to)).size).toBe(COUNT);
    expect(rows).toBe(COUNT);
    const apiErrors = app.logs.lines.filter(
      (line) => (JSON.parse(line) as { level: number }).level >= PINO_ERROR,
    );
    expect(apiErrors).toEqual([]);
    expect(w.workerLog.lines.filter((line) => line.level === 'error')).toEqual([]);
  });
});
