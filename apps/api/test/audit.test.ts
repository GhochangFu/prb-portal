// TC-R1-03-46 to -48: the API takes the actor of an audit row from the session, and the IP
// address from the connection (with TRUST_PROXY_HOPS). The body and the headers of the browser
// never set them. A caller without a login changes nothing.
import type { INestApplication } from '@nestjs/common';
import { type AuditWorld, driveDb, startAuditWorld, withAdmin } from '@prb/test-world';
import type { Kysely } from 'kysely';
import request from 'supertest';
import { afterAll, afterEach, beforeAll, describe, expect, inject, it } from 'vitest';
import { createApp } from '../src/app.factory.js';
import { auditTestModule, sessionGuard, TestSessionGuard } from './audit-fixtures.js';
import { LogCapture, testConfig, UUID_V4 } from './helpers.js';

const urls = { postgresUrl: inject('postgresUrl'), redisUrl: inject('redisUrl') };
const DRIVE_A = driveDb('drive_a');
const CLIENT_IPS = ['127.0.0.1', '::ffff:127.0.0.1'];
// The admin group refuses a request that changes data from another site (R1-07).
const CONSOLE_ORIGIN = 'https://console.prb.example.test';

let world: AuditWorld;
let driveA: Kysely<unknown>;
const open: INestApplication[] = [];

beforeAll(async () => {
  world = await startAuditWorld();
  await world.stateA();
  driveA = world.appDb(DRIVE_A);
});

afterEach(async () => {
  await Promise.all(open.splice(0).map((a) => a.close()));
});

afterAll(async () => {
  await world.stop();
});

interface Options {
  guard?: Parameters<typeof auditTestModule>[1];
  trustProxyHops?: number;
}

async function app(options: Options = {}) {
  const logs = new LogCapture();
  const created = await createApp(
    { ...testConfig('admin', urls), trustProxyHops: options.trustProxyHops ?? 0 },
    { modules: [auditTestModule(driveA, options.guard)], logStream: logs },
  );
  await created.init();
  open.push(created);
  return { server: created.getHttpServer() as Parameters<typeof request>[0], logs };
}

interface Counts {
  application: number;
  audit_event: number;
  audit_change: number;
}

function counts(): Promise<Counts> {
  return withAdmin(world, DRIVE_A, async (client) => {
    const result = await client.query<Counts>(
      'select (select count(*) from application)::int as application, (select count(*) from audit_event)::int as audit_event, (select count(*) from audit_change)::int as audit_change',
    );
    const row = result.rows[0];
    if (row === undefined) throw new Error('no counts');
    return row;
  });
}

interface AuditRow {
  actor_id: string | null;
  actor_role: string | null;
  ip: string | null;
  device: string | null;
  request_id: string | null;
  table_name?: string; // audit_change only
}

// The rows of the audit table after the counts `before` (the ids grow).
function newRows(table: 'audit_event' | 'audit_change', before: number): Promise<AuditRow[]> {
  return withAdmin(world, DRIVE_A, async (client) => {
    const result =
      table === 'audit_event'
        ? await client.query<AuditRow>(
            'select actor_id, actor_role, host(ip) as ip, device, request_id from audit_event order by id offset $1',
            [before],
          )
        : await client.query<AuditRow>(
            'select actor_id, actor_role, host(ip) as ip, device, request_id, table_name from audit_change order by id offset $1',
            [before],
          );
    return result.rows;
  });
}

function requestIdOfLog(logs: LogCapture): unknown {
  const done = logs.lines
    .map((l) => JSON.parse(l) as Record<string, unknown>)
    .filter((l) => l.msg === 'request completed');
  expect(done).toHaveLength(1);
  return done[0]?.requestId;
}

describe('the audit context of a request', () => {
  it('TC-R1-03-46 (a) the actor comes from the session, not from a header', async () => {
    const { server, logs } = await app({ guard: TestSessionGuard });
    const before = await counts();
    const res = await request(server)
      .post('/test/audit')
      .set('Origin', CONSOLE_ORIGIN)
      .set('User-Agent', 'TestAgent/1.0')
      .set('X-Actor-Id', 'staff-999')
      .send({ name: 'Rahim Sk' });
    expect(res.status).toBe(201);

    const requestId = requestIdOfLog(logs);
    expect(requestId).toMatch(UUID_V4);
    const events = await newRows('audit_event', before.audit_event);
    expect(events).toHaveLength(1);
    const event = events[0];
    expect(event).toMatchObject({
      actor_id: 'staff-1',
      actor_role: 'prb_admin',
      device: 'TestAgent/1.0',
      request_id: requestId,
    });
    expect(CLIENT_IPS).toContain(event?.ip);
    // The data trigger reads the same context. R1-04: the insert of an application also gives a
    // row of summary_outbox; the row of application only.
    const changes = (await newRows('audit_change', before.audit_change)).filter(
      (row) => row.table_name === 'application',
    );
    expect(changes).toHaveLength(1);
    expect(changes[0]).toMatchObject({
      actor_id: 'staff-1',
      actor_role: 'prb_admin',
      ip: event?.ip,
      request_id: requestId,
    });
  });

  it('TC-R1-03-46 (b) a body with actorId and actorRole is refused and changes nothing', async () => {
    const { server } = await app({ guard: TestSessionGuard });
    const before = await counts();
    const res = await request(server)
      .post('/test/audit')
      .set('Origin', CONSOLE_ORIGIN)
      .send({ name: 'Rahim Sk', actorId: 'staff-999', actorRole: 'super_admin' });
    expect(res.status).toBe(400);
    expect(await counts()).toEqual(before);
    const found = await withAdmin(world, DRIVE_A, async (client) => {
      const result = await client.query<{ n: number }>(
        "select ((select count(*) from audit_event where actor_id = 'staff-999' or actor_role = 'super_admin') + (select count(*) from audit_change where actor_id = 'staff-999' or actor_role = 'super_admin'))::int as n",
      );
      return result.rows[0]?.n;
    });
    expect(found).toBe(0);
  });

  it('TC-R1-03-47 (a) with TRUST_PROXY_HOPS 0, X-Forwarded-For is not used', async () => {
    const { server } = await app({ guard: TestSessionGuard, trustProxyHops: 0 });
    const before = await counts();
    const res = await request(server)
      .post('/test/audit')
      .set('Origin', CONSOLE_ORIGIN)
      .set('X-Forwarded-For', '198.51.100.5')
      .send({ name: 'Rahim Sk' });
    expect(res.status).toBe(201);
    const events = await newRows('audit_event', before.audit_event);
    expect(events).toHaveLength(1);
    expect(CLIENT_IPS).toContain(events[0]?.ip);
  });

  it('TC-R1-03-47 (b) with TRUST_PROXY_HOPS 1, the address that the proxy added is used', async () => {
    const { server } = await app({ guard: TestSessionGuard, trustProxyHops: 1 });
    const before = await counts();
    const res = await request(server)
      .post('/test/audit')
      .set('Origin', CONSOLE_ORIGIN)
      .set('X-Forwarded-For', '198.51.100.5, 203.0.113.9')
      .send({ name: 'Rahim Sk' });
    expect(res.status).toBe(201);
    const events = await newRows('audit_event', before.audit_event);
    expect(events).toHaveLength(1);
    expect(events[0]?.ip).toBe('203.0.113.9');
  });

  it('TC-R1-03-47 (c) SQL text in X-Forwarded-For is not used and does nothing', async () => {
    const { server } = await app({ guard: TestSessionGuard, trustProxyHops: 1 });
    const before = await counts();
    const res = await request(server)
      .post('/test/audit')
      .set('Origin', CONSOLE_ORIGIN)
      .set('X-Forwarded-For', "1.2.3.4'); drop table audit_event; --, 203.0.113.9")
      .send({ name: 'Rahim Sk' });
    expect(res.status).toBe(201);
    const events = await newRows('audit_event', before.audit_event);
    expect(events).toHaveLength(1);
    expect(events[0]?.ip).toBe('203.0.113.9');
    const exists = await withAdmin(world, DRIVE_A, async (client) => {
      const result = await client.query<{ found: boolean }>(
        "select to_regclass('public.audit_event') is not null as found",
      );
      return result.rows[0]?.found;
    });
    expect(exists).toBe(true);
  });

  // With a hop count that is too high, req.ip is the entry of the client. If it is not an IP
  // address that PostgreSQL inet accepts, the client gets 400, not 500, and nothing is written.
  it.each([
    ['garbage', 'garbage'],
    ['an IPv6 address with a zone id', 'fe80::1%eth0'],
  ])(
    'TC-R1-03-47 (d) with TRUST_PROXY_HOPS 1, X-Forwarded-For %s gives 400 and changes nothing',
    async (_label, forwardedFor) => {
      const { server } = await app({ guard: TestSessionGuard, trustProxyHops: 1 });
      const before = await counts();
      const res = await request(server)
        .post('/test/audit')
        .set('Origin', CONSOLE_ORIGIN)
        .set('X-Forwarded-For', forwardedFor)
        .send({ name: 'Rahim Sk' });
      expect(res.status).toBe(400);
      expect(res.body).toEqual({ error: 'bad_request', requestId: res.headers['x-request-id'] });
      expect(await counts()).toEqual(before);
    },
  );

  it('TC-R1-03-47 (e) with TRUST_PROXY_HOPS 1 and no X-Forwarded-For, the connection address is used', async () => {
    const { server } = await app({ guard: TestSessionGuard, trustProxyHops: 1 });
    const before = await counts();
    const res = await request(server)
      .post('/test/audit')
      .set('Origin', CONSOLE_ORIGIN)
      .send({ name: 'Rahim Sk' });
    expect(res.status).toBe(201);
    const events = await newRows('audit_event', before.audit_event);
    expect(events).toHaveLength(1);
    expect(CLIENT_IPS).toContain(events[0]?.ip);
  });

  it('TC-R1-03-47 (f) with TRUST_PROXY_HOPS 1, an IPv6 address that the proxy added is used', async () => {
    const { server } = await app({ guard: TestSessionGuard, trustProxyHops: 1 });
    const before = await counts();
    const res = await request(server)
      .post('/test/audit')
      .set('Origin', CONSOLE_ORIGIN)
      .set('X-Forwarded-For', '198.51.100.5, 2001:db8::9')
      .send({ name: 'Rahim Sk' });
    expect(res.status).toBe(201);
    const events = await newRows('audit_event', before.audit_event);
    expect(events).toHaveLength(1);
    expect(events[0]?.ip).toBe('2001:db8::9');
  });

  it('TC-R1-03-48 a caller without login gets 401 and changes nothing', async () => {
    const { server } = await app();
    const before = await counts();
    const res = await request(server).post('/test/audit').send({ name: 'Rahim Sk' });
    expect(res.status).toBe(401);
    expect(res.body).toEqual({ error: 'unauthorized', requestId: res.headers['x-request-id'] });
    expect((res.body as { requestId: string }).requestId).toMatch(UUID_V4);
    expect(await counts()).toEqual(before);
  });

  // A public route whose session user is missing or not a valid user: auditContextOf refuses it.
  it.each([
    ['no session user', undefined],
    ['role system', { id: 'staff-1', role: 'system' }],
    ['role anonymous', { id: 'staff-1', role: 'anonymous' }],
    ['an unknown role', { id: 'staff-1', role: 'root' }],
    ['an empty id', { id: '', role: 'prb_admin' }],
    ['an id that is not text', { id: 42, role: 'prb_admin' }],
    ['a session user that is not an object', 'staff-1'],
  ])('TC-R1-03-48 (%s) gets 401 and changes nothing', async (_label, sessionUser) => {
    const { server } = await app({ guard: sessionGuard(sessionUser) });
    const before = await counts();
    const res = await request(server)
      .post('/test/audit')
      .set('Origin', CONSOLE_ORIGIN)
      .send({ name: 'Rahim Sk' });
    expect(res.status).toBe(401);
    expect(res.body).toEqual({ error: 'unauthorized', requestId: res.headers['x-request-id'] });
    expect((res.body as { requestId: string }).requestId).toMatch(UUID_V4);
    expect(await counts()).toEqual(before);
  });
});
