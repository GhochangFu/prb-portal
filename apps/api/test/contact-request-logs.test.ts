// The logs, the traces, the metrics, the queue and the Redis keys of the contact change by staff
// (R1-105, design section 17.1): no mobile number, no e-mail address, no code, no proof reference,
// and no date of birth or registration number of a public step. The candidate group C, the admin
// group M and the real worker W run with recorders.
import type { Server } from 'node:http';
import {
  TEMPLATES,
  createTemplateRenderer,
  decryptJobPayload,
  openNotificationQueue,
} from '@prb/notify';
import { createTelemetryMemory } from '@prb/telemetry';
import { Redis } from 'ioredis';
import type request from 'supertest';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { loadWorkerConfig, startWorker } from 'worker/app';
import { ACCOUNT, expectError, expectNoSecret, type ApiApp } from './account-world.js';
import {
  CANDIDATES,
  CANDIDATE_PASSWORD,
  CANDIDATE_PAGE,
  CONTACT_REQUESTS,
  DAY_SECONDS,
  FIND,
  atSeconds,
  create,
  createBody,
  useContactAdminWorld,
  type ContactAdminWorld,
  type StaffApiApp,
} from './contact-request-admin-world.js';
import {
  A1,
  A2,
  E1,
  N1,
  NOBODY,
  PERSON_1,
  PERSON_2,
  PROOF,
  expectInvalid,
  expectNoNewCodes,
  codeJobs,
  postCodes,
  postComplete,
  seedApplication,
  seedLink,
  sendCodes,
  wrongOf,
  type Person,
} from './contact-request-world.js';
import { LogCapture } from './helpers.js';
import { runtimeOf } from './login-lock-world.js';
import { workerEnv } from './queue-redis-world.js';
import { spanText } from './telemetry/hit.js';

const memory = createTelemetryMemory();
const world = useContactAdminWorld({ telemetry: { memory } });

const TIMEOUT = 120_000;
const REFUSE = '/candidate/v1/account/contact-request/refuse';
const RENEW = '/admin/v1/session/second-factor/renew';
const N2 = '9876522222';
const E2 = 'new.a2@example.test';
const N3 = '9876533333';
const N4 = '9876555555';
const TAKEN = '9876544444'; // another account takes it before the completion
const PERSON_3: Person = {
  registrationNo: 'WBPRB26R0000003',
  dateOfBirth: CANDIDATES.A3.dateOfBirth,
};
const ERROR_LEVEL = 50;
// The keys of an error line: the fields of each line, the event, the IDs, the fixed names of a send,
// and the name and the code of the error.
const ERROR_KEYS = new Set([
  'level',
  'time',
  'service',
  'group',
  'msg',
  'event',
  'errorName',
  'errorCode',
  'requestId',
  'accountId',
  'contactRequestId',
  'trace_id',
  'span_id',
  'trace_flags',
  // The line of a failed send of the worker.
  'jobId',
  'attempt',
  'channel',
  'templateCode',
  'purpose',
  'provider',
]);

// The value, and a mobile number also with +91 and with a space.
function formsOf(value: string): string[] {
  if (!/^[0-9]{10}$/.test(value)) return [value];
  const spaced = `${value.slice(0, 5)} ${value.slice(5)}`;
  return [value, `+91${value}`, `+91 ${value}`, spaced];
}

const CONTACT_SECRETS = [
  A1.mobile,
  A1.email,
  A2.mobile,
  A2.email,
  CANDIDATES.A3.mobile,
  CANDIDATES.A3.email,
  N1,
  E1,
  N2,
  E2,
  N3,
  N4,
  TAKEN,
  PROOF,
].flatMap(formsOf);
const PERSON_SECRETS = [PERSON_1, PERSON_2, PERSON_3, NOBODY].flatMap((person) => [
  person.registrationNo,
  person.dateOfBirth,
]);

const closers: (() => Promise<unknown>)[] = [];
// Registered after the hooks of the world: W stops before the apps and the queue.
afterEach(async () => {
  for (const close of closers.splice(0)) await close();
});

// The real worker with the fake senders of the world. Gives its log.
async function startRealW(w: ContactAdminWorld): Promise<LogCapture> {
  const log = new LogCapture();
  const telemetry = w.handle('prb-worker');
  const worker = await startWorker(loadWorkerConfig(workerEnv(w)), {
    prefix: w.queuePrefix,
    schedule: false,
    logStream: log,
    now: () => w.now(),
    smsAdapter: w.fs,
    emailAdapter: w.fe,
    ...(telemetry === undefined ? {} : { telemetry }),
  });
  closers.push(() => worker.close());
  return log;
}

// Records each answer of the app, and the URL and the Referer of each request that it got.
function record(app: ApiApp | StaffApiApp): { answers: request.Response[]; urls: string[] } {
  const answers: request.Response[] = [];
  const urls: string[] = [];
  const send = app.send.bind(app) as (...args: unknown[]) => PromiseLike<request.Response>;
  (app as { send: unknown }).send = async (...args: unknown[]) => {
    const res = await send(...args);
    answers.push(res);
    return res;
  };
  (app.server as Server).prependListener('request', (req) => {
    urls.push(req.url ?? '', req.headers.referer ?? '');
  });
  return { answers, urls };
}

async function created(
  m: StaffApiApp,
  cookie: string,
  body: Record<string, unknown>,
): Promise<string> {
  const res = await create(m, cookie, body);
  expect(res.status, res.text).toBe(201);
  return (res.body as { id: string }).id;
}

describe('the logs, the traces and the metrics of the contact change by staff', () => {
  it(
    'TC-R1-105-63 no line, span, metric, URL or header has a secret, and no answer has a code',
    async () => {
      const w = world();
      const a1 = await w.candidate('A1');
      const a2 = await w.candidate('A2');
      const a3 = await w.candidate('A3');
      // While refuseJobs is true, the queue refuses each job of M with the recipient in the error.
      let refuseJobs = false;
      const m = await w.admin({
        notifier: (inner) => ({
          ...inner,
          enqueue: (job) =>
            refuseJobs
              ? Promise.reject(new Error(`no job for ${job.recipient}`))
              : inner.enqueue(job),
        }),
      });
      const pa1 = await w.signedIn(m, 'PA1');
      const sa1 = await w.signedIn(m, 'SA1');
      const c = await w.c();
      const workerLog = await startRealW(w);
      const atC = record(c);
      const atM = record(m);
      const codes: string[] = [];
      const coded = async (person: Person, ip: string) => {
        const sent = await sendCodes(w, c, person, { ip });
        codes.push(sent.mobileCode, sent.emailCode);
        return sent;
      };

      // The finder, by each kind of a value.
      for (const [kind, value] of [
        ['mobile', A1.mobile],
        ['email', A1.email],
        ['registration_no', PERSON_1.registrationNo],
      ]) {
        const found = await m.send('post', FIND, { cookie: pa1.cookie, body: { kind, value } });
        expect(found.status, found.text).toBe(200);
      }
      const page = await m.send('get', `${CANDIDATE_PAGE}/${a1.id}`, { cookie: pa1.cookie });
      expect(page.status, page.text).toBe(200);

      // The refusals of the create (cases 16 and 17).
      const refusals: [Record<string, unknown>, number, string][] = [
        [createBody(a1.id, 'mobile', { newMobile: A2.mobile }), 409, 'account_exists'],
        [createBody(a1.id, 'email', { newEmail: A2.email }), 409, 'account_exists'],
        [createBody(a1.id, 'mobile', { newMobile: A1.mobile }), 400, 'bad_request'],
        [createBody('00000000-0000-4000-8000-000000000000', 'mobile'), 404, 'candidate_not_found'],
        [createBody("' or 1=1--", 'mobile'), 400, 'bad_request'],
      ];
      for (const [body, status, error] of refusals) {
        const res = await create(m, pa1.cookie, body);
        expect([res.status, (res.body as { error: unknown }).error]).toEqual([status, error]);
      }
      await seedApplication(w, a3.id, 'held');
      expectHeld(await create(m, pa1.cookie, createBody(a3.id, 'mobile')), 'account_on_hold');
      await seedApplication(w, a3.id, 'submitted');
      await seedLink(w, a2.id, a3.id);
      expectHeld(await create(m, pa1.cookie, createBody(a3.id, 'mobile')), 'account_linked');
      await w.pg.guardOff('prb_central', (client) =>
        client.query('delete from public.candidate_link'),
      );

      // RM of A1: wrong pairs (case 38), then the completion, then the same pair again.
      const rm = await created(m, pa1.cookie, createBody(a1.id, 'mobile'));
      const rb = await created(
        m,
        pa1.cookie,
        createBody(a2.id, 'both', { newMobile: N2, newEmail: E2 }),
      );
      const pair = await coded(PERSON_1, '203.0.113.21');
      for (const wrong of [
        { mobileCode: wrongOf(pair.mobileCode), emailCode: wrongOf(pair.emailCode) },
        { mobileCode: pair.mobileCode, emailCode: wrongOf(pair.emailCode) },
      ]) {
        expectInvalid(await postComplete(c, PERSON_1, wrong, { ip: '203.0.113.21' }));
      }
      const done = await postComplete(c, PERSON_1, pair, { ip: '203.0.113.21' });
      expect(done.status, done.text).toBe(204);
      expectInvalid(await postComplete(c, PERSON_1, pair, { ip: '203.0.113.21' }));

      // No signal (case 40): a wrong date, no account, and a request in its wait.
      const zero = { mobileCode: '000000', emailCode: '000000' };
      for (const person of [{ ...PERSON_1, dateOfBirth: '2003-08-15' }, NOBODY, PERSON_2]) {
        expect((await postCodes(c, person, { ip: '203.0.113.22' })).status).toBe(202);
        expectInvalid(await postComplete(c, person, zero, { ip: '203.0.113.22' }));
      }

      // The new values of a request that another account takes: the unique conflict.
      const conflict = await created(
        m,
        pa1.cookie,
        createBody(a3.id, 'mobile', { newMobile: TAKEN }),
      );
      const taken = await coded(PERSON_3, '203.0.113.23');
      await w.seedAccount({
        name: 'RIYA GHOSH',
        dateOfBirth: '2001-02-03',
        mobile: TAKEN,
        email: 'riya@example.test',
        password: CANDIDATE_PASSWORD,
      });
      expectInvalid(await postComplete(c, PERSON_3, taken, { ip: '203.0.113.23' }));

      // The list, 1 request and the cancel of the super admin, and the renew with a wrong code.
      const list = await m.send('get', CONTACT_REQUESTS, { cookie: sa1.cookie });
      expect(list.status).toBe(200);
      for (const id of [rm, rb, conflict]) {
        const one = await m.send('get', `${CONTACT_REQUESTS}/${id}`, { cookie: sa1.cookie });
        expect(one.status).toBe(200);
      }
      const third = await created(m, pa1.cookie, createBody(a3.id, 'mobile', { newMobile: N3 }));
      const cancelled = await m.send('post', `${CONTACT_REQUESTS}/${third}/cancel`, {
        cookie: sa1.cookie,
        body: { reason: 'Wrong person at the desk' },
      });
      expect(cancelled.status, cancelled.text).toBe(204);
      const renewed = await m.send('post', RENEW, {
        cookie: pa1.cookie,
        body: { code: '000000' },
      });
      expect(renewed.status).toBe(401);

      // The limits (case 49): the 6th set of an account in 1 hour, and the limit of an address.
      const fourth = await created(m, pa1.cookie, createBody(a3.id, 'mobile', { newMobile: N3 }));
      for (let i = 1; i <= 4; i += 1) {
        atSeconds(w, i * 61);
        await coded(PERSON_3, `203.0.113.${String(30 + i)}`);
      }
      atSeconds(w, 5 * 61);
      const count = (await codeJobs(w)).length;
      expect((await postCodes(c, PERSON_3, { ip: '203.0.113.40' })).status).toBe(202);
      await expectNoNewCodes(w, count);
      let limited: request.Response | undefined;
      for (let i = 0; i < 200 && limited?.status !== 429; i += 1) {
        limited = await postComplete(c, NOBODY, zero, { ip: '203.0.113.41' });
      }
      if (limited === undefined) throw new Error('no answer');
      expectError(limited, 429, 'too_many_requests');

      // A create with no warning.
      const fresh = await w.again(m, pa1.seeded);
      refuseJobs = true;
      const unwarned = createBody(a3.id, 'mobile', { newMobile: N4, replaces: fourth });
      expectError(await create(m, fresh, unwarned), 503, 'notice_failed');
      refuseJobs = false;

      // The refuse by the candidate.
      const fifth = await created(m, fresh, createBody(a3.id, 'mobile', { newMobile: N4 }));
      const cookie = await w.login(c, PERSON_3.registrationNo, CANDIDATE_PASSWORD);
      expect((await c.send('get', ACCOUNT, { cookie })).status).toBe(200);
      expect((await c.send('post', REFUSE, { cookie })).status).toBe(204);
      expect((await w.requests()).find((row) => row.id === fifth)?.state).toBe('refused');

      // RB of A2 after its wait. The senders fail until the last try, with the recipient and the
      // text in the error.
      await w.idle();
      const failing = failSenders(w);
      atSeconds(w, DAY_SECONDS + 60);
      // First a completion that fails in its transaction, with the new number in the error.
      const failed = await coded(PERSON_2, '203.0.113.24');
      const spy = vi
        .spyOn(runtimeOf(c).sessions, 'endAll')
        .mockRejectedValueOnce(new Error(`no answer for ${N2}`));
      const broken = await postComplete(c, PERSON_2, failed, { ip: '203.0.113.24' });
      expectError(broken, 500, 'internal_error');
      spy.mockRestore();
      atSeconds(w, DAY_SECONDS + 180);
      const both = await coded(PERSON_2, '203.0.113.24');
      const last = await postComplete(c, PERSON_2, both, { ip: '203.0.113.24' });
      expect(last.status, last.text).toBe(204);
      await w.idle();
      expect(failing.count()).toBeGreaterThanOrEqual(8);

      const secrets = [...CONTACT_SECRETS, ...PERSON_SECRETS, ...codes];
      expect(new Set(codes).size).toBeGreaterThanOrEqual(12);

      const errorEvents: string[] = [];
      for (const [name, log] of Object.entries({ C: c.logs, M: m.logs, W: workerLog })) {
        expect(log.lines.length, name).toBeGreaterThan(0);
        expectNoSecret(log.text, secrets);
        for (const line of log.lines) {
          const fields = JSON.parse(line) as Record<string, unknown>;
          if (Number(fields.level) < ERROR_LEVEL) continue;
          errorEvents.push(`${name} ${String(fields.event ?? fields.msg)}`);
          // The line of the error filter has the 500 of the service, with no text of the first error.
          if ('err' in fields) {
            expect(fields.err).toMatchObject({ message: 'Internal Server Error' });
            delete fields.err;
          }
          expect(
            Object.keys(fields).filter((key) => !ERROR_KEYS.has(key)),
            String(fields.event),
          ).toEqual([]);
        }
      }

      expect([...new Set(errorEvents)].sort()).toEqual([
        'C contact_request_failed',
        'C unhandled error',
        'M contact_request_notice_failed',
        'W notification_failed',
      ]);

      const spans = memory.spans.map(spanText);
      expect(spans.length).toBeGreaterThan(50);
      expectNoSecret(spans.join('\n'), secrets);
      const points = await memory.points();
      expect(new Set(points.map((point) => point.service)).size).toBe(3);
      const labels = points.map((point) => JSON.stringify([point.metric, point.attributes]));
      expectNoSecret(labels.join('\n'), secrets);

      for (const { answers, urls } of [atC, atM]) {
        expect(answers.length).toBeGreaterThan(20);
        expect(urls.length).toBeGreaterThanOrEqual(answers.length);
        expectNoSecret(urls.join('\n'), secrets);
        for (const res of answers) {
          expectNoSecret(res.text, codes);
          expect(res.headers.location).toBeUndefined();
          expectNoSecret(JSON.stringify(res.headers), secrets);
        }
      }
    },
    TIMEOUT,
  );

  it(
    'TC-R1-105-64 TC-R1-113-25 a sender error with the recipient and the code leaves them only in the notification_log row, not in the queue, in Redis or in the send log',
    async () => {
      const w = world();
      const a1 = await w.candidate('A1');
      const a2 = await w.candidate('A2');
      const m = await w.admin();
      const pa1 = await w.signedIn(m, 'PA1');
      const c = await w.c();
      const workerLog = await startRealW(w);
      const failing = failSenders(w);
      await created(m, pa1.cookie, createBody(a1.id, 'mobile'));
      await created(m, pa1.cookie, createBody(a2.id, 'both', { newMobile: N2, newEmail: E2 }));
      const sent = await sendCodes(w, c, PERSON_1);
      await w.idle();

      const connection = new Redis(w.redisUrl, { maxRetriesPerRequest: null });
      const queue = openNotificationQueue({ connection, prefix: w.queuePrefix });
      closers.push(
        () => queue.close(),
        () => connection.quit(),
      );
      const secrets = [...CONTACT_SECRETS, ...PERSON_SECRETS, sent.mobileCode, sent.emailCode];
      const jobs = await queue.getJobs(['failed']);
      // The warnings of RM (1) and of RB (2), and the 2 codes.
      const payloads = await w.jobPayloads();
      expect(jobs).toHaveLength(payloads.length);
      expect(jobs.length).toBeGreaterThanOrEqual(5);
      expect(failing.count()).toBeGreaterThanOrEqual(jobs.length * 2);
      for (const job of jobs) {
        expect(job.attemptsMade).toBe(job.opts.attempts);
        // No matcher on the text itself: its message would show the value.
        expect(/^[a-z_]+$/i.test(job.failedReason), 'failedReason is a code').toBe(true);
        expect(job.stacktrace?.length).toBeGreaterThan(0);
        const raw = JSON.stringify([job.id, job.name, job.data, job.failedReason, job.stacktrace]);
        expectNoSecret(raw, secrets);
        // The data is encrypted: no field name of a payload is in clear.
        for (const word of ['recipient', 'variables', 'templateCode', 'contact_request']) {
          expect(JSON.stringify(job.data).includes(word), word).toBe(false);
        }
      }
      expectNoSecret(await w.dump(), secrets);
      expectNoSecret(workerLog.text, secrets);

      const keys = [...(await w.keys('cr:*')), ...(await w.keys('staff:2f:recent:*'))];
      expect(keys.length).toBeGreaterThanOrEqual(6);
      for (const key of keys) expect(key).toMatch(/^[a-z:0-9]+[0-9a-f]{64}(:[0-9]+)?$/);

      const rows = await w.central(
        async (client) =>
          (
            await client.query<Record<string, unknown>>(
              'select * from public.notification_log where job_id = any($1::uuid[])',
              [jobs.map((job) => job.id)],
            )
          ).rows,
      );
      expect(rows).toHaveLength(jobs.length);
      for (const [name, code] of Object.entries({ m: sent.mobileCode, e: sent.emailCode })) {
        // An SMS has the code in the approved text (R1-110), an e-mail at its start.
        const found = rows.filter((row) => {
          const text = String(row.message_text);
          return text.startsWith(`${code} is your OTP`) || text.includes(` is ${code} valid upto `);
        });
        expect(found.length, `the row of the code ${name}`).toBe(1);
      }
      const jobKey = Buffer.from(w.env.NOTIFY_JOB_KEY ?? '', 'base64');
      const renderer = createTemplateRenderer({
        registry: TEMPLATES,
        entityId: '1100000000000000001',
      });
      for (const row of rows) {
        // R1-113 (owner decision D1): the row has its own text and recipient, and nothing of a person.
        expectNoSecret(JSON.stringify(row), [...PERSON_SECRETS, PROOF]);
        expect(row).toMatchObject({ status: 'failed' });
        const job = jobs.find((entry) => entry.id === row.job_id);
        const own = decryptJobPayload(jobKey, String(row.job_id), job?.data);
        const text =
          own.channel === 'sms'
            ? renderer.renderSms(
                own.templateCode,
                own.variables,
                own.expiresAt === null ? null : new Date(own.expiresAt),
              ).text
            : renderer.renderEmail(own.templateCode, own.variables).text;
        expect(row.recipient === own.recipient, 'the recipient of its own job').toBe(true);
        expect(row.message_text === text, 'the text of its own job').toBe(true);
        expect(/^[a-z_]+$/.test(String(row.error_code)), 'error_code is a code').toBe(true);
        const mask = row.channel === 'sms' ? /^[0-9]{2}\*+[0-9]{2}$/ : /^\S{1,2}\*+@example\.test$/;
        expect(mask.test(String(row.recipient_masked)), 'recipient_masked is masked').toBe(true);
      }
    },
    TIMEOUT,
  );
});

function expectHeld(res: request.Response, error: string): void {
  expectError(res, 409, error);
}

// The 2 senders fail from now on, with the recipient and the full text in the error.
function failSenders(w: ContactAdminWorld): { count(): number } {
  let calls = 0;
  const fail = (message: { to: string; text: string }): Promise<never> => {
    calls += 1;
    return Promise.reject(new Error(`cannot send "${message.text}" to ${message.to}`));
  };
  w.fs.send = fail;
  w.fe.send = fail;
  return { count: () => calls };
}
