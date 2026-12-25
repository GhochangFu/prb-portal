// The error cases of the audit routes (R1-28, design §14 point 1, §16): the export permission, a
// drive database that does not answer, a refused or failed read with no audit event, a read with
// no audit event gives no data, and no log line has an audit value.
import { describe, expect, it } from 'vitest';
import type pg from 'pg';
import {
  CENTRAL_DB,
  CHAINS,
  EVENTS,
  EXPORT,
  R4,
  SEQUENCE_FLOOR,
  databaseOf,
  useAuditViewWorld,
  type AuditViewWorld,
} from './audit-view-world.js';
import {
  STAFF_COOKIE,
  eventsOf,
  expectError,
  expectNoSecret,
  records,
  withBlockedAudit,
} from './staff-world.js';
import { expectNotInText } from './helpers.js';

const world = useAuditViewWorld();

async function readActions(w: AuditViewWorld): Promise<string[]> {
  return (await w.auditEvents())
    .filter((event) => Number(event.id) >= SEQUENCE_FLOOR)
    .map((event) => String(event.action))
    .filter((action) => action.startsWith('audit.'));
}

// A superuser session that holds an access exclusive lock on public.audit_event (or audit_change)
// of the database until release (a read of the table waits for it).
async function lockAuditEvent(
  w: AuditViewWorld,
  database: string,
  table: 'audit_event' | 'audit_change' = 'audit_event',
): Promise<{ client: pg.Client; release(): Promise<void> }> {
  const client = await w.pg.admin(database);
  await client.query('begin');
  if (table === 'audit_event') {
    await client.query('lock table public.audit_event in access exclusive mode');
  } else {
    await client.query('lock table public.audit_change in access exclusive mode');
  }
  let released = false;
  return {
    client,
    async release() {
      if (released) return;
      released = true;
      try {
        await client.query('rollback');
      } finally {
        await client.end();
      }
    },
  };
}

// The answer of the request, or (when it has not come after waitMs) the release of the locks and
// then the answer: a read with no statement limit does not hang the test.
async function answerOrRelease<T>(
  pending: PromiseLike<T>,
  waitMs: number,
  release: () => Promise<void>,
): Promise<T> {
  const settled = Promise.resolve(pending);
  const timer = new Promise<'waiting'>((resolve) => {
    setTimeout(() => {
      resolve('waiting');
    }, waitMs);
  });
  if ((await Promise.race([settled, timer])) === 'waiting') await release();
  return settled;
}

describe('the error cases of the audit routes', () => {
  it('R1-28 gate: a read that passes its statement limit gives 503, 1 log line, and its connection is free again', async () => {
    const w = world();
    await w.seedAE();
    // A lowered limit (the test option): 300 ms for a read, 600 ms for a statement of the export.
    const m = await w.m({ auditTimeouts: { readMs: 300, exportMs: 600 } });
    const cookie = await w.login(m, await w.account('SA1'));
    const central = await lockAuditEvent(w, CENTRAL_DB);
    const drive = await lockAuditEvent(w, databaseOf('kpsi26'));
    const release = async (): Promise<void> => {
      await central.release();
      await drive.release();
    };
    // More reads than the connections of each pool (4 central, 2 drive): a connection of a read
    // that timed out is free for the next read.
    const paths = [
      ...Array.from({ length: 5 }, () => `${EVENTS}?${R4}`),
      `${EVENTS}/102`,
      `${EXPORT}?${R4}`,
      ...Array.from({ length: 3 }, () => `${EVENTS}?db=kpsi26&${R4}`),
      `${EVENTS}/1?db=kpsi26`,
    ];
    try {
      for (const path of paths) {
        const started = Date.now();
        const res = await answerOrRelease(m.send('get', path, { cookie }), 5000, release);
        expect(Date.now() - started, path).toBeLessThan(5000);
        expectError(res, 503, 'audit_database_unavailable');
        for (const word of ['statement', 'timeout', '57014', 'canceling']) {
          expectNotInText(res.text, word, `${path} ${word}`);
        }
        expect(res.headers['content-disposition']).toBeUndefined();
        const own = records(m).filter((line) => line.requestId === res.headers['x-request-id']);
        expect(
          own.filter((line) => line.event === 'audit_view_statement_timeout'),
          path,
        ).toHaveLength(1);
        expect(
          own.filter((line) => line.event === 'audit_view_read_error'),
          path,
        ).toEqual([]);
      }
      // No query of the audit read pools is still running on the servers.
      for (const lock of [central, drive]) {
        const running = await lock.client.query<{ n: string }>(
          "select count(*)::text as n from pg_catalog.pg_stat_activity where usename = 'prb_admin' and state <> 'idle' and pid <> pg_catalog.pg_backend_pid()",
        );
        expect(running.rows[0]?.n).toBe('0');
      }
    } finally {
      await release();
    }
    expect(await readActions(w)).toEqual([]);
    for (const path of [`${EVENTS}?${R4}`, `${EVENTS}?db=kpsi26&${R4}`, `${EXPORT}?${R4}`]) {
      const res = await m.send('get', path, { cookie });
      expect(res.status, path).toBe(200);
    }
  }, 120_000);

  it('TC-R1-28-06: a PRB admin reads the audit log and cannot export it', async () => {
    const w = world();
    await w.seedAE();
    const { m, cookie } = await w.signedIn('PA1');
    for (const path of [`${EVENTS}?${R4}`, `${EVENTS}/102`, CHAINS]) {
      const res = await m.send('get', path, { cookie });
      expect(res.status, path).toBe(200);
    }
    const res = await m.send('get', `${EXPORT}?${R4}`, { cookie });
    expectError(res, 403, 'forbidden');
    expect(String(res.headers['content-type'])).toMatch(/^application\/json/);
    expect(res.headers['content-disposition']).toBeUndefined();
    expect(res.text).not.toContain('id,recorded_at');
    expect((await readActions(w)).sort()).toEqual([
      'audit.chain_status_read',
      'audit.event_read',
      'audit.list_read',
    ]);
  });

  it('TC-R1-28-25: a drive database that does not answer gives 503 and no detail', async () => {
    const w = world();
    await w.addClosedDrive('kpc26');
    const { m, cookie } = await w.signedIn('SA1');
    const password = decodeURIComponent(new URL(w.pg.appUrl).password);
    const requestIds: string[] = [];
    for (const path of [
      `${EVENTS}?db=kpc26&${R4}`,
      `${EVENTS}/1?db=kpc26`,
      `${EXPORT}?db=kpc26&${R4}`,
    ]) {
      const started = Date.now();
      const res = await m.send('get', path, { cookie });
      expect(Date.now() - started, path).toBeLessThan(10_000);
      expectError(res, 503, 'audit_database_unavailable');
      requestIds.push(String(res.headers['x-request-id']));
      for (const word of ['127.0.0.1', 'ECONNREFUSED', 'port']) {
        expectNotInText(res.text, word, `${path} ${word}`);
      }
      const lines = eventsOf(m, 'audit_view_database_unavailable').filter(
        (line) => line.requestId === res.headers['x-request-id'],
      );
      expect(lines, path).toHaveLength(1);
      expect(lines[0]?.driveCode).toBe('kpc26');
    }
    for (const line of m.logs.lines) {
      expect(line).not.toContain('postgres://');
      expect(line).not.toContain(password);
    }
    // The route list of the start log has the path /admin/v1/me/password: the word is checked in
    // the lines of the 3 requests.
    for (const line of records(m).filter((one) => requestIds.includes(String(one.requestId)))) {
      expect(JSON.stringify(line)).not.toContain('password');
    }
    expect(await readActions(w)).toEqual([]);
    const central = await m.send('get', `${EVENTS}?db=central&${R4}`, { cookie });
    expect(central.status).toBe(200);
  });

  it('TC-R1-28-43: a refused or failed read writes no audit event', async () => {
    const w = world();
    await w.seedAE();
    await w.seedBulk('central', {
      firstId: 200_000,
      count: 100_001,
      from: '2026-12-08T06:00:00.000Z',
      to: '2026-12-08T10:00:00.000Z',
    });
    await w.addClosedDrive('kpc26');
    const sa1 = await w.signedIn('SA1');
    const pu1 = await w.signedIn('PU1');
    const pa1 = await w.signedIn('PA1');
    const m = sa1.m;
    const page = await m.send('get', `${EVENTS}?${R4}&limit=1`, { cookie: sa1.cookie });
    const cursor = (page.body as { nextCursor: string }).nextCursor;
    const flipped = `${cursor.slice(0, -1)}${cursor.endsWith('0') ? '1' : '0'}`;
    const before = await w.auditCounts();

    const routes = [`${EVENTS}?${R4}`, `${EVENTS}/102`, `${EXPORT}?${R4}`, CHAINS];
    const sent: [string, string | undefined, number][] = [
      ...routes.map((path): [string, string | undefined, number] => [path, undefined, 401]),
      ...routes.map((path): [string, string | undefined, number] => [path, pu1.cookie, 403]),
      [`${EXPORT}?${R4}`, pa1.cookie, 403],
      [`${EVENTS}?from=yesterday&to=2026-12-08T10:00:00.000Z`, sa1.cookie, 400],
      [`${EVENTS}?${R4}&limit=1&cursor=${encodeURIComponent(flipped)}`, sa1.cookie, 400],
      [`${EVENTS}?${R4}&db=zz99`, sa1.cookie, 404],
      [`${EVENTS}?db=kpc26&${R4}`, sa1.cookie, 503],
      [`${EVENTS}/abc`, sa1.cookie, 400],
      [`${EVENTS}/999999`, sa1.cookie, 404],
      [`${EXPORT}?${R4}`, sa1.cookie, 422],
    ];
    for (const [path, cookie, status] of sent) {
      const res = await m.send('get', path, cookie === undefined ? {} : { cookie });
      expect(res.status, path).toBe(status);
    }
    expect(await w.auditCounts()).toEqual(before);
  }, 180_000);

  it('TC-R1-28-44: a read with no audit event gives 500 and no data', async () => {
    const w = world();
    await w.seedAE();
    await w.seedAD();
    const { m, cookie } = await w.signedIn('SA1');
    const requests: [string, string][] = [
      [`${EVENTS}?${R4}`, 'audit.list_read'],
      [`${EVENTS}/102`, 'audit.event_read'],
      [`${EVENTS}?db=kpsi26&${R4}`, 'audit.list_read'],
      [`${EXPORT}?${R4}`, 'audit.export'],
      [CHAINS, 'audit.chain_status_read'],
    ];
    for (const [path, action] of requests) {
      const res = await withBlockedAudit(w, action, () => m.send('get', path, { cookie }));
      expectError(res, 500, 'internal_error');
      for (const word of [
        'items',
        'chains',
        'id,recorded_at',
        'audit_event',
        'permission denied',
        'insert',
      ]) {
        expectNotInText(res.text, word, `${path} ${word}`);
      }
      expect(res.headers['content-disposition']).toBeUndefined();
      const lines = records(m).filter(
        (line) =>
          line.requestId === res.headers['x-request-id'] && typeof line.errorName === 'string',
      );
      expect(lines, path).toHaveLength(1);
    }
  });

  it('TC-R1-28-39: no log line has an audit value, a CSV line or a session token', async () => {
    const w = world();
    await w.seedAE();
    await w.seedINJ();
    const { m, cookie } = await w.signedIn('SA1');
    const token = cookie.slice(`${STAFF_COOKIE}=`.length);
    for (const path of [
      `${EVENTS}?${R4}`,
      `${EVENTS}/102`,
      `${EVENTS}/105`,
      `${EXPORT}?${R4}`,
      CHAINS,
    ]) {
      const res = await m.send('get', path, { cookie });
      expect(res.status, path).toBe(200);
    }
    const text = m.logs.lines.join('\n');
    for (const word of ['prb_user', 'শেখ রহমান', 'HYPERLINK', 'staff.role_change,staff']) {
      expect(text, word).not.toContain(word);
    }
    expectNoSecret(text, [token]);
  });
  it('R1-28 review fix 2: 1 export at a time for each database; the reads still work while it runs', async () => {
    const w = world();
    await w.seedAE();
    await w.seedAD();
    const { m, cookie } = await w.signedIn('SA1');
    // The lock holds the count of the first export of the database log of kpsi26: the export holds
    // 1 connection of the drive pool (2 connections) in its transaction.
    const lock = await lockAuditEvent(w, databaseOf('kpsi26'), 'audit_change');
    const path = `${EXPORT}?db=kpsi26&source=change&${R4}`;
    let first: ReturnType<typeof m.send> | undefined;
    try {
      first = m.send('get', path, { cookie });
      void first.then(
        () => undefined,
        () => undefined,
      );
      let waiting = 0;
      for (let i = 0; i < 100 && waiting === 0; i += 1) {
        await new Promise((resolve) => setTimeout(resolve, 50));
        // PostgreSQL keeps 1 view of the activity for each transaction, so each poll clears it.
        await lock.client.query('select pg_catalog.pg_stat_clear_snapshot()');
        const result = await lock.client.query<{ n: number }>(
          "select count(*)::int as n from pg_catalog.pg_stat_activity where usename = 'prb_admin' and wait_event_type = 'Lock'",
        );
        waiting = result.rows[0]?.n ?? 0;
      }
      expect(waiting).toBe(1);

      // A second export of the same database: 429, no file and no audit event.
      for (const second of [path, `${EXPORT}?db=kpsi26&${R4}`]) {
        const started = Date.now();
        const res = await answerOrRelease(m.send('get', second, { cookie }), 3000, () =>
          lock.release(),
        );
        expect(Date.now() - started, second).toBeLessThan(3000);
        expectError(res, 429, 'audit_export_in_progress');
        expect(res.headers['content-disposition']).toBeUndefined();
      }
      // The list and the detail of the same database still answer, and an export of another
      // database runs.
      for (const read of [
        `${EVENTS}?db=kpsi26&${R4}`,
        `${EVENTS}/1?db=kpsi26`,
        `${EXPORT}?${R4}`,
      ]) {
        const started = Date.now();
        const res = await answerOrRelease(m.send('get', read, { cookie }), 3000, () =>
          lock.release(),
        );
        expect(Date.now() - started, read).toBeLessThan(3000);
        expect(res.status, read).toBe(200);
      }
    } finally {
      await lock.release();
    }
    const done = await first;
    expect(done.status).toBe(200);
    const exports = await w.auditEvents('audit.export');
    expect(
      exports.map((event) => (event.new_value as { filter: { db: string } }).filter.db),
    ).toEqual(['central', 'kpsi26']);
    // After the end of the first export, the next export of kpsi26 runs.
    const next = await m.send('get', path, { cookie });
    expect(next.status).toBe(200);
  }, 60_000);
});
