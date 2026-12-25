// The stream of the audit export (R1-28, design §14): the file is not held in memory, a stopped
// download leaves no open transaction, and the export is 1 snapshot.
import { request as httpRequest, type IncomingMessage } from 'node:http';
import { setFlagsFromString } from 'node:v8';
import { runInNewContext } from 'node:vm';
import { describe, expect, it } from 'vitest';
import { csvIds, openGet, rawGet, sleep } from './audit-csv.js';
import { CHAINS, EXPORT, R4, useAuditViewWorld, type AuditViewWorld } from './audit-view-world.js';
import { CONSOLE_ORIGIN, IPA, UA, records, type Row } from './staff-world.js';

const world = useAuditViewWorld();

// The gc function of V8 (the test process runs with no --expose-gc). The RSS that the test notes
// is the memory that the process holds, not the garbage of the read that the next collection
// frees.
setFlagsFromString('--expose-gc');
const gc = runInNewContext('gc') as () => void;
// The read notes the RSS (after a collection) each RSS_STEP bytes.
const RSS_STEP = 1024 * 1024;

function rss(): number {
  gc();
  return process.memoryUsage().rss;
}
const TIMEOUT = 300_000;

interface SlowRead {
  firstByteMs: number;
  lines: number;
  ids: Set<string>;
  maxRss: number;
}

// Reads the body in steps of `step` bytes with a pause of 10 ms after each step. Counts the data
// lines and their ids (the first cell) with no copy of the full body.
async function slowRead(res: IncomingMessage, started: number, step: number): Promise<SlowRead> {
  let firstByteMs = -1;
  let rest = '';
  let header = true;
  let lines = 0;
  const seen = new Set<string>();
  let maxRss = rss();
  let sinceSleep = 0;
  let sinceRss = 0;
  for await (const chunk of res) {
    const bytes = chunk as Buffer;
    if (firstByteMs < 0) firstByteMs = Date.now() - started;
    const text = rest + bytes.toString('latin1');
    const parts = text.split('\r\n');
    rest = parts.pop() ?? '';
    for (const line of parts) {
      if (header) {
        header = false;
        continue;
      }
      lines += 1;
      seen.add(line.slice(0, line.indexOf(',')));
    }
    sinceSleep += bytes.length;
    sinceRss += bytes.length;
    if (sinceRss >= RSS_STEP) {
      sinceRss = 0;
      maxRss = Math.max(maxRss, rss());
    }
    if (sinceSleep >= step) {
      sinceSleep = 0;
      await sleep(10);
    }
  }
  maxRss = Math.max(maxRss, rss());
  expect(rest).toBe('');
  return { firstByteMs, lines, ids: seen, maxRss };
}

async function appSessions(w: AuditViewWorld, state: string, text?: string): Promise<number> {
  return w.central(async (c) => {
    const result = await c.query<{ n: number }>(
      "select count(*)::int as n from pg_stat_activity where usename = 'prb_admin' and state = $1 and ($2::text is null or query like '%' || $2::text || '%')",
      [state, text ?? null],
    );
    return result.rows[0]?.n ?? -1;
  });
}

function rowsOf(event: Row | undefined): number {
  return (event?.new_value as { rows: number }).rows;
}

describe('the stream of the CSV export', () => {
  it(
    'TC-R1-28-52: the export streams and holds no full file in memory',
    async () => {
      const w = world();
      await w.seedBulk('central', {
        firstId: 200_000,
        count: 100_000,
        from: '2026-12-08T06:00:00.000Z',
        to: '2026-12-08T10:00:00.000Z',
        newValueBytes: 1024,
      });
      const { cookie } = await w.signedIn('SA1');
      const server = await w.listen();
      try {
        const baseline = rss();
        const started = Date.now();
        const res = await openGet(server.origin, `${EXPORT}?${R4}`, cookie);
        expect(res.statusCode).toBe(200);
        const read = await slowRead(res, started, 65_536);
        expect(read.firstByteMs).toBeLessThan(3000);
        expect(read.maxRss).toBeLessThanOrEqual(baseline + 64 * 1024 * 1024);
        expect(read.lines).toBe(100_000);
        expect(read.ids.size).toBe(100_000);
        expect(await appSessions(w, 'idle in transaction')).toBe(0);
      } finally {
        await server.close();
      }
    },
    TIMEOUT,
  );

  it(
    'TC-R1-28-55: a stopped download leaves no open transaction, and a second export is complete',
    async () => {
      const w = world();
      await w.seedBulk('central', {
        firstId: 200_000,
        count: 50_000,
        from: '2026-12-08T06:00:00.000Z',
        to: '2026-12-08T10:00:00.000Z',
      });
      const { m, cookie } = await w.signedIn('SA1');
      const server = await w.listen();
      try {
        const res = await openGet(server.origin, `${EXPORT}?${R4}`, cookie);
        expect(res.statusCode).toBe(200);
        await new Promise<void>((resolve) => {
          let read = 0;
          res.on('data', (chunk: Buffer) => {
            read += chunk.length;
            if (read >= 10_240) {
              res.destroy();
              resolve();
            }
          });
        });
        await sleep(5000);
        const lines = records(m);
        expect(lines.filter((line) => Number(line.level) >= 50)).toEqual([]);
        expect(m.logs.lines.filter((line) => line.includes('    at '))).toEqual([]);
        expect(await appSessions(w, 'idle in transaction')).toBe(0);
        expect(await appSessions(w, 'active', 'audit_event')).toBe(0);

        const full = await rawGet(server.origin, `${EXPORT}?${R4}`, cookie);
        expect(full.status).toBe(200);
        expect(csvIds(full.body.toString('utf8'))).toHaveLength(50_000);
        const events = await w.auditEvents('audit.export');
        expect(events).toHaveLength(2);
        expect(events.map(rowsOf)).toEqual([50_000, 50_000]);
      } finally {
        await server.close();
      }
    },
    TIMEOUT,
  );

  it(
    'TC-R1-28-55 (R1-28 gate): a download stopped before the first byte leaves no open transaction',
    async () => {
      const w = world();
      await w.seedBulk('central', {
        firstId: 200_000,
        count: 50,
        from: '2026-12-08T06:00:00.000Z',
        to: '2026-12-08T10:00:00.000Z',
      });
      const { cookie } = await w.signedIn('SA1');
      const server = await w.listen();
      try {
        // A lock on audit_event holds the insert of audit.export: the export is between the count
        // and the first byte when the client goes away.
        await w.central(async (c) => {
          await c.query('begin');
          await c.query('lock table public.audit_event in share mode');
          const req = httpRequest(`${server.origin}${EXPORT}?${R4}`, {
            method: 'GET',
            headers: {
              'X-Forwarded-For': IPA,
              'User-Agent': UA,
              Origin: CONSOLE_ORIGIN,
              Cookie: cookie,
            },
          });
          req.on('error', () => undefined);
          req.end();
          let waiting = 0;
          for (let i = 0; i < 100 && waiting === 0; i += 1) {
            await sleep(50);
            // PostgreSQL keeps 1 view of the activity for each transaction, so each poll clears it.
            await c.query('select pg_catalog.pg_stat_clear_snapshot()');
            const result = await c.query<{ n: number }>(
              "select count(*)::int as n from pg_stat_activity where usename = 'prb_admin' and wait_event_type = 'Lock'",
            );
            waiting = result.rows[0]?.n ?? 0;
          }
          expect(waiting).toBe(1);
          req.destroy();
          await sleep(500);
          await c.query('commit');
        });
        let open = -1;
        for (let i = 0; i < 50 && open !== 0; i += 1) {
          await sleep(100);
          open = await appSessions(w, 'idle in transaction');
        }
        expect(open).toBe(0);
        expect(await w.auditEvents('audit.export')).toHaveLength(1);
      } finally {
        await server.close();
      }
    },
    TIMEOUT,
  );

  it(
    'TC-R1-28-56: the export is 1 snapshot, and 2 exports one after the other are equal',
    async () => {
      const w = world();
      const now = (await w.dbNow()).getTime();
      await w.seedBulk('central', {
        firstId: 200_000,
        count: 50_000,
        from: new Date(now - 3_600_000).toISOString(),
        to: new Date(now).toISOString(),
      });
      await w.seedBulk('central', {
        firstId: 300_000,
        count: 5,
        from: '2026-12-08T05:00:00.000Z',
        to: '2026-12-08T05:59:59.999Z',
      });
      const sa1 = await w.signedIn('SA1');
      const sa2 = await w.signedIn('SA2');
      const server = await w.listen();
      try {
        const range = `from=${new Date(now - 7_200_000).toISOString()}&to=${new Date(now + 3_600_000).toISOString()}`;
        const res = await openGet(server.origin, `${EXPORT}?${range}`, sa1.cookie);
        expect(res.statusCode).toBe(200);
        const reading = (async () => {
          const chunks: Buffer[] = [];
          for await (const chunk of res) {
            chunks.push(chunk as Buffer);
            await sleep(10);
          }
          return Buffer.concat(chunks).toString('utf8');
        })();
        for (let i = 0; i < 100; i += 1) {
          const chain = await sa1.m.send('get', CHAINS, { cookie: sa1.cookie });
          expect(chain.status).toBe(200);
        }
        const text = await reading;
        const fileIds = csvIds(text);
        const [event] = await w.auditEvents('audit.export');
        if (event === undefined) throw new Error('no export event');
        expect(fileIds).toHaveLength(rowsOf(event));
        expect(new Set(fileIds).size).toBe(fileIds.length);
        const chainIds = (await w.auditEvents('audit.chain_status_read')).map((row) =>
          String(row.id),
        );
        expect(chainIds).toHaveLength(100);
        for (const id of [...chainIds, String(event.id)]) expect(fileIds).not.toContain(id);

        const r4 = 'from=2026-12-08T05:00:00.000Z&to=2026-12-08T06:00:00.000Z';
        // 1 export at a time for each database (owner answer of 2026-12-14, review fix 2 of #75):
        // 2 exports of the same database at the same time give 429 to the second one (tested in
        // audit-view-errors.test.ts). So the 2 exports run one after the other here.
        const a = await rawGet(server.origin, `${EXPORT}?${r4}`, sa1.cookie);
        const b = await rawGet(server.origin, `${EXPORT}?${r4}`, sa2.cookie);
        expect(a.status).toBe(200);
        expect(b.status).toBe(200);
        expect(Buffer.compare(a.body, b.body)).toBe(0);
        const events = (await w.auditEvents('audit.export')).slice(1);
        expect(events).toHaveLength(2);
        expect(events.map((row) => row.actor_id).sort()).toEqual(
          [sa1.seeded.account.id, sa2.seeded.account.id].sort(),
        );
        expect(events.map(rowsOf)).toEqual([5, 5]);
      } finally {
        await server.close();
      }
    },
    TIMEOUT,
  );
});
