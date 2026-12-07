// The way of an OTP from the request route through the queue to the fake adapters and to
// notification_log, with the notification worker W of @prb/notify (R1-05, item plan P3).
import { describe, expect, it } from 'vitest';
import { ACC, REQUEST, expectAccepted, useOtpApiWorld } from './otp-world.js';
import type { OtpApiWorld, Row } from './otp-world.js';

const world = useOtpApiWorld({ postgres: true });

const SMS_TEXT =
  ' is your OTP for WBPRB registration. It is valid for 5 minutes. Do not share it with anyone. - WBPRB';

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
    expect(res.headers['set-cookie']).toBeUndefined();
    expectAccepted(res);
    await w.idle();

    expect(w.fs.sent).toHaveLength(1);
    const sent = w.fs.sent[0];
    const code = sent?.text.slice(0, 6) ?? '';
    expect(code).toMatch(/^[0-9]{6}$/);
    expect(sent).toStrictEqual({
      to: '+919876500001',
      text: `${code}${SMS_TEXT}`,
      dltTemplateId: '1007000000000000011',
      header: 'WBPRBT',
      entityId: '1001000000000000001',
      unicode: false,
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

  it('TC-R1-05-60 (API) the log row of an SMS that the route asked for', async () => {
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
    const code = w.fs.sent[0]?.text.slice(0, 6) ?? '';

    const rows = await w.logRows();
    expect(rows).toStrictEqual([
      {
        id: expect.any(String) as unknown,
        job_id: jobId,
        purpose: 'registration',
        channel: 'sms',
        template_code: 'otp_registration_sms',
        dlt_template_id: '1007000000000000011',
        recipient_masked: '98******01',
        status: 'sent',
        provider: 'fake',
        provider_message_id: 'fake-sms-1',
        attempts: 1,
        error_code: null,
        queued_at: new Date('2026-12-07T10:00:00.000Z'),
        finished_at: expect.any(Date) as unknown,
      },
    ]);
    const text = JSON.stringify(rows);
    expect(code).toMatch(/^[0-9]{6}$/);
    expect(text.includes(code)).toBe(false);
    expect(text.includes('9876500001')).toBe(false);
  });

  it('TC-R1-05-61 (API) the insert of the log row is audited', async () => {
    const w = world();
    await w.startW();
    const app = await w.candidate();
    const before = await w.auditCounts();
    expectAccepted(
      await app.post(REQUEST, { purpose: 'registration', channel: 'sms', recipient: '9876500001' }),
    );
    await w.idle();
    const jobId = await onlyJobId(w);
    const code = w.fs.sent[0]?.text.slice(0, 6) ?? '';

    const { events, changes } = await auditOf(w, jobId);
    expect(events).toHaveLength(1);
    expect(changes).toHaveLength(1);
    const event = events[0] ?? {};
    const change = changes[0] ?? {};
    expect(event).toMatchObject({
      actor_id: 'notification-send',
      actor_role: 'system',
      action: 'notification.send',
      object_type: 'notification',
      object_id: jobId,
      ip: null,
    });
    expect(change).toMatchObject({
      table_name: 'notification_log',
      operation: 'INSERT',
      db_user: 'prb_app',
      txid: event.txid,
    });
    const after = await w.auditCounts();
    expect(after).toEqual({
      event: before.event + 1,
      change: before.change + 1,
      log: before.log + 1,
    });
    const text = JSON.stringify([event, change]);
    expect(code).toMatch(/^[0-9]{6}$/);
    expect(text.includes(code)).toBe(false);
    expect(text.includes('9876500001')).toBe(false);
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
    expect(after.event).toBe(before.event + 1);
  });
});
