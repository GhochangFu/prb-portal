// The public step "complete" of a contact change request (R1-105): POST
// /candidate/v1/contact-request/complete. The 2 right codes change the lost values in 1
// transaction, end all sessions and all trusted devices, and send the notices. The wait of 24
// hours and the end after 72 hours come from the clock of the service.
import { withAudit } from '@prb/audit';
import { completeRequest, type Lost } from '@prb/contact-requests';
import { createPairedCodeService, loadOtpConfig, pairAccountKey } from '@prb/notify';
import request from 'supertest';
import { describe, expect, it, vi } from 'vitest';
import {
  ACC,
  ACCOUNT,
  IPA,
  ORIGIN,
  P1,
  P2,
  UA,
  eventsOf,
  expectError,
  expectNoSecret,
  sessionKeys,
  type AccountWorld,
  type ApiApp,
} from './account-world.js';
import {
  A1,
  CODES,
  DAY,
  E1,
  LIFE,
  N1,
  PERSON_1,
  PERSON_2,
  appDb,
  at,
  clockOf,
  codeJobs,
  contactOf,
  expectInvalid,
  expectNoNewCodes,
  openFor,
  otherJobs,
  pairKeyOf,
  postCodes,
  postComplete,
  requestState,
  seedA1,
  seedBoth,
  seedContext,
  sendCodes,
  tables,
  useContactRequestWorld,
} from './contact-request-world.js';
import { runtimeOf } from './login-lock-world.js';
import { jar, lock, loginOn, sendOn, type Jar } from './login-trust-world.js';

const world = useContactRequestWorld();

const CHANGE = 'account.contact_change';
const CODE_DLT_ID = '1207166005457296983';
const WAITING = { state: 'waiting', endReason: null };
const COMPLETED = { state: 'completed', endReason: null };

interface Kind {
  lost: Lost;
  wait: number; // the first second of a completion
  mobile: string; // the value after the change
  email: string;
}
const KINDS: Kind[] = [
  { lost: 'mobile', wait: 0, mobile: N1, email: A1.email },
  { lost: 'email', wait: 0, mobile: A1.mobile, email: E1 },
  { lost: 'both', wait: DAY, mobile: N1, email: E1 },
];

async function expectOldValues(w: AccountWorld, id: string): Promise<void> {
  expect(await contactOf(w, id)).toMatchObject({ mobile: A1.mobile, email: A1.email });
}

describe('the completion of a contact change request', () => {
  it.each(KINDS)(
    'TC-R1-105-31 the 2 codes go to the values that are not lost and change the account ($lost)',
    async ({ lost, wait, mobile, email }) => {
      const w = world();
      const a1 = await seedA1(w);
      const made = await openFor(w, a1, lost);
      await w.startW();
      const c = await w.c();
      at(w, wait);

      const res = await postCodes(c, PERSON_1);
      expect(res.status).toBe(202);
      expect(res.text).toBe(ACC);
      await vi.waitFor(async () => {
        expect(await codeJobs(w)).toHaveLength(2);
      });
      await w.idle();
      expect(w.fs.sent.map((m) => [m.to, m.dltTemplateId])).toEqual([
        [`+91${mobile}`, CODE_DLT_ID],
      ]);
      const payloads = await w.jobPayloads();
      expect(payloads.filter((p) => p.channel === 'sms').map((p) => p.templateCode)).toEqual([
        'otp_contact_request_sms',
      ]);
      expect(w.fe.sent.map((m) => m.to)).toEqual([email]);
      const codeIn = (text: string | undefined): string => {
        const code = /\b([0-9]{6})\b/.exec(text ?? '')?.[1];
        if (code === undefined) throw new Error('no code');
        return code;
      };
      const pair = {
        mobileCode: codeIn(w.fs.sent[0]?.text),
        emailCode: codeIn(w.fe.sent[0]?.text),
      };

      const done = await postComplete(c, PERSON_1, pair);
      expect(done.status, done.text).toBe(204);
      expect(done.text).toBe('');
      expect(done.headers['set-cookie']).toBeUndefined();
      expect(await contactOf(w, a1.id)).toEqual({ mobile, email, updatedAt: w.now() });
      expect(await requestState(w, made.id)).toEqual(COMPLETED);

      // 1 event, with no staff actor, the masked values, the request and its staff member.
      const events = await w.auditEvents(CHANGE);
      expect(events).toHaveLength(1);
      expect(events[0]).toMatchObject({
        actor_id: null,
        actor_role: 'anonymous',
        object_type: 'candidate_account',
        object_id: a1.id,
        old_value: {
          ...(lost === 'email' ? {} : { mobile: '98XXXXX001' }),
          ...(lost === 'mobile' ? {} : { email: 'a1***@example.test' }),
        },
        new_value: {
          ...(lost === 'email' ? {} : { mobile: '98XXXXX111' }),
          ...(lost === 'mobile' ? {} : { email: 'ne***@example.test' }),
          proofKind: 'madhyamik_admit',
          requestId: made.id,
          requestedBy: made.requestedBy,
        },
      });
      expect(eventsOf(c, 'contact_request_completed')).toHaveLength(1);
      expect(eventsOf(c, 'contact_request_completed')[0]).toMatchObject({
        contactRequestId: made.id,
        accountId: a1.id,
      });
      expectNoSecret(c.logs.text, [
        ...Object.values(pair),
        N1,
        E1,
        A1.mobile,
        A1.email,
        PERSON_1.registrationNo,
        PERSON_1.dateOfBirth,
      ]);
    },
  );

  it('TC-R1-105-34 a right set of codes completes nothing before the end of the wait', async () => {
    const w = world();
    const a1 = await seedA1(w);
    const rb = await openFor(w, a1, 'both');
    const c = await w.c();

    // The test writes a right set into the state of the codes.
    at(w, DAY - 0.001);
    const config = loadOtpConfig({ ...w.env, NODE_ENV: 'test' });
    const pairs = createPairedCodeService({ redis: w.redis, config, now: () => w.now() });
    const { jobs } = await pairs.issue({
      key: rb.id,
      accountKey: pairAccountKey(config.otpHmacKey, PERSON_1.registrationNo, PERSON_1.dateOfBirth),
      target: { requestId: rb.id, mobile: N1, email: E1 },
    });
    const pair = {
      mobileCode: jobs[0]?.variables.code ?? '',
      emailCode: jobs[1]?.variables.code ?? '',
    };
    expect(await w.keys(pairKeyOf(w, rb.id))).toHaveLength(1);

    const before = await tables(w);
    const counts = await w.auditCounts();
    expectInvalid(await postComplete(c, PERSON_1, pair));
    expect(await tables(w)).toEqual(before);
    expect(await w.auditCounts()).toEqual(counts);
    expect(await otherJobs(w)).toEqual([]);

    // The database function is the last guard: a direct call is refused too.
    await expect(
      withAudit(appDb(w), seedContext(), (trx) => completeRequest(trx, rb.id, w.now())),
    ).rejects.toMatchObject({ message: 'contact_request_too_early' });
    expect(await tables(w)).toEqual(before);

    at(w, DAY);
    expect((await postComplete(c, PERSON_1, pair)).status).toBe(204);
    expect(await contactOf(w, a1.id)).toMatchObject({ mobile: N1, email: E1 });
  });

  it('TC-R1-105-35 1 lost value has no wait, and no time of the request counts', async () => {
    const w = world();
    const [a1, a2] = await seedBoth(w);
    await openFor(w, a1, 'mobile');
    await openFor(w, a2, 'both', { newMobile: '9876522222', newEmail: 'new.a2@example.test' });
    const c = await w.c();

    at(w, 1);
    const sent = await sendCodes(w, c, PERSON_1);
    expect((await postComplete(c, PERSON_1, sent)).status).toBe(204);

    // The clock of the browser has no effect.
    const late = await request(c.server)
      .post(CODES)
      .set('X-Forwarded-For', IPA)
      .set('User-Agent', UA)
      .set('Origin', ORIGIN)
      .set('Date', new Date(w.now().getTime() + 90_000_000).toUTCString())
      .send(PERSON_2);
    expect(late.status).toBe(202);
    expect(late.text).toBe(ACC);
    await expectNoNewCodes(w, 2);
    const extra = await c.send('post', CODES, {
      body: { ...PERSON_2, now: new Date(w.now().getTime() + 90_000_000).toISOString() },
    });
    expectError(extra, 400, 'bad_request');
    await expectNoNewCodes(w, 2);
  });

  it('TC-R1-105-36 a request completes until 1 ms before the end of its 72 hours (a)', async () => {
    const w = world();
    const a1 = await seedA1(w);
    await openFor(w, a1, 'mobile');
    const c = await w.c();
    at(w, LIFE - 60);
    const sent = await sendCodes(w, c, PERSON_1);
    at(w, LIFE - 0.001);
    expect((await postComplete(c, PERSON_1, sent)).status).toBe(204);
    expect(await contactOf(w, a1.id)).toMatchObject({ mobile: N1 });
  });

  it('TC-R1-105-36 at the end of the 72 hours nothing completes and no code goes out (b, c, d)', async () => {
    const w = world();
    const a1 = await seedA1(w);
    const rm = await openFor(w, a1, 'mobile');
    const c = await w.c();
    at(w, LIFE - 60);
    const sent = await sendCodes(w, c, PERSON_1);

    at(w, LIFE);
    const before = await tables(w);
    expectInvalid(await postComplete(c, PERSON_1, sent));
    expect(await tables(w)).toEqual(before);
    await expect(
      withAudit(appDb(w), seedContext(), (trx) => completeRequest(trx, rm.id, w.now())),
    ).rejects.toMatchObject({ message: 'contact_request_expired' });

    const res = await postCodes(c, PERSON_1);
    expect(res.status).toBe(202);
    expect(res.text).toBe(ACC);
    await expectNoNewCodes(w, 2);

    // A new request takes the place. The old one is expired, not replaced. No job ran.
    const next = await openFor(w, a1, 'mobile');
    expect(await requestState(w, rm.id)).toEqual({ state: 'expired', endReason: null });
    expect(await requestState(w, next.id)).toEqual(WAITING);
  });

  it.each(KINDS)(
    'TC-R1-105-44 the completion ends all sessions and all trusted devices of the account ($lost)',
    async ({ lost, wait }) => {
      const w = world();
      w.configure({ BOT_CHECK_IP_FREE: '1000', BOT_CHECK_DEVICE_FREE: '1000' });
      const [a1] = await seedBoth(w);
      await openFor(w, a1, lost);
      const c = await w.c();
      at(w, wait);
      const signIn = async (login: string, password: string, ip: string): Promise<Jar> => {
        const device = jar();
        expect((await loginOn(c, device, login, password, ip)).status).toBe(200);
        expect(device.trust()).toBeDefined();
        return device;
      };
      const ones = [
        await signIn(PERSON_1.registrationNo, P1, '203.0.113.21'),
        await signIn(A1.mobile, P1, '203.0.113.22'),
      ];
      const two = await signIn(PERSON_2.registrationNo, P2, '203.0.113.23');
      for (const device of [...ones, two]) {
        expect((await sendOn(c, device, 'get', ACCOUNT)).status).toBe(200);
      }

      const sent = await sendCodes(w, c, PERSON_1);
      expect((await postComplete(c, PERSON_1, sent)).status).toBe(204);
      for (const device of ones) {
        expectError(await sendOn(c, device, 'get', ACCOUNT), 401, 'unauthorized');
      }
      expect((await sendOn(c, two, 'get', ACCOUNT)).status).toBe(200);

      // The account lock: no trust of A1 passes it, the trust of A2 does.
      await lock(c, w, PERSON_1.registrationNo, { at: clockOf(wait), password: P2 });
      await lock(c, w, PERSON_2.registrationNo, { at: clockOf(wait), password: P1, first: 31 });
      for (const [index, device] of ones.entries()) {
        const ip = `203.0.113.${String(41 + index)}`;
        const refused = await loginOn(c, device, PERSON_1.registrationNo, P1, ip);
        expectError(refused, 429, 'too_many_requests');
      }
      const passed = await loginOn(c, two, PERSON_2.registrationNo, P2, '203.0.113.43');
      expect(passed.status).toBe(200);
    },
  );

  // The hooks of TC-R1-105-45: each makes 1 step of the completion fail, and gives its undo.
  const FAILURES: [string, (w: AccountWorld, c: ApiApp) => Promise<() => Promise<unknown>>][] = [
    [
      'the write of the e-mail address',
      async (w) => {
        // The error text has the new value: it must not go to a log line.
        await w.central(async (client) => {
          await client.query(
            "create function public.test_refuse_email() returns trigger language plpgsql as $$ begin raise exception 'refused %', new.email; end $$",
          );
          await client.query(
            'create trigger test_refuse_email before update of email on public.candidate_account for each row execute function public.test_refuse_email()',
          );
        });
        return () =>
          w.central((client) => client.query('drop function public.test_refuse_email() cascade'));
      },
    ],
    [
      'the insert of the audit event',
      async (w) => {
        await w.central((client) =>
          client.query('revoke insert on public.audit_event from prb_app'),
        );
        return () =>
          w.central((client) => client.query('grant insert on public.audit_event to prb_app'));
      },
    ],
    [
      'the end of the sessions',
      (_w, c) => {
        const spy = vi
          .spyOn(runtimeOf(c).sessions, 'endAll')
          .mockRejectedValue(new Error(`no answer for ${N1}`));
        return Promise.resolve(() => {
          spy.mockRestore();
          return Promise.resolve();
        });
      },
    ],
    [
      'the end of the trusted devices',
      (_w, c) => {
        const spy = vi
          .spyOn(runtimeOf(c).loginTrust, 'revokeAll')
          .mockRejectedValue(new Error(`no answer for ${N1}`));
        return Promise.resolve(() => {
          spy.mockRestore();
          return Promise.resolve();
        });
      },
    ],
  ];

  it.each(FAILURES)(
    'TC-R1-105-45 a failure of %s changes nothing, and a retry completes',
    async (_name, fail) => {
      const w = world();
      const a1 = await seedA1(w);
      const rb = await openFor(w, a1, 'both');
      const c = await w.c();
      at(w, DAY);
      const sent = await sendCodes(w, c, PERSON_1);
      const before = await tables(w);
      const undo = await fail(w, c);
      try {
        const res = await postComplete(c, PERSON_1, sent);
        expectError(res, 500, 'internal_error');
        expect(eventsOf(c, 'contact_request_failed')).toHaveLength(1);
        expect(eventsOf(c, 'contact_request_failed')[0]).toMatchObject({
          requestId: res.headers['x-request-id'],
        });
      } finally {
        await undo();
      }
      expect(await tables(w)).toEqual(before);
      await expectOldValues(w, a1.id);
      expect(await requestState(w, rb.id)).toEqual(WAITING);
      expect(await w.auditEvents(CHANGE)).toEqual([]);
      expect(await otherJobs(w)).toEqual([]);
      expectNoSecret(c.logs.text, [N1, E1, A1.mobile, A1.email]);

      at(w, DAY + 60);
      const again = await sendCodes(w, c, PERSON_1);
      expect((await postComplete(c, PERSON_1, again)).status).toBe(204);
      expect(await contactOf(w, a1.id)).toMatchObject({ mobile: N1, email: E1 });
      expect(await w.auditEvents(CHANGE)).toHaveLength(1);
    },
  );

  it('TC-R1-105-45 a failure of the second end of the sessions, after the commit, gives 204 and 1 log line', async () => {
    const w = world();
    const a1 = await seedA1(w);
    await openFor(w, a1, 'mobile');
    const c = await w.c();
    const cookie = await w.login(c, A1.mobile, P1);
    const sent = await sendCodes(w, c, PERSON_1);
    const { sessions, loginTrust } = runtimeOf(c);
    const inner = sessions.endAll.bind(sessions);
    const ends = vi
      .spyOn(sessions, 'endAll')
      .mockImplementationOnce(inner)
      .mockRejectedValueOnce(new Error(`no answer for ${N1}`));
    const revokes = vi.spyOn(loginTrust, 'revokeAll');

    expect((await postComplete(c, PERSON_1, sent)).status).toBe(204);
    expect(ends).toHaveBeenCalledTimes(2);
    // The second step runs, also when the first step fails.
    expect(revokes).toHaveBeenCalledTimes(2);
    expect(await contactOf(w, a1.id)).toMatchObject({ mobile: N1 });
    expect(await sessionKeys(w)).toEqual([]);
    expectError(await c.send('get', ACCOUNT, { cookie }), 401, 'unauthorized');
    expect(eventsOf(c, 'contact_request_end_sessions_failed')).toHaveLength(1);
    expectNoSecret(c.logs.text, [N1, A1.mobile]);
  });

  it.each(KINDS)(
    'TC-R1-105-46 the notices go to each old, new and present value, with no value in the text ($lost)',
    async ({ lost, wait }) => {
      const w = world();
      await openFor(w, await seedA1(w), lost);
      await w.startW();
      const c = await w.c();
      at(w, wait);
      const sent = await sendCodes(w, c, PERSON_1);
      await w.idle();
      const before = { sms: w.fs.sent.length, email: w.fe.sent.length };
      expect((await postComplete(c, PERSON_1, sent)).status).toBe(204);
      await w.idle();

      const mobiles = lost === 'email' ? [A1.mobile] : [A1.mobile, N1];
      const emails = lost === 'mobile' ? [A1.email] : [A1.email, E1];
      const notices = await otherJobs(w);
      expect(notices.map((job) => [job.templateCode, job.recipient]).sort()).toEqual(
        [
          ...mobiles.map((to) => ['contact_request_done_sms_en', to]),
          ...emails.map((to) => ['contact_request_done_email', to]),
        ].sort(),
      );
      const sms = w.fs.sent.slice(before.sms);
      const mail = w.fe.sent.slice(before.email);
      expect(sms).toHaveLength(mobiles.length);
      expect(mail).toHaveLength(emails.length);
      expectNoSecret([...sms, ...mail].map((m) => m.text).join('\n'), [
        N1,
        E1,
        A1.mobile,
        A1.email,
        sent.mobileCode,
        sent.emailCode,
      ]);
    },
  );

  it('TC-R1-105-46 a failure of the queue after the commit gives 204 and 1 log line for each notice', async () => {
    const w = world();
    const a1 = await seedA1(w);
    const rb = await openFor(w, a1, 'both');
    const c = await w.c();
    at(w, DAY);
    const sent = await sendCodes(w, c, PERSON_1);
    vi.spyOn(runtimeOf(c).notifier, 'enqueue').mockRejectedValue(new Error(`no ${N1} ${E1}`));

    expect((await postComplete(c, PERSON_1, sent)).status).toBe(204);
    expect(await contactOf(w, a1.id)).toMatchObject({ mobile: N1, email: E1 });
    expect(await requestState(w, rb.id)).toEqual(COMPLETED);
    const lines = eventsOf(c, 'notice_enqueue_failed');
    expect(lines).toHaveLength(4);
    expect(lines.filter((line) => line.channel === 'email')).toHaveLength(2);
    expectNoSecret(c.logs.text, [N1, E1, A1.mobile, A1.email]);
  });
});
