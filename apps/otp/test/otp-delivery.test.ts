// The way of an OTP from the request route through the queue to the fake adapters and to
// notification_log, with the notification worker W of @prb/notify (R1-05, item plan P3).
import { DEVICE_COOKIE } from '@prb/bot-check';
import { TransientSendError } from '@prb/notify';
import type request from 'supertest';
import { describe, expect, it } from 'vitest';
import {
  ACC,
  IPA,
  IPB,
  REQUEST,
  VERIFY,
  expectAccepted,
  expectInvalid,
  expectLimited,
  tableCounts,
  useOtpApiWorld,
} from './otp-world.js';
import type { CandidateApp, OtpApiWorld, Row } from './otp-world.js';

const world = useOtpApiWorld({ postgres: true });

const OTP_ID = '1207166005457296983';
const otpText = (code: string, end: string) =>
  `Dear User, Your OTP for mobile verification in West Bengal Police Recruitment Board is ${code} valid upto ${end}. Please do not share it with anyone. WBPRBR`;
// The code in an OTP SMS. It finds nothing in the end time.
const CODE_IN_TEXT = /\b([0-9]{6})\b/;

async function onlyJobId(w: OtpApiWorld): Promise<string> {
  const jobs = await w.jobs();
  expect(jobs).toHaveLength(1);
  return String(jobs[0]?.id);
}

async function auditOf(w: OtpApiWorld, jobId: string): Promise<{ events: Row[]; changes: Row[] }> {
  return w.central(async (c) => {
    const events = await c.query<Row>(
      "select * from audit_event where object_type = 'notification' and object_id = $1 order by id",
      [jobId],
    );
    const changes = await c.query<Row>(
      "select * from audit_change where table_name = 'notification_log' and new_row ->> 'job_id' = $1 order by id",
      [jobId],
    );
    return { events: events.rows, changes: changes.rows };
  });
}

const sms = (recipient: string, purpose = 'registration') => ({
  purpose,
  channel: 'sms',
  recipient,
});
const email = (recipient: string, purpose = 'registration') => ({
  purpose,
  channel: 'email',
  recipient,
});

function expectVerified(res: request.Response): string {
  expect(res.status).toBe(200);
  const body = res.body as { verified: unknown; verificationToken: unknown };
  expect(body.verified).toBe(true);
  return String(body.verificationToken);
}

// The highest TTL in seconds of each kind of OTP key: its life or window plus 60 s.
const TTL_MAX: [string, number][] = [
  ['otp:state:', 660],
  ['otp:token:', 660],
  ['otp:cooldown:', 120],
  ['otp:rcpt:', 3660],
  ['otp:rcpt-day:', 86460],
  ['otp:ip:', 660],
];

interface JoinedLine {
  event: unknown;
  fields: Record<string, unknown>;
}

// The log of O (JSON lines of pino) and the worker log (the recorder of W) as 1 list, and their
// text.
function joinedLog(w: OtpApiWorld, app: CandidateApp): { lines: JoinedLine[]; text: string } {
  const apiLines = app.logs.lines.map((line) => JSON.parse(line) as Record<string, unknown>);
  const workerLines = w.workerLog.lines.map((line): Record<string, unknown> => ({
    ...line.fields,
    msg: line.message,
  }));
  const lines = [...apiLines, ...workerLines].map((fields) => ({ event: fields.event, fields }));
  return { lines, text: `${app.logs.text}\n${w.workerLog.text()}` };
}

// True when the text has the code as a separate value: a run of digits or letters that contains
// the code as a part (for example a time stamp or an ID) is not the code.
function hasCode(text: string, code: string): boolean {
  const isWordChar = (ch: string | undefined) =>
    ch !== undefined &&
    ((ch >= '0' && ch <= '9') || (ch >= 'a' && ch <= 'z') || (ch >= 'A' && ch <= 'Z'));
  for (let at = text.indexOf(code); at >= 0; at = text.indexOf(code, at + 1)) {
    if (!isWordChar(text[at - 1]) && !isWordChar(text[at + code.length])) return true;
  }
  return false;
}

describe('delivery of an OTP', () => {
  it('TC-R1-05-12 an SMS OTP on the public route with no session', async () => {
    const w = world();
    await w.startW();
    const app = await w.candidate();
    const res = await app.post(REQUEST, {
      purpose: 'registration',
      channel: 'sms',
      recipient: '9876500001',
    });
    // No session cookie. The only cookie is the device cookie of the bot check (R1-06).
    expect(res.headers['set-cookie']).toEqual([
      expect.stringMatching(
        new RegExp(
          `^${DEVICE_COOKIE}=[A-Za-z0-9_-]{43}; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=31536000$`,
        ),
      ),
    ]);
    expectAccepted(res);
    await w.idle();

    expect(w.fs.sent).toHaveLength(1);
    const sent = w.fs.sent[0];
    const code = CODE_IN_TEXT.exec(sent?.text ?? '')?.[1] ?? '';
    expect(code).toMatch(/^[0-9]{6}$/);
    expect(sent).toStrictEqual({
      to: '+919876500001',
      text: otpText(code, '07/12/2026 15:40:00'),
      dltTemplateId: OTP_ID,
      header: 'WBPRBR',
      entityId: '1001000000000000001',
      unicode: false,
      registered: true,
    });
    expect(w.fe.sent).toHaveLength(0);
    expect(await w.logRows()).toHaveLength(1);
  });

  it('TC-R1-05-13 an email OTP', async () => {
    const w = world();
    await w.startW();
    const app = await w.candidate();
    expectAccepted(
      await app.post(REQUEST, {
        purpose: 'registration',
        channel: 'email',
        recipient: 'known@example.test',
      }),
    );
    await w.idle();

    expect(w.fe.sent).toHaveLength(1);
    const sent = w.fe.sent[0];
    const code = sent?.text.slice(0, 6) ?? '';
    expect(code).toMatch(/^[0-9]{6}$/);
    expect(sent).toMatchObject({
      to: 'known@example.test',
      from: 'no-reply@prb.example.test',
      subject: 'WBPRB: your OTP for registration',
    });
    const jobs = await w.jobs();
    expect(jobs.map((job) => w.codeOf(job))).toEqual([code]);
    expect(w.fs.sent).toHaveLength(0);
    const rows = await w.logRows();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      channel: 'email',
      dlt_template_id: null,
      recipient_masked: 'kn***@example.test',
      provider: 'memory',
    });
  });

  it('TC-R1-05-60 (OTP service) the log row of an SMS that the route asked for', async () => {
    const w = world();
    await w.startW();
    const app = await w.candidate();
    const res = await app.post(REQUEST, {
      purpose: 'registration',
      channel: 'sms',
      recipient: '9876500001',
    });
    expect(res.text).toBe(ACC);
    await w.idle();
    const jobId = await onlyJobId(w);
    const code = CODE_IN_TEXT.exec(w.fs.sent[0]?.text ?? '')?.[1] ?? '';

    const rows = await w.logRows();
    expect(rows).toStrictEqual([
      {
        id: expect.any(String) as unknown,
        job_id: jobId,
        purpose: 'registration',
        channel: 'sms',
        template_code: 'otp_registration_sms',
        dlt_template_id: OTP_ID,
        recipient_masked: '98******01',
        status: 'sent',
        provider: 'fake',
        provider_message_id: 'fake-sms-1',
        attempts: 1,
        error_code: null,
        queued_at: new Date('2026-12-07T10:00:00.000Z'),
        finished_at: expect.any(Date) as unknown,
        // R1-113 (owner decision D1): the text with its code, and the full recipient.
        subject: null,
        message_text: `Dear User, Your OTP for mobile verification in West Bengal Police Recruitment Board is ${code} valid upto 07/12/2026 15:40:00. Please do not share it with anyone. WBPRBR`,
        recipient: '9876500001',
        expires_at: new Date('2026-12-07T10:10:00.000Z'),
      },
    ]);
    expect(code).toMatch(/^[0-9]{6}$/);
  });

  // Owner decision O5: a message writes only its notification_log row.
  it('TC-R1-05-61 (OTP service) the send writes only its log row, with no audit row', async () => {
    const w = world();
    await w.startW();
    const app = await w.candidate();
    const before = await w.auditCounts();
    expectAccepted(
      await app.post(REQUEST, { purpose: 'registration', channel: 'sms', recipient: '9876500001' }),
    );
    await w.idle();
    const jobId = await onlyJobId(w);

    const { events, changes } = await auditOf(w, jobId);
    expect(events).toHaveLength(0);
    expect(changes).toHaveLength(0);
    expect(await w.auditCounts()).toEqual({
      event: before.event,
      change: before.change,
      log: before.log + 1,
    });
  });

  it('TC-R1-05-64 an apostrophe in the email address stays a character', async () => {
    const w = world();
    await w.startW();
    const app = await w.candidate();
    const before = await w.auditCounts();
    expectAccepted(
      await app.post(REQUEST, {
        purpose: 'registration',
        channel: 'email',
        recipient: "o'brien@example.test",
      }),
    );
    await w.idle();
    expect(w.fe.sent[0]?.to).toBe("o'brien@example.test");
    const rows = await w.logRows();
    expect(rows.at(-1)?.recipient_masked).toBe("o'***@example.test");
    const after = await w.auditCounts();
    expect(after.log).toBe(before.log + 1);
    // Owner decision O5: audit_event keeps its rows and gets no row for the message.
    expect(after.event).toBe(before.event);
  });

  it('TC-R1-05-15 the spelling variants of a recipient are 1 recipient', async () => {
    const w = world();
    await w.startW();
    const app = await w.candidate();
    expectAccepted(await app.post(REQUEST, sms('+91 98765 00001')));
    w.at(10);
    for (const form of [
      '9876500001',
      '09876500001',
      '919876500001',
      '+919876500001',
      '98765-00001',
    ]) {
      expectLimited(await app.post(REQUEST, sms(form)), 50);
    }
    w.at(0);
    expectAccepted(await app.post(REQUEST, email('Known@Example.TEST')));
    w.at(10);
    expectLimited(await app.post(REQUEST, email('known@example.test')), 50);
    await w.idle();
    expect(w.fs.sent[0]?.to).toBe('+919876500001');
    expect(w.fe.sent[0]?.to).toBe('known@example.test');

    const smsCode = w.codeOf(await w.jobOf('9876500001'));
    const emailCode = w.codeOf(await w.jobOf('known@example.test'));
    expectVerified(await app.post(VERIFY, { ...sms('09876500001'), code: smsCode }));
    expectVerified(await app.post(VERIFY, { ...email('KNOWN@example.test'), code: emailCode }));
  });

  it('TC-R1-05-39 each OTP key in Redis has a TTL', async () => {
    const w = world();
    await w.startW();
    const app = await w.candidate();

    // The steps of TC-R1-05-12 and TC-R1-05-19.
    expectAccepted(await app.post(REQUEST, sms('9876500001'), '198.51.100.1'));
    await w.idle();
    w.at(10);
    const code = w.codeOf(await w.jobOf('9876500001'));
    expectVerified(await app.post(VERIFY, { ...sms('9876500001'), code }, '198.51.100.1'));

    // The steps of TC-R1-05-29 (for 9876500002).
    for (const [i, seconds] of [0, 60, 120, 180, 240].entries()) {
      w.at(seconds);
      expectAccepted(await app.post(REQUEST, sms('9876500002'), i % 2 === 0 ? IPA : IPB));
    }
    // The own keys of the reset (R1-122).
    expectAccepted(await app.post(REQUEST, sms('9876500002', 'password_reset'), IPA));
    w.at(300);
    expectLimited(await app.post(REQUEST, sms('9876500002'), '198.51.100.2'), 3300);
    w.at(3599);
    expectLimited(await app.post(REQUEST, sms('9876500002'), '198.51.100.2'), 1);
    w.at(3600);
    expectAccepted(await app.post(REQUEST, sms('9876500002'), '198.51.100.2'));

    // The steps of TC-R1-05-30 (from 198.51.100.3; 120 requests, owner decision O12).
    w.at(0);
    for (let n = 9876510000; n < 9876510120; n += 1) {
      expectAccepted(await app.post(REQUEST, sms(String(n)), '198.51.100.3'));
    }
    expectLimited(await app.post(REQUEST, sms('9876510120'), '198.51.100.3'), 600);
    expectAccepted(await app.post(REQUEST, sms('9876510121'), '198.51.100.4'));
    w.at(600);
    expectAccepted(await app.post(REQUEST, sms('9876510122'), '198.51.100.3'));
    await w.idle();

    const keys = await w.keys('otp:*');
    for (const [prefix] of TTL_MAX) {
      expect(keys.some((key) => key.startsWith(prefix))).toBe(true);
    }
    for (const key of keys) {
      const ttl = await w.redis.ttl(key);
      const max = TTL_MAX.find(([prefix]) => key.startsWith(prefix))?.[1];
      expect({ key, known: max !== undefined, positive: ttl > 0 }).toEqual({
        key,
        known: true,
        positive: true,
      });
      expect(ttl).toBeLessThanOrEqual(max ?? 0);
    }
  });

  it('TC-R1-05-63 a request and a verify write no row in PostgreSQL', async () => {
    const w = world();
    const app = await w.candidate();
    const before = await tableCounts(w);
    expect(Object.keys(before)).toContain('notification_log');
    expect(Object.keys(before)).toContain('audit_event');
    expectAccepted(await app.post(REQUEST, sms('9876500001')));
    w.at(10);
    expect((await app.post(REQUEST, sms('9876500001'))).status).toBe(429);
    expectAccepted(await app.post(REQUEST, sms('9876500002', 'password_reset')));
    const code = w.codeOf(await w.jobOf('9876500001'));
    const wrong = code === '000000' ? '000001' : '000000';
    expectInvalid(await app.post(VERIFY, { ...sms('9876500001'), code: wrong }));
    expectVerified(await app.post(VERIFY, { ...sms('9876500001'), code }));
    expect(await tableCounts(w)).toEqual(before);
  });

  it('TC-R1-05-65 no log line holds a code, a recipient, a token or a key', async () => {
    const w = world();
    w.configure({ NOTIFY_BACKOFF_MS: '100' });
    w.fs.failNext(1, () => new TransientSendError());
    await w.startW();
    const app = await w.candidate({ logLevel: 'debug' });

    expectAccepted(await app.post(REQUEST, sms('9876500001'), IPA));
    const code = w.codeOf(await w.jobOf('9876500001'));
    w.at(10);
    expectLimited(await app.post(REQUEST, sms('9876500001'), IPA), 50);
    const wrong = code === '000001' ? '000002' : '000001';
    expectInvalid(await app.post(VERIFY, { ...sms('9876500001'), code: wrong }, IPA));
    await w.idle();
    const token = expectVerified(await app.post(VERIFY, { ...sms('9876500001'), code }, IPA));
    expectAccepted(await app.post(REQUEST, email('unknown@example.test', 'password_reset'), IPA));

    const { lines, text } = joinedLog(w, app);
    const find = (event: string, fields: Record<string, unknown> = {}) =>
      lines.filter(
        (line) =>
          line.event === event &&
          Object.entries(fields).every(([key, value]) => line.fields[key] === value),
      );
    const first = find('otp_request', {
      result: 'accepted',
      recipientMasked: '98******01',
      ip: '203.0.113.7',
    });
    expect(first).toHaveLength(1);
    expect(find('otp_request', { result: 'limited' })).toHaveLength(1);
    expect(find('otp_verify', { result: 'invalid' })).toHaveLength(1);
    expect(find('notification_retry')).toHaveLength(1);
    expect(find('notification_sent')).toHaveLength(1);
    expect(find('otp_verify', { result: 'verified' })).toHaveLength(1);
    const unknown = find('otp_request', { recipientMasked: 'un***@example.test' });
    expect(unknown).toHaveLength(1);
    expect(Object.keys(unknown[0]?.fields ?? {}).sort()).toEqual(
      Object.keys(first[0]?.fields ?? {}).sort(),
    );

    expect(code).toMatch(/^[0-9]{6}$/);
    expect(hasCode(text, code)).toBe(false);
    for (const secret of [
      '9876500001',
      'known@example.test',
      'unknown@example.test',
      token,
      w.env.OTP_HMAC_KEY,
      w.env.NOTIFY_JOB_KEY,
      ' is your OTP for',
      'Your OTP for mobile verification',
      'valid upto',
    ]) {
      expect(text.includes(secret)).toBe(false);
    }
  });

  it('TC-R1-113-23 the row has the text and the recipient, and no answer, log line or audit row has them', async () => {
    const w = world();
    await w.startW();
    const app = await w.candidate({ logLevel: 'debug' });
    const targets = [sms('9876500001'), email('known@example.test')];
    const answers: request.Response[] = [];
    const codes: string[] = [];
    for (const target of targets) {
      const accepted = await app.post(REQUEST, target);
      expectAccepted(accepted);
      expect(Object.keys(accepted.body as object).sort()).toEqual([
        'expiresInSeconds',
        'resendAfterSeconds',
        'status',
      ]);
      const code = w.codeOf(await w.jobOf(target.recipient));
      const bad = await app.post(VERIFY, {
        ...target,
        code: code === '000000' ? '000001' : '000000',
      });
      expectInvalid(bad);
      await w.idle();
      const verified = await app.post(VERIFY, { ...target, code });
      expectVerified(verified);
      answers.push(accepted, bad, verified);
      codes.push(code);
    }

    const rows = await w.logRows();
    expect(rows).toHaveLength(2);
    for (const [index, target] of targets.entries()) {
      const row = rows.find((r) => r.recipient === target.recipient);
      expect(hasCode(String(row?.message_text), codes[index] ?? 'x')).toBe(true);
    }
    const audit = await w.central(async (c) => {
      const events = await c.query<Row>('select * from audit_event');
      const changes = await c.query<Row>('select * from audit_change');
      return JSON.stringify([events.rows, changes.rows]);
    });
    const places = [
      joinedLog(w, app).text,
      audit,
      ...answers.flatMap((res) => [res.text, JSON.stringify(res.headers)]),
    ];
    for (const place of places) {
      for (const code of codes) expect(hasCode(place, code)).toBe(false);
      for (const secret of [
        '9876500001',
        'known@example.test',
        'is your OTP for',
        'Your OTP for mobile verification',
      ]) {
        expect(place.includes(secret)).toBe(false);
      }
    }
  });

  it.each([
    ['300', 5, '07/12/2026 15:35:00'],
    ['600', 10, '07/12/2026 15:40:00'],
  ] as const)(
    'TC-R1-06-123 with OTP_TTL_SECONDS=%s the e-mail says %i minutes and the SMS the end time %s',
    async (ttl, minutes, end) => {
      const w = world();
      w.configure({ OTP_TTL_SECONDS: ttl });
      await w.startW();
      const app = await w.candidate();
      const accepted = `{"status":"accepted","expiresInSeconds":${ttl},"resendAfterSeconds":60}`;
      expectAccepted(await app.post(REQUEST, sms('9876500003')), accepted);
      expectAccepted(await app.post(REQUEST, email('m9876500003@example.test')), accepted);
      await w.idle();
      const valid = `It is valid for ${String(minutes)} minutes.`;
      const code = CODE_IN_TEXT.exec(w.fs.sent[0]?.text ?? '')?.[1] ?? '';
      expect(w.fs.sent.map((m) => m.text)).toEqual([otpText(code, end)]);
      expect(w.fe.sent.map((m) => m.text.slice(6))).toEqual([
        ` is your OTP for WBPRB registration. ${valid} Do not share it with anyone.`,
      ]);
    },
  );
});
