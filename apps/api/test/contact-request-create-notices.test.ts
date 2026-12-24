// The messages of the create of a contact change request (R1-105): the warnings to the old values
// are in the queue before the answer, else the request is invalid; then the e-mail that tells how to
// confirm. TC-R1-105-21 checks here that a request with no warning cannot complete; the check of the
// code route is in the tests of the candidate side.
import { withAudit } from '@prb/audit';
import { ContactRequestError, completeRequest } from '@prb/contact-requests';
import type { EnqueueInput, JobPayload, Notifier } from '@prb/notify';
import { describe, expect, it } from 'vitest';
import {
  E1,
  N1,
  atSeconds,
  create,
  createBody,
  iso,
  useContactAdminWorld,
  type StaffApiApp,
} from './contact-request-admin-world.js';
import { expectError, expectNoSecret, records } from './staff-world.js';

const world = useContactAdminWorld();
const OLD_MOBILE = '9876500001';
const OLD_EMAIL = 'a1@example.test';
const WAIT_TEXT = '29 Dec 2026, 12:00 IST';
const PORTAL = 'https://portal.prb.example.test'; // PORTAL_ORIGIN of the test settings
const BENGALI = /[\u0980-\u09ff]/;

// [template code, recipient] of each job, sorted.
function targetsOf(jobs: readonly JobPayload[]): string[][] {
  return jobs.map((job) => [job.templateCode, job.recipient]).sort();
}

const WARNINGS = (mobile: string, email: string) => [
  ['contact_request_warning_email', email],
  ['contact_request_warning_sms_en', mobile],
];

// The error code of a complete of the request at the time of the clock.
async function completeError(m: StaffApiApp, id: string, now: Date): Promise<unknown> {
  const context = {
    actorId: null,
    actorRole: 'system' as const,
    action: 'test.complete',
    objectType: 'contact_request',
    objectId: id,
    ip: null,
  };
  try {
    await withAudit(m.runtime().db, context, (trx) => completeRequest(trx, id, now));
  } catch (error) {
    if (error instanceof ContactRequestError) return error.code;
    throw error;
  }
  return 'completed';
}

describe('the messages of a create', () => {
  it.each([
    ['RM', 'mobile'],
    ['RE', 'email'],
    ['RB', 'both'],
  ] as const)(
    'TC-R1-105-20 (%s) the warnings to the old values are in the queue at the answer, and the message goes only by e-mail',
    async (_name, lost) => {
      const w = world();
      const a1 = await w.candidate('A1');
      const m = await w.admin();
      const { cookie } = await w.signedIn(m, 'PA1');
      const res = await create(m, cookie, createBody(a1.id, lost));
      const jobs = await w.jobPayloads();
      expect(res.status, res.text).toBe(201);

      const message = lost === 'both' ? 'contact_request_message_wait' : 'contact_request_message';
      const expected = [
        ...WARNINGS(OLD_MOBILE, OLD_EMAIL),
        // To the present e-mail address when only the mobile number is lost, else to the new one.
        [`${message}_email`, lost === 'mobile' ? OLD_EMAIL : E1],
      ];
      expect(targetsOf(jobs)).toEqual(expected.sort());
      for (const job of jobs) {
        expect(job.templateCode).not.toMatch(/^otp_/);
        const wait = lost === 'both' ? { completableFrom: WAIT_TEXT } : {};
        expect(job.variables).toEqual(
          job.templateCode.includes('_message_') ? { portalAddress: PORTAL, ...wait } : {},
        );
      }
      const warnings = jobs.filter((job) => job.templateCode.includes('_warning_'));
      expect(warnings.map((job) => job.purpose)).toEqual(
        warnings.map(() => 'contact_request_warning'),
      );
      expectNoSecret(JSON.stringify(warnings), [N1, E1]);
    },
  );

  it('TC-R1-105-21 a warning that is not in the queue makes the request invalid, and the next create works', async () => {
    const w = world();
    const a1 = await w.candidate('A1');
    let refuse = 1;
    const notifier = (inner: Notifier): Notifier => ({
      enqueue(input: EnqueueInput) {
        if (input.templateCode === 'contact_request_warning_email' && refuse > 0) {
          refuse -= 1;
          return Promise.reject(new Error(`queue refused ${input.recipient}`));
        }
        return inner.enqueue(input);
      },
    });
    const m = await w.admin({ notifier });
    const { seeded, cookie } = await w.signedIn(m, 'PA1');
    const body = createBody(a1.id, 'both');
    expectError(await create(m, cookie, body), 503, 'notice_failed');
    const [row] = await w.requests();
    expect(row).toMatchObject({
      state: 'invalid',
      end_reason: 'notice_failed',
      warned_at: null,
      completable_from: null,
    });
    expect(await w.auditEvents('contact_request.invalidate')).toHaveLength(1);
    const lines = records(m).filter((r) => r.event === 'contact_request_notice_failed');
    expect(lines).toHaveLength(1);
    expectNoSecret(m.logs.lines.join('\n'), [OLD_MOBILE, OLD_EMAIL, N1, E1]);
    // No message to the new values goes out.
    expect(JSON.stringify(await w.jobPayloads())).not.toContain(E1);

    atSeconds(w, 86400);
    expect(await completeError(m, String(row?.id), w.now())).toBe('not_open');
    const second = await create(m, await w.again(m, seeded), body);
    expect(second.status, second.text).toBe(201);
    expect((second.body as { completableFrom: string }).completableFrom).toBe(iso(2 * 86400));
  });

  it('TC-R1-105-21 (replace) a failed warning of the new request leaves no open request', async () => {
    const w = world();
    const a1 = await w.candidate('A1');
    let refuse = false;
    const notifier = (inner: Notifier): Notifier => ({
      enqueue: (input: EnqueueInput) =>
        refuse ? Promise.reject(new Error('queue refused')) : inner.enqueue(input),
    });
    const m = await w.admin({ notifier });
    const { cookie } = await w.signedIn(m, 'PA1');
    const body = createBody(a1.id, 'both');
    const first = await create(m, cookie, body);
    expect(first.status, first.text).toBe(201);
    const [open] = await w.requests();
    refuse = true;
    atSeconds(w, 60);
    const res = await create(m, cookie, { ...body, replaces: String(open?.id) });
    expectError(res, 503, 'notice_failed');
    // The replace is done before the warnings, so the earlier request stays ended.
    const rows = await w.requests();
    expect(rows.map((r) => [r.state, r.end_reason])).toEqual([
      ['invalid', 'replaced'],
      ['invalid', 'notice_failed'],
    ]);
  });

  it('TC-R1-105-21 a stop before the warnings leaves a request that cannot complete', async () => {
    const w = world();
    const a1 = await w.candidate('A1');
    // The first warning never comes into the queue: as a stop after the commit of the request.
    let reached: () => void = () => undefined;
    let stop: (error: Error) => void = () => undefined;
    const stopped = new Promise<void>((resolve) => {
      reached = resolve;
    });
    const m = await w.admin({
      notifier: () => ({
        enqueue: () =>
          new Promise((_resolve, reject) => {
            stop = reject;
            reached();
          }),
      }),
    });
    const { seeded, cookie } = await w.signedIn(m, 'PA1');
    const body = createBody(a1.id, 'both');
    const first = create(m, cookie, body).then((res) => res);
    await stopped;
    const [row] = await w.requests();
    expect(row).toMatchObject({ state: 'waiting', warned_at: null, completable_from: null });
    const id = String(row?.id);
    atSeconds(w, 86400);
    expect(await completeError(m, id, w.now())).toBe('not_warned');

    // Another process with a queue that works: the new request replaces the old one.
    const other = await w.admin();
    const again = await w.again(other, seeded);
    expectError(await create(other, again, body), 409, 'request_open');
    const second = await create(other, again, { ...body, replaces: id });
    expect(second.status, second.text).toBe(201);
    expect((second.body as { completableFrom: string }).completableFrom).toBe(iso(2 * 86400));
    // The end of the first call changes nothing: its request is not open.
    stop(new Error('stopped'));
    expectError(await first, 503, 'notice_failed');
    const rows = await w.requests();
    expect(rows.map((r) => [r.state, r.end_reason])).toEqual([
      ['invalid', 'replaced'],
      ['waiting', null],
    ]);
  });

  it('TC-R1-105-22 an account with an empty e-mail address can only lose both values', async () => {
    const w = world();
    const a4 = await w.candidate('A4');
    const m = await w.admin();
    const { cookie } = await w.signedIn(m, 'PA1');
    expectError(await create(m, cookie, createBody(a4.id, 'mobile')), 409, 'email_required');
    expect(await w.requests()).toEqual([]);
    expect(await w.jobPayloads()).toEqual([]);

    const res = await create(m, cookie, createBody(a4.id, 'both'));
    expect(res.status, res.text).toBe(201);
    expect((res.body as { completableFrom: string }).completableFrom).toBe(iso(86400));
    const jobs = await w.jobPayloads();
    expect(targetsOf(jobs.filter((job) => job.templateCode.includes('_warning_')))).toEqual([
      ['contact_request_warning_sms_en', a4.mobile],
    ]);
    expect(jobs.filter((job) => job.recipient === '')).toEqual([]);
  });

  it('TC-R1-105-23 the worker sends each message 1 time in English only, and the log has the masked and the full recipients', async () => {
    const w = world();
    const a3 = await w.candidate('A3');
    const m = await w.admin();
    const { cookie } = await w.signedIn(m, 'PA1');
    const res = await create(m, cookie, createBody(a3.id, 'both'));
    expect(res.status, res.text).toBe(201);
    await w.startW();
    await w.idle();

    const sms = (mobile: string) =>
      w.fs.sent.filter((sent) => sent.to === `+91${mobile}`).map((s) => s.text);
    const mails = (to: string) => w.fe.sent.filter((sent) => sent.to === to).map((s) => s.text);
    expect(sms(a3.mobile)).toHaveLength(1);
    expect(mails('a3@example.test')).toHaveLength(1);
    // The message to the candidate goes only by e-mail, with the portal address.
    expect(sms(N1)).toEqual([]);
    const messages = mails(E1);
    expect(messages).toHaveLength(1);
    for (const text of messages) {
      expect(text).toContain(WAIT_TEXT);
      expect(text).toContain(PORTAL);
    }
    for (const { text } of w.fs.sent) expect(text).not.toContain(PORTAL);
    expect(w.fs.sent).toHaveLength(1);
    expect(w.fe.sent).toHaveLength(2);
    for (const { text } of [...w.fs.sent, ...w.fe.sent]) expect(text).not.toMatch(BENGALI);

    const log = await w.central(
      async (c) =>
        (
          await c.query<{ recipient_masked: string; recipient: string; message_text: string }>(
            "select * from public.notification_log where template_code like 'contact_request_%'",
          )
        ).rows,
    );
    expect(log).toHaveLength(3);
    for (const row of log) expect(row.recipient_masked).toContain('*');
    // R1-113: the row has the full recipient; its text and its mask have no contact value.
    expect(log.map((row) => row.recipient).sort()).toEqual(
      [a3.mobile, 'a3@example.test', E1].sort(),
    );
    const others = log.map((row) => ({ ...row, recipient: undefined }));
    expectNoSecret(JSON.stringify(others), [a3.mobile, 'a3@example.test', N1, E1]);
  });
});
