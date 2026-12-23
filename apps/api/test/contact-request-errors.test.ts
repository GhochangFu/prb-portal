// The contact change by staff when PostgreSQL or Redis does not answer (R1-105, design section 16):
// 500 or 503 with only the error code and the request ID, no change, no code taken and no limit
// skipped (fail closed). After the restart each step works. The apps reach PostgreSQL through a
// small TCP proxy of the test: its stop closes the port and each connection.
import { connect, createServer, type Server as TcpServer, type Socket } from 'node:net';
import type { PairedCodeService } from '@prb/notify';
import type request from 'supertest';
import { afterEach, describe, expect, it } from 'vitest';
import type { AddressLimit } from '../src/contact-request/candidate/address-limit.store.js';
import {
  CONTACT_ADDRESS_LIMIT,
  CONTACT_PAIR_CODES,
} from '../src/contact-request/candidate/tokens.js';
import { sessionCookiesOf, type ApiApp } from './account-world.js';
import {
  atSeconds,
  create,
  createBody,
  useContactAdminWorld,
  type ContactAdminWorld,
  type Signed,
  type StaffApiApp,
} from './contact-request-admin-world.js';
import {
  A1,
  A2,
  E1,
  N1,
  PERSON_1,
  PROOF,
  contactOf,
  openFor,
  postCodes,
  postComplete,
  requestState,
  sendCodes,
  tables,
  type SentCodes,
} from './contact-request-world.js';
import { UUID_V4, expectNoSecret } from './helpers.js';
import { runtimeOf } from './login-lock-world.js';

const world = useContactAdminWorld();

const TIMEOUT = 120_000;
const N2 = '9876522222';
const SECRETS = [A1.mobile, A1.email, A2.mobile, A2.email, N1, N2, E1, PROOF];
const WAITING = { state: 'waiting', endReason: null };

const closers: (() => Promise<unknown>)[] = [];
afterEach(async () => {
  for (const close of closers.splice(0)) await close();
});

interface Proxy {
  url: string;
  stop(): Promise<void>;
  start(): Promise<void>;
}

// A TCP proxy on 127.0.0.1 before the server of the URL.
async function proxyOf(target: string): Promise<Proxy> {
  const to = new URL(target);
  const sockets = new Set<Socket>();
  const keep = (socket: Socket): void => {
    sockets.add(socket);
    socket.on('error', () => socket.destroy());
    socket.on('close', () => sockets.delete(socket));
  };
  const server: TcpServer = createServer((client) => {
    const upstream = connect(Number(to.port), to.hostname);
    keep(client);
    keep(upstream);
    client.on('close', () => upstream.destroy());
    upstream.on('close', () => client.destroy());
    client.pipe(upstream);
    upstream.pipe(client);
  });
  const listen = (port: number): Promise<void> =>
    new Promise((resolve, reject) => {
      server.once('error', reject);
      server.listen(port, '127.0.0.1', () => {
        server.off('error', reject);
        resolve();
      });
    });
  await listen(0);
  const address = server.address();
  if (address === null || typeof address === 'string') throw new Error('no port');
  const { port } = address;
  const stop = (): Promise<void> =>
    new Promise((resolve) => {
      server.close(() => {
        resolve();
      });
      for (const socket of sockets) socket.destroy();
    });
  closers.push(() => (server.listening ? stop() : Promise.resolve()));
  const url = new URL(target);
  url.hostname = '127.0.0.1';
  url.port = String(port);
  return { url: url.href, stop, start: () => listen(port) };
}

interface Given {
  m: StaffApiApp;
  c: ApiApp;
  pa1: Signed;
  a1: string;
  a2: string;
  rm: string;
  sent: SentCodes;
}

// RM of A1 with its 2 codes, A2 with no request, and PA1 with a recent second factor.
async function given(w: ContactAdminWorld): Promise<Given> {
  const a1 = await w.candidate('A1');
  const a2 = await w.candidate('A2');
  const m = await w.admin();
  const pa1 = await w.signedIn(m, 'PA1');
  const c = await w.c();
  const rm = await openFor(w, a1, 'mobile');
  const sent = await sendCodes(w, c, PERSON_1);
  return { m, c, pa1, a1: a1.id, a2: a2.id, rm: rm.id, sent };
}

// The 3 steps while the server does not answer.
function stepsOf(g: Given): [string, () => Promise<request.Response>][] {
  return [
    ['create', () => create(g.m, g.pa1.cookie, createBody(g.a2, 'mobile', { newMobile: N2 }))],
    ['codes', () => postCodes(g.c, PERSON_1)],
    ['complete', () => postComplete(g.c, PERSON_1, g.sent)],
  ];
}

// 500 or 503 with only the error code and the request ID.
function expectOnlyCode(name: string, res: request.Response): void {
  expect([500, 503], `${name} ${String(res.status)}`).toContain(res.status);
  const { error, requestId, ...rest } = res.body as Record<string, unknown>;
  expect(rest, name).toStrictEqual({});
  expect(error, name).toMatch(/^[a-z_]+$/);
  expect(requestId, name).toMatch(UUID_V4);
  // A codes request of a new device can set the device cookie of the bot check; no session starts.
  expect(sessionCookiesOf(res), name).toEqual([]);
}

// Each step works: the create for A2, and the codes and the completion of RM.
async function expectAllWorks(w: ContactAdminWorld, g: Given, cookie: string): Promise<void> {
  const made = await create(g.m, cookie, createBody(g.a2, 'mobile', { newMobile: N2 }));
  expect(made.status, made.text).toBe(201);
  const done = await postComplete(g.c, PERSON_1, await sendCodes(w, g.c, PERSON_1));
  expect(done.status, done.text).toBe(204);
  expect(await contactOf(w, g.a1)).toMatchObject({ mobile: N1, email: A1.email });
  expect(await requestState(w, g.rm)).toEqual({ state: 'completed', endReason: null });
}

// The clients of the apps connect again with a delay: waits until the 2 servers answer to the health
// check of each app and to each Redis client of its runtime.
async function untilReady(g: Given): Promise<void> {
  const limit = { timeout: 30_000, interval: 200 };
  for (const app of [g.m, g.c]) {
    await expect.poll(async () => (await app.send('get', '/health')).status, limit).toBe(200);
  }
  const staff = g.m.runtime();
  const candidate = runtimeOf(g.c);
  for (const client of [staff.redis, staff.queueRedis, candidate.redis, candidate.queueRedis]) {
    await expect.poll(() => client.status, limit).toBe('ready');
  }
}

describe('the contact change by staff with no answer of a server', () => {
  it(
    'TC-R1-105-65 (a) PostgreSQL does not answer: only an error code, nothing changes, and each step works after the restart',
    async () => {
      const w = world();
      const direct = { appUrl: w.pg.appUrl, adminGroupUrl: w.pg.adminGroupUrl };
      const proxy = await proxyOf(direct.appUrl);
      // The admin group has its own login (R1-117).
      const admin = new URL(direct.adminGroupUrl);
      admin.host = new URL(proxy.url).host;
      let g: Given;
      // The apps read the URL at their start; the helpers of the world keep the direct one.
      Object.assign(w.pg, { appUrl: proxy.url, adminGroupUrl: admin.toString() });
      try {
        g = await given(w);
      } finally {
        Object.assign(w.pg, direct);
      }
      const before = await tables(w);
      const counts = await w.auditCounts();
      const jobs = await w.jobPayloads();

      await proxy.stop();
      for (const [name, step] of stepsOf(g)) expectOnlyCode(name, await step());
      expect(await tables(w)).toEqual(before);
      expect(await w.auditCounts()).toEqual(counts);
      expect(await w.jobPayloads()).toHaveLength(jobs.length);
      expect(await requestState(w, g.rm)).toEqual(WAITING);
      for (const app of [g.m, g.c]) {
        expectNoSecret(app.logs.text, [...SECRETS, g.sent.mobileCode, g.sent.emailCode]);
      }

      await proxy.start();
      await untilReady(g);
      // After the wait for new codes.
      atSeconds(w, 61);
      await expectAllWorks(w, g, g.pa1.cookie);
    },
    TIMEOUT,
  );

  it(
    'TC-R1-105-65 (b) Redis does not answer: no code is accepted, no limit is skipped, and each step works after the restart',
    async () => {
      const w = world();
      const g = await given(w);
      const before = await tables(w);
      const counts = await w.auditCounts();

      await w.ra.stopServer();
      try {
        for (const [name, step] of stepsOf(g)) expectOnlyCode(name, await step());
        // The right codes give no completion, and the address limit passes no request.
        for (let i = 0; i < 3; i += 1) {
          expectOnlyCode('complete', await postComplete(g.c, PERSON_1, g.sent));
          expectOnlyCode('codes', await postCodes(g.c, PERSON_1));
        }
        // Each part refuses by itself: the address limit, and the check of the codes.
        const limit = g.c.app.get<AddressLimit>(CONTACT_ADDRESS_LIMIT, { strict: false });
        await expect(limit.take('203.0.113.70')).rejects.toThrow();
        const pairs = g.c.app.get<PairedCodeService>(CONTACT_PAIR_CODES, { strict: false });
        await expect(
          pairs.take({
            key: g.rm,
            accountKey: 'a'.repeat(64),
            target: { requestId: g.rm, mobile: N1, email: A1.email },
            mobileCode: g.sent.mobileCode,
            emailCode: g.sent.emailCode,
          }),
        ).rejects.toThrow();
        expect(await tables(w)).toEqual(before);
        expect(await w.auditCounts()).toEqual(counts);
        expect(await requestState(w, g.rm)).toEqual(WAITING);
        for (const app of [g.m, g.c]) {
          expectNoSecret(app.logs.text, [...SECRETS, g.sent.mobileCode, g.sent.emailCode]);
        }
      } finally {
        await w.ra.startServer();
      }

      await untilReady(g);
      // The new Redis has no session: PA1 signs in again.
      atSeconds(w, 61);
      await expectAllWorks(w, g, await w.again(g.m, g.pa1.seeded));
    },
    TIMEOUT,
  );
});
