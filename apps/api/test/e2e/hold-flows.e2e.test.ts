// The full API flow of a hold (R1-68, plan edit E9): link, hold, release over HTTP. C and M listen
// on free ports of 127.0.0.1, and each step of the flow is a fetch. The 3 jobs run as the worker
// runs them: timers call runDuplicateCheckJob, runHoldCheckJob and runSummaryCopy each 200 ms. The
// apps and the jobs use the fake clock of the world W68, so that the TOTP code comes from the test.
// The accounts A1 and A2 (with their drafts D4z on Z0) are the Given of the world.
import type { AddressInfo, Server } from 'node:net';
import { checklistDigestOf, type DraftView } from '@prb/application';
import { checkAuditChain, type AuditTable } from '@prb/audit';
import { runDuplicateCheckJob } from '@prb/duplicates';
import { runHoldCheckJob } from '@prb/holds';
import { runSummaryCopy } from '@prb/summary';
import { driveDb } from '@prb/test-world';
import { describe, expect, it } from 'vitest';
import { fetchSender, sessionCookie, type Send } from '../account-flows.js';
import { SESSION } from '../account-world.js';
import { APP } from '../draft-world.js';
import { DUPLICATES, ORIGIN_M, R1, type Seeded } from '../duplicate-world.js';
import { APPLICATIONS } from '../applications-world.js';
import { HOLDS, RD, Z0, useHoldWorld, type HoldAccount, type HoldWorld } from '../hold-world.js';
import { B0, SUBMIT } from '../submit-world.js';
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

const world = useHoldWorld();

const CENTRAL = 'prb_central';
const TABLES: readonly AuditTable[] = ['audit_event', 'audit_change'];
const JOB_EVERY_MS = 200;
const WAIT_EVERY_MS = 100;
const WAIT_MS = 10_000;
const FLOW_TIMEOUT_MS = 120_000;
const SILENT = { info: () => undefined, error: () => undefined };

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

// A send to M with fetch: the Origin of the console and X-Forwarded-For IPA.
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

function tokenOf(res: MAnswer, pattern: RegExp): string {
  const tokens = res.cookies.map((text) => pattern.exec(text)?.[1]).filter((t) => t !== undefined);
  expect(tokens).toHaveLength(1);
  return tokens[0] ?? '';
}

// The staff login over HTTP: the password, then the TOTP code of the clock. Gives the Cookie text.
async function staffLogin(w: HoldWorld, m: MSend, seeded: Seeded): Promise<string> {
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

// The 3 jobs of the worker on timers. stop() ends the timers and waits for the running jobs.
interface Jobs {
  stop(): Promise<void>;
}

function startJobs(w: HoldWorld): Jobs {
  const timers: ReturnType<typeof setInterval>[] = [];
  const running: Promise<unknown>[] = [];
  const every = (job: () => Promise<unknown>): void => {
    let busy = false;
    timers.push(
      setInterval(() => {
        if (busy) return;
        busy = true;
        const run = job().finally(() => {
          busy = false;
        });
        running.push(run.catch(() => undefined));
      }, JOB_EVERY_MS),
    );
  };
  const deps = { centralDatabaseUrl: w.pg.appUrl, logger: w.workerLog, now: () => w.now() };
  every(() => runDuplicateCheckJob(deps));
  every(() => runHoldCheckJob(deps));
  every(() => runSummaryCopy({ centralDatabaseUrl: w.pg.appUrl, logger: SILENT }));
  return {
    async stop() {
      for (const timer of timers) clearInterval(timer);
      await Promise.all(running);
    },
  };
}

// Waits (each 100 ms, at most 10 s) until the check gives true.
async function until(what: string, check: () => Promise<boolean>): Promise<void> {
  const deadline = Date.now() + WAIT_MS;
  for (;;) {
    if (await check()) return;
    if (Date.now() > deadline) throw new Error(`the wait ended: ${what}`);
    await pause(WAIT_EVERY_MS);
  }
}

// The work rows of the duplicate check that no run processed yet.
function pendingDuplicateWork(w: HoldWorld): Promise<number> {
  return w.central(
    async (c) =>
      (
        await c.query<{ n: number }>(
          'select count(*)::int as n from public.duplicate_check_work where processed_at is null',
        )
      ).rows[0]?.n ?? 0,
  );
}

// The work rows of the hold check that no run processed yet.
function pendingHoldWork(w: HoldWorld): Promise<number> {
  return w.central(
    async (c) =>
      (
        await c.query<{ n: number }>(
          'select count(*)::int as n from public.hold_check_work where processed_at is null',
        )
      ).rows[0]?.n ?? 0,
  );
}

function summaryState(w: HoldWorld, applicationNo: string): Promise<string | undefined> {
  return w.central(
    async (c) =>
      (
        await c.query<{ application_state: string }>(
          'select application_state from public.candidate_summary where drive_code = $1 and application_no = $2 and deleted = false',
          [Z0, applicationNo],
        )
      ).rows[0]?.application_state,
  );
}

// The candidate login over HTTP: gives the Cookie text.
async function login(c: Send, account: HoldAccount): Promise<string> {
  const res = await c('post', SESSION, {
    body: { login: account.mobile, password: account.password },
  });
  expect(res.status, res.text).toBe(200);
  return sessionCookie(res);
}

// The final submit over HTTP with the digest of the view of the draft (as the preview sends it).
async function submitOver(c: Send, cookie: string, account: HoldAccount): Promise<string> {
  const view = await c('get', APP(Z0), { cookie });
  expect(view.status, view.text).toBe(200);
  const res = await c('post', SUBMIT(Z0), {
    cookie,
    body: { ...B0(account.version), checklistDigest: checklistDigestOf(view.body as DraftView) },
  });
  expect(res.status, res.text).toBe(200);
  return (res.body as { applicationNo: string }).applicationNo;
}

interface ListEntry {
  driveCode: string;
  applicationNo: string | null;
  state: string;
  nextAction: { kind: string };
}

async function entryOf(c: Send, cookie: string): Promise<ListEntry | undefined> {
  const res = await c('get', APPLICATIONS, { cookie });
  expect(res.status, res.text).toBe(200);
  return (res.body as { applications: ListEntry[] }).applications.find(
    (one) => one.driveCode === Z0,
  );
}

describe('the full API flow of a hold', () => {
  it(
    'TC-R1-68-82 link, hold, release: the candidate sees In process, then the complete state',
    async () => {
      const w = world();
      const a1 = await w.account('A1');
      const a2 = await w.account('A2');
      const cApp = await w.capp();
      const c = fetchSender(await baseOf(cApp.app, () => cApp.app.getHttpServer()));
      const pu4 = await w.seedStaff('PU4');
      const pa1 = await w.seedStaff('PA1');
      const m = mSender(await baseOf(pu4.m.app, () => pu4.m.server));
      const jobs = startJobs(w);
      try {
        // A1 and A2 submit on Z0 (no link yet): both are complete.
        w.t(0);
        const c1 = await login(c, a1);
        expect(await submitOver(c, c1, a1)).toBe('TN240000001');
        w.t(60);
        const c2 = await login(c, a2);
        expect(await submitOver(c, c2, a2)).toBe('TN240000002');
        await until('the copy of the 2 submits', async () => {
          const states = [
            await summaryState(w, 'TN240000001'),
            await summaryState(w, 'TN240000002'),
          ];
          return states.every((state) => state === 'submitted');
        });
        expect((await entryOf(c, c1))?.nextAction.kind).toBe('download');
        expect((await entryOf(c, c2))?.nextAction.kind).toBe('download');

        // PU4 confirms the pair with R1 (the queue of R1-08 over HTTP).
        await until('the duplicate check of the 2 accounts', async () => {
          return (await pendingDuplicateWork(w)) === 0;
        });
        w.t(120);
        const puCookie = await staffLogin(w, m, pu4.seeded);
        const list = await m('get', DUPLICATES, { cookie: puCookie });
        expect(list.status).toBe(200);
        const items = (
          list.body as { items: { id: string; accounts: { registrationNo: string }[] }[] }
        ).items;
        const regs = [await w.reg(a1), await w.reg(a2)].sort();
        const item = items.find(
          (one) =>
            JSON.stringify(one.accounts.map((a) => a.registrationNo).sort()) ===
            JSON.stringify(regs),
        );
        if (item === undefined) throw new Error('no queue entry of the pair');
        const linked = await m('post', `${DUPLICATES}/${item.id}/decision`, {
          cookie: puCookie,
          body: { decision: 'duplicate', reason: R1 },
        });
        expect(linked.status).toBe(200);

        // The worker holds the later application; the copy brings held to the summary.
        await until('the hold check and the copy of held', async () => {
          return (
            (await pendingHoldWork(w)) === 0 && (await summaryState(w, 'TN240000002')) === 'held'
          );
        });
        const held = await entryOf(c, c2);
        expect(held?.state).toBe('held');
        expect(held?.nextAction).toStrictEqual({ kind: 'none' });
        expect((await entryOf(c, c1))?.nextAction.kind).toBe('download');

        // PA1 reads the queue of Z0 and releases the hold with RD.
        w.t(180);
        const paCookie = await staffLogin(w, m, pa1.seeded);
        const queue = await m('get', HOLDS(Z0), { cookie: paCookie });
        expect(queue.status).toBe(200);
        const holds = (queue.body as { items: { id: string; held: { applicationNo: string } }[] })
          .items;
        expect(holds).toHaveLength(1);
        expect(holds[0]?.held.applicationNo).toBe('TN240000002');
        const decided = await m('post', `${HOLDS(Z0)}/${holds[0]?.id ?? ''}/decision`, {
          cookie: paCookie,
          body: { decision: 'release', reason: RD },
        });
        expect(decided.status).toBe(200);

        await until('the copy of the release', async () => {
          return (await summaryState(w, 'TN240000002')) === 'submitted';
        });
        expect((await entryOf(c, c2))?.nextAction.kind).toBe('download');
      } finally {
        await jobs.stop();
      }

      await w.pg.link(driveDb(Z0));
      for (const database of [CENTRAL, driveDb(Z0)]) {
        for (const table of TABLES) {
          const result = await checkAuditChain({ url: w.pg.appUrl, database, table });
          expect(result, `${database} ${table}`).toMatchObject({
            status: 'ok',
            firstBrokenSeq: null,
            reason: null,
          });
        }
      }
    },
    FLOW_TIMEOUT_MS,
  );
});
