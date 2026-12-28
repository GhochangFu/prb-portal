// The full API flows of the duplicate check over HTTP (R1-08, plan P21: e2e is an API flow with no
// browser). C, O and M listen on free ports of 127.0.0.1, and each step is a fetch. The duplicate
// check job runs as the worker runs it: a timer calls runDuplicateCheckJob each 200 ms. The apps
// use the fake clock of the world, so that the TOTP code comes from the test.
import type { AddressInfo, Server } from 'node:net';
import { checkAuditChain, type AuditTable } from '@prb/audit';
import { runDuplicateCheckJob } from '@prb/duplicates';
import { describe, expect, it } from 'vitest';
import {
  fetchSender,
  registrationFlow,
  type Answer,
  type FlowContext,
  type Send,
} from '../account-flows.js';
import { P1, SESSION } from '../account-world.js';
import {
  DUPLICATES,
  ORIGIN_M,
  R1,
  useDuplicateWorld,
  type DuplicateWorld,
  type Seeded,
} from '../duplicate-world.js';
import { PROFILE } from '../profile-world.js';
import { at26 } from '../queue-world.js';
import { U1, UL1, at50 } from '../unlink-world.js';
import {
  IPA,
  PENDING_COOKIE,
  PENDING_SET_COOKIE,
  SECOND_FACTOR,
  SESSION as STAFF_SESSION,
  SESSION_SET_COOKIE,
  STAFF_COOKIE,
  UA,
  code,
  stepOf,
} from '../staff-world.js';

const world = useDuplicateWorld();

const CENTRAL = 'prb_central';
const TABLES: readonly AuditTable[] = ['audit_event', 'audit_change'];
const JOB_EVERY_MS = 200;
const WAIT_EVERY_MS = 100;
const WAIT_MS = 10_000;
const FLOW_TIMEOUT_MS = 120_000;

// The 2 registrations of 1 person of the Review Focus line 4.
const RAHAMAN = [
  {
    name: 'Sk. Rahaman',
    dateOfBirth: '1999-01-31',
    mobile: '9876500002',
    email: 'rahaman@example.test',
    father: 'Abdul Karim',
    ip: '203.0.113.21',
  },
  {
    name: 'Shaikh Rahman',
    dateOfBirth: '1999-01-31',
    mobile: '9876500003',
    email: 'shaikh.rahman@example.test',
    father: 'ABDUL KARIM',
    ip: '203.0.113.22',
  },
] as const;

function pause(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

// The address of an app that listens on a free port of 127.0.0.1.
async function baseOf(
  app: { listen(port: number, host: string): Promise<unknown> },
  server: () => unknown,
): Promise<string> {
  await app.listen(0, '127.0.0.1');
  const address = (server() as Server).address() as AddressInfo;
  return `http://127.0.0.1:${String(address.port)}`;
}

// A send of the candidate group with its own IP address.
function from(send: Send, ip: string): Send {
  return (method, path, options = {}) => send(method, path, { ...options, ip: options.ip ?? ip });
}

// A send to M with fetch: the Origin of the console and X-Forwarded-For IPA. Gives the status, the
// body and the Set-Cookie texts.
interface MAnswer {
  status: number;
  body: unknown;
  cookies: string[];
}
type MSend = (
  method: 'get' | 'post',
  path: string,
  options?: { body?: unknown; cookie?: string },
) => Promise<MAnswer>;

function mSender(base: string): MSend {
  return async (method, path, options = {}) => {
    const headers: Record<string, string> = {
      'X-Forwarded-For': IPA,
      'User-Agent': UA,
      Origin: ORIGIN_M,
    };
    if (options.cookie !== undefined) headers.Cookie = options.cookie;
    if (options.body !== undefined) headers['Content-Type'] = 'application/json';
    const res = await fetch(`${base}${path}`, {
      method: method.toUpperCase(),
      headers,
      ...(options.body === undefined ? {} : { body: JSON.stringify(options.body) }),
    });
    const text = await res.text();
    const json = (res.headers.get('content-type') ?? '').includes('application/json');
    return {
      status: res.status,
      body: json ? (JSON.parse(text) as unknown) : {},
      cookies: res.headers.getSetCookie(),
    };
  };
}

// The token of the Set-Cookie text that matches the pattern.
function tokenOf(res: MAnswer, pattern: RegExp): string {
  const tokens = res.cookies.map((text) => pattern.exec(text)?.[1]).filter((t) => t !== undefined);
  expect(tokens).toHaveLength(1);
  return tokens[0] ?? '';
}

// The staff login over HTTP: the password, then the TOTP code of the clock. Gives the Cookie text.
async function staffLogin(w: DuplicateWorld, m: MSend, seeded: Seeded): Promise<string> {
  const first = await m('post', STAFF_SESSION, {
    body: { email: seeded.account.email, password: seeded.password },
  });
  expect(first.status).toBe(200);
  const pending = `${PENDING_COOKIE}=${tokenOf(first, PENDING_SET_COOKIE)}`;
  const secret = seeded.totpSecret;
  if (secret === null) throw new Error('the account has no 2FA');
  const second = await m('post', SECOND_FACTOR, {
    body: { code: code(secret, stepOf(w.now().getTime())) },
    cookie: pending,
  });
  expect(second.status).toBe(204);
  return `${STAFF_COOKIE}=${tokenOf(second, SESSION_SET_COOKIE)}`;
}

// The duplicate check job each 200 ms, as the worker runs it. stop() ends the timer and waits for
// a running job.
function startJob(w: DuplicateWorld): { stop(): Promise<void> } {
  let running: Promise<unknown> = Promise.resolve();
  let busy = false;
  const timer = setInterval(() => {
    if (busy) return;
    busy = true;
    running = runDuplicateCheckJob({
      centralDatabaseUrl: w.pg.appUrl,
      logger: w.workerLog,
      now: () => w.now(),
    }).finally(() => {
      busy = false;
    });
  }, JOB_EVERY_MS);
  return {
    async stop() {
      clearInterval(timer);
      await running.catch(() => undefined);
    },
  };
}

// Waits until the worker has no work item: reads duplicate_check_work each 100 ms, at most 10 s.
async function workerDone(w: DuplicateWorld): Promise<void> {
  const deadline = Date.now() + WAIT_MS;
  for (;;) {
    const pending = await w.central(
      async (c) =>
        (
          await c.query<{ n: number }>(
            'select count(*)::int as n from public.duplicate_check_work where processed_at is null',
          )
        ).rows[0]?.n ?? 0,
    );
    if (pending === 0) return;
    if (Date.now() > deadline) throw new Error('the worker did not process the work items');
    await pause(WAIT_EVERY_MS);
  }
}

// PUT /candidate/v1/profile/personal with the father, as the first save of the profile.
async function saveFather(
  c: Send,
  cookie: string,
  fatherName: string,
  version = 0,
): Promise<Answer> {
  return c('put', `${PROFILE}/personal`, {
    cookie,
    body: {
      version,
      fatherName,
      motherName: 'MITA MONDAL',
      gender: 'female',
      category: 'UR',
      maritalStatus: 'unmarried',
      husbandName: null,
      religion: null,
      religionOther: null,
      community: null,
      obcCommunity: null,
    },
  });
}

async function expectChainOk(w: DuplicateWorld): Promise<void> {
  await w.pg.link();
  for (const table of TABLES) {
    const result = await checkAuditChain({ url: w.pg.appUrl, database: CENTRAL, table });
    expect(result, table).toMatchObject({ status: 'ok', firstBrokenSeq: null, reason: null });
  }
}

interface QueueItemBody {
  id: string;
  accounts: { registrationNo: string }[];
}

// The 2 registrations of C1 and C2 of the test-case file of R1-50 (TC-R1-50-40).
const ANANYA = [
  {
    name: 'ANANYA MONDAL',
    dateOfBirth: '2003-08-14',
    mobile: '9876500001',
    email: 'ananya.mondal@example.test',
    father: 'SUBRATA MONDAL',
    ip: '203.0.113.31',
  },
  {
    name: 'ANANYA MANDAL',
    dateOfBirth: '2003-08-14',
    mobile: '9876500011',
    email: 'ananya.mandal@example.test',
    father: 'SUBRATA MANDAL',
    ip: '203.0.113.32',
  },
] as const;

// The audit log has the actions in this order (other events can be between them). The 3rd value,
// when it is given, is the actor_id of the event.
async function expectSubsequence(
  w: DuplicateWorld,
  wanted: [string, ((value: unknown) => boolean) | null, string?][],
): Promise<void> {
  const events = await w.central(
    async (c) =>
      (
        await c.query<{ action: string; new_value: unknown; actor_id: string | null }>(
          'select action, new_value, actor_id::text as actor_id from public.audit_event order by id',
        )
      ).rows,
  );
  let next = 0;
  for (const event of events) {
    const want = wanted[next];
    if (want === undefined) break;
    if (
      event.action === want[0] &&
      (want[1] === null || want[1](event.new_value)) &&
      (want[2] === undefined || event.actor_id === want[2])
    ) {
      next += 1;
    }
  }
  expect(next, 'the sub-sequence of the audit actions').toBe(wanted.length);
}

describe('the full API flows of the duplicate check', () => {
  it(
    'TC-R1-08-74 register 2 accounts of 1 person, see the entry in the queue, confirm the duplicate',
    async () => {
      const w = world();
      w.at(0);
      let clock = 0;
      await w.startW();
      const o = await w.o();
      const cApp = await w.c();
      const ctx: FlowContext = {
        w,
        c: fetchSender(await baseOf(cApp.app, () => cApp.app.getHttpServer())),
        o: fetchSender(await baseOf(o.app, () => o.app.getHttpServer())),
        pause: (seconds) => {
          clock += seconds;
          w.at(clock);
          return Promise.resolve();
        },
      };
      const job = startJob(w);
      try {
        const numbers: string[] = [];
        for (const person of RAHAMAN) {
          const c = from(ctx.c, person.ip);
          const own: FlowContext = { ...ctx, c, o: from(ctx.o, person.ip) };
          const { registrationNumber, cookie } = await registrationFlow(own, person);
          numbers.push(registrationNumber);
          const saved = await saveFather(c, cookie, person.father);
          expect([200, 201]).toContain(saved.status);
        }
        await workerDone(w);

        const staff = await w.staff('PU4');
        clock += 30;
        w.at(clock);
        const admin = await w.admin();
        const m = mSender(await baseOf(admin.app, () => admin.server));
        const cookie = await staffLogin(w, m, staff);

        const list = await m('get', DUPLICATES, { cookie });
        expect(list.status).toBe(200);
        const items = (list.body as { items: QueueItemBody[] }).items;
        expect(items).toHaveLength(1);
        const [item] = items;
        if (item === undefined) throw new Error('no item');
        expect(item.accounts.map((a) => a.registrationNo).sort()).toStrictEqual(
          [...numbers].sort(),
        );

        const entry = await m('get', `${DUPLICATES}/${item.id}`, { cookie });
        expect(entry.status).toBe(200);
        expect((entry.body as { fields: unknown }).fields).toStrictEqual({
          name: true,
          dateOfBirth: true,
          fatherName: true,
          motherName: true,
        });

        const decided = await m('post', `${DUPLICATES}/${item.id}/decision`, {
          cookie,
          body: { decision: 'duplicate', reason: R1 },
        });
        expect(decided.status).toBe(200);
        expect((decided.body as { status: string }).status).toBe('duplicate');

        for (const [index, person] of RAHAMAN.entries()) {
          const login = await ctx.c('post', SESSION, {
            body: { login: numbers[index], password: P1 },
            ip: person.ip,
          });
          expect(login.status).toBe(200);
        }
      } finally {
        await job.stop();
      }

      await expectChainOk(w);
      const events = await w.central(
        async (c) =>
          (
            await c.query<{ action: string; new_value: unknown }>(
              'select action, new_value from public.audit_event order by id',
            )
          ).rows,
      );
      const wanted: [string, ((value: unknown) => boolean) | null][] = [
        ['account.register', null],
        ['account.register', null],
        ['duplicate.check', (value) => (value as { entries?: unknown } | null)?.entries === 1],
        ['staff.login', null],
        ['duplicate.decide', null],
      ];
      let next = 0;
      for (const event of events) {
        const want = wanted[next];
        if (want === undefined) break;
        if (event.action === want[0] && (want[1] === null || want[1](event.new_value))) next += 1;
      }
      expect(next, 'the sub-sequence of the audit actions').toBe(wanted.length);
    },
    FLOW_TIMEOUT_MS,
  );

  it(
    'TC-R1-08-75 a pair that is not a duplicate does not come back to the queue',
    async () => {
      const w = world();
      w.at(0);
      const job = startJob(w);
      try {
        await w.candidate('C1');
        const c2 = await w.candidate('C2');
        await workerDone(w);
        const cApp = await w.c();
        const c = fetchSender(await baseOf(cApp.app, () => cApp.app.getHttpServer()));

        const staff = await w.staff('PU4');
        const admin = await w.admin();
        const m = mSender(await baseOf(admin.app, () => admin.server));
        const cookie = await staffLogin(w, m, staff);
        const open = await m('get', `${DUPLICATES}?status=open`, { cookie });
        expect(open.status).toBe(200);
        const items = (open.body as { items: QueueItemBody[] }).items;
        expect(items).toHaveLength(1);
        const id = items[0]?.id ?? '';

        const decided = await m('post', `${DUPLICATES}/${id}/decision`, {
          cookie,
          body: { decision: 'not_duplicate', reason: 'Different persons: different photos' },
        });
        expect(decided.status).toBe(200);

        const row = await w.profileRow(c2.account.id);
        const version = typeof row?.version === 'number' ? row.version : 0;
        const saved = await saveFather(c, c2.cookie, 'SUBRATA MONDAL', version);
        expect(saved.status).toBe(200);
        await workerDone(w);

        const after = await m('get', `${DUPLICATES}?status=open`, { cookie });
        expect(after.status).toBe(200);
        expect((after.body as { items: unknown[] }).items).toStrictEqual([]);
        const notDuplicate = await m('get', `${DUPLICATES}?status=not_duplicate`, { cookie });
        expect(notDuplicate.status).toBe(200);
        expect((notDuplicate.body as { items: unknown[] }).items).toHaveLength(1);
        expect(await w.links()).toHaveLength(0);
      } finally {
        await job.stop();
      }
    },
    FLOW_TIMEOUT_MS,
  );

  it(
    'TC-R1-50-40 confirm a duplicate, unlink it with a reason, and a new check does not open it again',
    async () => {
      const w = world();
      let clock = 0;
      at50(w, clock);
      await w.startW();
      const o = await w.o();
      const cApp = await w.c();
      const ctx: FlowContext = {
        w,
        c: fetchSender(await baseOf(cApp.app, () => cApp.app.getHttpServer())),
        o: fetchSender(await baseOf(o.app, () => o.app.getHttpServer())),
        pause: (seconds) => {
          clock += seconds;
          at50(w, clock);
          return Promise.resolve();
        },
      };
      const job = startJob(w);
      // The account IDs of PU4 and PA1, for the actors of the audit events.
      const actors = { pu4: '', pa1: '' };
      try {
        const numbers: string[] = [];
        const cookies: string[] = [];
        for (const person of ANANYA) {
          const c = from(ctx.c, person.ip);
          const own: FlowContext = { ...ctx, c, o: from(ctx.o, person.ip) };
          const { registrationNumber, cookie } = await registrationFlow(own, person);
          numbers.push(registrationNumber);
          cookies.push(cookie);
          const saved = await saveFather(c, cookie, person.father);
          expect([200, 201]).toContain(saved.status);
        }
        await workerDone(w);

        const pu4 = await w.staff('PU4');
        const pa1 = await w.staff('PA1');
        actors.pu4 = pu4.account.id;
        actors.pa1 = pa1.account.id;
        clock += 30;
        at50(w, clock);
        const admin = await w.admin();
        const m = mSender(await baseOf(admin.app, () => admin.server));
        const pu4Cookie = await staffLogin(w, m, pu4);

        const list = await m('get', DUPLICATES, { cookie: pu4Cookie });
        expect(list.status).toBe(200);
        const items = (list.body as { items: QueueItemBody[] }).items;
        expect(items).toHaveLength(1);
        const id = items[0]?.id ?? '';
        const decided = await m('post', `${DUPLICATES}/${id}/decision`, {
          cookie: pu4Cookie,
          body: { decision: 'duplicate', reason: R1 },
        });
        expect(decided.status).toBe(200);
        expect((decided.body as { status: string }).status).toBe('duplicate');

        const pa1Cookie = await staffLogin(w, m, pa1);
        const unlinked = await m('post', `${DUPLICATES}/${id}/unlink`, {
          cookie: pa1Cookie,
          body: UL1,
        });
        expect(unlinked.status).toBe(200);
        expect(unlinked.body).toMatchObject({ status: 'not_duplicate', stillLinked: false });

        const first = ANANYA[0];
        const accountId = await w.central(
          async (c) =>
            (
              await c.query<{ id: string }>(
                'select id::text as id from public.candidate_account where registration_no = $1',
                [numbers[0]],
              )
            ).rows[0]?.id ?? '',
        );
        const row = await w.profileRow(accountId);
        const version = typeof row?.version === 'number' ? row.version : 0;
        const saved = await saveFather(
          from(ctx.c, first.ip),
          cookies[0] ?? '',
          'SUBRATA MANDAL',
          version,
        );
        expect(saved.status).toBe(200);
        await workerDone(w);

        const open = await m('get', `${DUPLICATES}?status=open`, { cookie: pu4Cookie });
        expect(open.status).toBe(200);
        expect((open.body as { items: unknown[] }).items).toStrictEqual([]);
        const entry = await m('get', `${DUPLICATES}/${id}`, { cookie: pu4Cookie });
        expect(entry.status).toBe(200);
        // R1-26 (planner decision D10): the decision is the confirm; the unlink is next to it.
        expect(entry.body).toMatchObject({
          status: 'not_duplicate',
          decision: { decision: 'duplicate' },
          unlink: { reasonCode: 'different_person', reason: U1 },
        });

        for (const [index, person] of ANANYA.entries()) {
          const login = await ctx.c('post', SESSION, {
            body: { login: numbers[index], password: P1 },
            ip: person.ip,
          });
          expect(login.status).toBe(200);
        }
      } finally {
        await job.stop();
      }

      await expectChainOk(w);
      await expectSubsequence(w, [
        ['duplicate.decide', null, actors.pu4],
        ['staff.login', null, actors.pa1],
        ['duplicate.unlink', null, actors.pa1],
        ['duplicate.check', (value) => (value as { entries?: unknown } | null)?.entries === 0],
      ]);
    },
    FLOW_TIMEOUT_MS,
  );

  it(
    'TC-R1-26-79 (api) registration, check, queue read, confirm, read of the PRB admin and unlink, with the audit events in order',
    async () => {
      const w = world();
      let clock = 0;
      at26(w, clock);
      await w.startW();
      const o = await w.o();
      const cApp = await w.c();
      const ctx: FlowContext = {
        w,
        c: fetchSender(await baseOf(cApp.app, () => cApp.app.getHttpServer())),
        o: fetchSender(await baseOf(o.app, () => o.app.getHttpServer())),
        pause: (seconds) => {
          clock += seconds;
          at26(w, clock);
          return Promise.resolve();
        },
      };
      const job = startJob(w);
      const actors = { pu4: '', pa1: '' };
      let id = '';
      try {
        const numbers: string[] = [];
        for (const person of ANANYA) {
          const c = from(ctx.c, person.ip);
          const own: FlowContext = { ...ctx, c, o: from(ctx.o, person.ip) };
          const { registrationNumber, cookie } = await registrationFlow(own, person);
          numbers.push(registrationNumber);
          const saved = await saveFather(c, cookie, person.father);
          expect([200, 201]).toContain(saved.status);
        }
        await workerDone(w);

        const pu4 = await w.staff('PU4');
        const pa1 = await w.staff('PA1');
        actors.pu4 = pu4.account.id;
        actors.pa1 = pa1.account.id;
        clock += 30;
        at26(w, clock);
        const admin = await w.admin();
        const m = mSender(await baseOf(admin.app, () => admin.server));

        // PU4: the list (DL), the pair (DG) and the confirm (DD).
        const pu4Cookie = await staffLogin(w, m, pu4);
        const list = await m('get', DUPLICATES, { cookie: pu4Cookie });
        expect(list.status).toBe(200);
        const body = list.body as { items: QueueItemBody[]; total: number };
        expect(body.total).toBe(1);
        expect(body.items).toHaveLength(1);
        id = body.items[0]?.id ?? '';
        expect(body.items[0]?.accounts.map((a) => a.registrationNo).sort()).toStrictEqual(
          [...numbers].sort(),
        );
        const pair = await m('get', `${DUPLICATES}/${id}`, { cookie: pu4Cookie });
        expect(pair.status).toBe(200);
        expect(pair.body).toMatchObject({ status: 'open', unlink: null });
        const decided = await m('post', `${DUPLICATES}/${id}/decision`, {
          cookie: pu4Cookie,
          body: { decision: 'duplicate', reason: R1 },
        });
        expect(decided.status).toBe(200);

        // PA1: the linked pairs, the pair with the confirm of PU4, the unlink, the pair again.
        const pa1Cookie = await staffLogin(w, m, pa1);
        const linked = await m('get', `${DUPLICATES}?status=duplicate`, { cookie: pa1Cookie });
        expect(linked.status).toBe(200);
        expect((linked.body as { items: QueueItemBody[] }).items.map((item) => item.id)).toEqual([
          id,
        ]);
        const read = await m('get', `${DUPLICATES}/${id}`, { cookie: pa1Cookie });
        expect(read.status).toBe(200);
        expect(read.body).toMatchObject({
          status: 'duplicate',
          decision: { decision: 'duplicate', reason: R1, decidedBy: { name: pu4.account.name } },
          unlink: null,
        });
        const unlinked = await m('post', `${DUPLICATES}/${id}/unlink`, {
          cookie: pa1Cookie,
          body: UL1,
        });
        expect(unlinked.status).toBe(200);
        expect(unlinked.body).toMatchObject({ status: 'not_duplicate', stillLinked: false });
        const after = await m('get', `${DUPLICATES}/${id}`, { cookie: pa1Cookie });
        expect(after.status).toBe(200);
        expect(after.body).toMatchObject({
          status: 'not_duplicate',
          decision: { decision: 'duplicate', reason: R1 },
          unlink: {
            reasonCode: 'different_person',
            reason: U1,
            unlinkedBy: { name: pa1.account.name },
          },
        });

        for (const [index, person] of ANANYA.entries()) {
          const login = await ctx.c('post', SESSION, {
            body: { login: numbers[index], password: P1 },
            ip: person.ip,
          });
          expect(login.status).toBe(200);
        }
      } finally {
        await job.stop();
      }

      await expectChainOk(w);
      // The events of the entry, in the order of id.
      const events = await w.central(
        async (c) =>
          (
            await c.query<{ action: string; actor_id: string | null }>(
              'select action, actor_id::text as actor_id from public.audit_event where object_id = $1 order by id',
              [id],
            )
          ).rows,
      );
      const wanted: [string, string][] = [
        ['duplicate.read', actors.pu4],
        ['duplicate.decide', actors.pu4],
        ['duplicate.read', actors.pa1],
        ['duplicate.unlink', actors.pa1],
      ];
      let next = 0;
      for (const event of events) {
        const want = wanted[next];
        if (want === undefined) break;
        if (event.action === want[0] && event.actor_id === want[1]) next += 1;
      }
      expect(next, 'the sub-sequence of the audit actions of the entry').toBe(wanted.length);
    },
    FLOW_TIMEOUT_MS,
  );
});
