// R1-55: the stream of the CSV download of a full re-check list (lead decisions D5 to D7, edit E6,
// lead decision C1): the file is not held in memory and comes from 1 read-only repeatable-read
// snapshot; an error after the first byte gives 1 log line and a destroyed response; no candidate
// value is logged; a publish is not blocked by a download; at most 2 downloads run at the same
// time.
import { createHash } from 'node:crypto';
import type { IncomingMessage } from 'node:http';
import { setFlagsFromString } from 'node:v8';
import { runInNewContext } from 'node:vm';
import { CODE } from '@prb/drive-config/test-support';
import { describe, expect, it } from 'vitest';
import { dataRows, openGet, rawGet, sleep } from './audit-csv.js';
import { DRIVES, usePublishWorld, versionOf, type PublishWorld } from './publish-world.js';
import {
  addFeeItems,
  appSessions,
  copyOfA1,
  exportEvents,
  exportPath,
  gl,
  gx,
  listen,
  logRecords,
  newestRecheckId,
  valueOf,
} from './recheck-export-world.js';
import { eventsOf } from './staff-world.js';

const world = usePublishWorld();
const TIMEOUT = 300_000;
const FEE = exportPath('fee_changes');
const NOT_ELIGIBLE = exportPath('not_eligible');
const ROUTE_PATH = `${versionOf(CODE, 2)}/recheck/export`;
// The values of GL and of the added items that no log line may hold.
const SECRET_VALUES = ['LOGQ-', 'LOGR-', '7654321', '7654999', 'ruleq_zz', 'ageq_zz'];

// The gc function of V8 (the test process runs with no --expose-gc): the RSS that the test notes
// is the memory that the process holds, not the garbage of the read.
setFlagsFromString('--expose-gc');
const gc = runInNewContext('gc') as () => void;
// The read notes the RSS (after a collection) each RSS_STEP bytes (about each 250 ms at the speed
// of the slow read).
const RSS_STEP = 1024 * 1024;

function rss(): number {
  gc();
  return process.memoryUsage().rss;
}

interface SlowRead {
  firstByteMs: number;
  lines: number;
  ids: number;
  inOrder: boolean;
  maxRss: number;
}

// Reads the body in steps of 64 KiB with a pause of 10 ms after each step. Counts the data lines,
// checks that each ID is greater (byte order, collate "C") than the one before, with no copy of the
// full body.
async function slowRead(res: IncomingMessage, started: number): Promise<SlowRead> {
  let firstByteMs = -1;
  let rest = '';
  let header = true;
  let lines = 0;
  let last = '';
  let inOrder = true;
  const seen = new Set<string>();
  let maxRss = rss();
  let sinceSleep = 0;
  let sinceRss = 0;
  for await (const chunk of res) {
    const bytes = chunk as Buffer;
    if (firstByteMs < 0) firstByteMs = Date.now() - started;
    const parts = (rest + bytes.toString('latin1')).split('\r\n');
    rest = parts.pop() ?? '';
    for (const line of parts) {
      if (header) {
        header = false;
        continue;
      }
      lines += 1;
      const id = line.slice(0, line.indexOf(','));
      if (!(Buffer.compare(Buffer.from(last), Buffer.from(id)) < 0)) inOrder = false;
      last = id;
      seen.add(id);
    }
    sinceSleep += bytes.length;
    sinceRss += bytes.length;
    if (sinceRss >= RSS_STEP) {
      sinceRss = 0;
      maxRss = Math.max(maxRss, rss());
    }
    if (sinceSleep >= 65_536) {
      sinceSleep = 0;
      await sleep(10);
    }
  }
  maxRss = Math.max(maxRss, rss());
  expect(rest).toBe('');
  return { firstByteMs, lines, ids: seen.size, inOrder, maxRss };
}

// The first chunk of a body; the body stays paused after it.
function firstChunk(res: IncomingMessage): Promise<Buffer> {
  return new Promise((resolve) => {
    res.once('data', (chunk: Buffer) => {
      res.pause();
      resolve(chunk);
    });
    res.resume();
  });
}

// Reads the rest of a body. Gives the bytes and whether the body came to its end (an aborted
// chunked body gives complete false).
async function readRest(res: IncomingMessage): Promise<{ body: Buffer; complete: boolean }> {
  const chunks: Buffer[] = [];
  try {
    for await (const chunk of res) chunks.push(chunk as Buffer);
  } catch {
    // An aborted body ends the read with an error of the socket.
  }
  return { body: Buffer.concat(chunks), complete: res.complete };
}

// Reads 1 KiB each 20 ms for `ms` milliseconds.
async function readSlowFor(res: IncomingMessage, ms: number): Promise<Buffer[]> {
  const chunks: Buffer[] = [];
  const end = Date.now() + ms;
  res.pause();
  while (Date.now() < end) {
    const chunk = res.read(1024) as Buffer | null;
    if (chunk !== null) chunks.push(chunk);
    await sleep(20);
  }
  return chunks;
}

// The number of data lines of a CSV body read in part (the lines that end with CRLF, less the
// header line).
function partLines(body: Buffer): number {
  return Math.max(0, body.toString('latin1').split('\r\n').length - 2);
}

// The log lines of M from `start` on, as text.
function logLinesSince(w: PublishWorld, start: number): string[] {
  return w.M.logs.lines.slice(start);
}

function expectNoSecretInLog(lines: string[], extra: string[] = []): void {
  for (const line of lines) {
    for (const value of [...SECRET_VALUES, ...extra]) expect(line).not.toContain(value);
  }
}

// A hash of the rows of the re-check tables (the 2 lists and their items).
async function recheckHash(w: PublishWorld): Promise<string> {
  return w.central(async (c) => {
    const result = await c.query<{ h: string }>(
      "select md5(coalesce((select string_agg(t::text, '|' order by t::text) from public.drive_config_recheck t), '') || '#' || coalesce((select string_agg(md5(t::text), '|' order by t.recheck_id, t.application_id) from public.drive_config_recheck_item t), '')) as h",
    );
    return result.rows[0]?.h ?? '';
  });
}

function sha256(body: Buffer): string {
  return createHash('sha256').update(body).digest('hex');
}

describe('the stream of the re-check download', () => {
  it(
    'TC-R1-55-11 a list of 100,004 entries is streamed from 1 read-only snapshot',
    async () => {
      const w = world();
      await w.g3();
      const recheckId = await newestRecheckId(w);
      await addFeeItems(w, {
        recheckId,
        prefix: 'C-',
        count: 100_000,
        digits: 6,
        codeLength: 1000,
      });
      const cookie = await w.cookie('SA1');
      const logStart = (await w.statementLog()).length;
      const server = await listen(w);
      try {
        const baseline = rss();
        const started = Date.now();
        const res = await openGet(server.origin, FEE, cookie);
        expect(res.statusCode).toBe(200);
        const read = await slowRead(res, started);
        expect(read.firstByteMs).toBeLessThan(3000);
        expect(read.maxRss).toBeLessThanOrEqual(baseline + 64 * 1024 * 1024);
        expect(read.lines).toBe(100_004);
        expect(read.ids).toBe(100_004);
        expect(read.inOrder).toBe(true);
      } finally {
        await server.close();
      }

      const log = logRecords((await w.statementLog()).slice(logStart)).filter(
        (record) => record.kind !== 'DETAIL',
      );
      const starts = log.filter((record) =>
        /start transaction isolation level repeatable read read only/.test(record.text),
      );
      expect(starts).toHaveLength(1);
      const pid = starts[0]?.pid;
      const reads = log.filter(
        (record) =>
          /from drive_config_recheck_item/.test(record.text) &&
          /order by application_id/.test(record.text),
      );
      expect(reads.length).toBeGreaterThanOrEqual(101);
      const own = log.filter((record) => record.pid === pid);
      const begin = own.findIndex((record) => starts.includes(record));
      const commit = own.findIndex(
        (record, index) => index > begin && /\bcommit\b/.test(record.text),
      );
      expect(commit).toBeGreaterThan(begin);
      for (const record of reads) {
        expect(record.pid).toBe(pid);
        const index = own.indexOf(record);
        expect(index).toBeGreaterThan(begin);
        expect(index).toBeLessThan(commit);
      }
      expect(await appSessions(w, 'idle in transaction')).toBe(0);
    },
    TIMEOUT,
  );

  it(
    'TC-R1-55-12 an error after the first byte: 1 log line, the response is destroyed',
    async () => {
      const w = world();
      const { recheckId } = await gl(w);
      await addFeeItems(w, {
        recheckId,
        prefix: 'LOGR-',
        count: 3000,
        digits: 5,
        codeLength: 8000,
      });
      const cookie = await w.cookie('SA1');
      const logStart = w.M.logs.lines.length;
      const server = await listen(w);
      let requestId: unknown;
      try {
        const res = await openGet(server.origin, FEE, cookie);
        expect(res.statusCode).toBe(200);
        requestId = res.headers['x-request-id'];
        const first = await firstChunk(res);
        await w.central((c) =>
          c.query(
            "select pg_terminate_backend(pid) from pg_stat_activity where usename = 'prb_admin' and state <> 'idle' and query like '%drive_config_recheck_item%'",
          ),
        );
        const rest = await readRest(res);
        expect(rest.complete).toBe(false);
        const body = Buffer.concat([first, rest.body]);
        expect(partLines(body)).toBeLessThan(3002);
        expect(body.toString('latin1')).not.toContain('{"error"');
      } finally {
        await server.close();
      }
      const failed = eventsOf(w.M, 'recheck_export_failed');
      expect(failed).toHaveLength(1);
      expect(failed[0]).toMatchObject({
        requestId,
        driveCode: CODE,
        version: 2,
        list: 'fee_changes',
      });
      expect(typeof failed[0]?.rowsSent).toBe('number');
      expectNoSecretInLog(logLinesSince(w, logStart));
      expect(await exportEvents(w)).toHaveLength(1);
      await sleep(5000);
      expect(await appSessions(w, 'idle in transaction')).toBe(0);
    },
    TIMEOUT,
  );

  it(
    'TC-R1-55-13 no candidate value in the log on the success path and on a stopped download',
    async () => {
      const w = world();
      const { recheckId } = await gl(w);
      const cookie = await w.cookie('SA1');
      const logStart = w.M.logs.lines.length;
      const server = await listen(w);
      const requestIds: unknown[] = [];
      try {
        // (a)
        const notEligible = await rawGet(server.origin, NOT_ELIGIBLE, cookie);
        const fee = await rawGet(server.origin, FEE, cookie);
        expect(notEligible.status).toBe(200);
        expect(fee.status).toBe(200);
        expect(notEligible.body.toString('utf8')).toContain('LOGQ-7731');
        expect(fee.body.toString('utf8')).toContain('LOGQ-7732');
        expect(fee.body.toString('utf8')).toContain('LOGQ-7733');
        requestIds.push(notEligible.headers['x-request-id'], fee.headers['x-request-id']);

        // (b)
        await addFeeItems(w, {
          recheckId,
          prefix: 'LOGR-',
          count: 3000,
          digits: 5,
          codeLength: 8000,
        });
        const res = await openGet(server.origin, FEE, cookie);
        expect(res.statusCode).toBe(200);
        requestIds.push(res.headers['x-request-id']);
        await firstChunk(res);
        res.socket.destroy();
        await sleep(1000);
      } finally {
        await server.close();
      }
      const lines = logLinesSince(w, logStart);
      const parsed = lines.map((line) => JSON.parse(line) as Record<string, unknown>);
      expect(lines.filter((line) => line.includes('"stack"'))).toStrictEqual([]);
      expect(lines.filter((line) => line.includes('    at '))).toStrictEqual([]);
      expect(
        parsed.filter(
          (line) => (line.res as { statusCode?: number } | undefined)?.statusCode === 500,
        ),
      ).toStrictEqual([]);
      expect(parsed.filter((line) => Number(line.level) >= 50)).toStrictEqual([]);
      expect(eventsOf(w.M, 'recheck_export_failed')).toStrictEqual([]);
      expectNoSecretInLog(lines, ['application_id,', 'X-Amz-Signature']);
      // The request log lines of these requests: the method and the path, the status, the time
      // and the request ID (TC-R1-01-42), nothing of the file.
      const requestLines = parsed.filter(
        (line) => requestIds.includes(line.requestId) && 'req' in line,
      );
      expect(requestLines.length).toBeGreaterThanOrEqual(2);
      for (const line of requestLines) {
        expect(line.req).toStrictEqual({ method: 'GET', path: ROUTE_PATH });
        expect(Object.keys(line.res as object)).toStrictEqual(['statusCode']);
        expect(typeof line.responseTime).toBe('number');
      }
    },
    TIMEOUT,
  );

  it(
    'TC-R1-55-14 a download is 1 snapshot; a publish is not blocked; a repeated download',
    async () => {
      const w = world();
      const { recheckId: oldId } = await gx(w);
      await w.pg.guardOff('prb_central', (c) =>
        c.query(
          "update public.drive_config_recheck_item set old_fee_code = repeat('x', 8000) where recheck_id = $1::bigint",
          [oldId],
        ),
      );
      const pa1 = await w.cookie('PA1');
      await w.cookie('SA1');
      w.fake.set(
        CODE,
        Array.from({ length: 2501 }, (_, index) =>
          copyOfA1(`B-${String(index + 1).padStart(5, '0')}`),
        ),
      );
      const server = await listen(w);
      try {
        // (a)
        const res = await openGet(server.origin, FEE, pa1);
        expect(res.statusCode).toBe(200);
        const head = await readSlowFor(res, 2000);
        const started = Date.now();
        const published = await w.send('SA1', 'post', `${versionOf(CODE, 2)}/publish`, {
          body: {},
        });
        expect(published.status, published.text).toBe(200);
        expect(Date.now() - started).toBeLessThan(10_000);
        expect(res.complete).toBe(false);
        const rest = await readRest(res);
        expect(rest.complete).toBe(true);
        const ids = dataRows(Buffer.concat([...head, rest.body]).toString('utf8')).map(
          (row) => row[0],
        );
        expect(ids).toHaveLength(2500);
        expect(ids).not.toContain('B-02501');
        const newId = await newestRecheckId(w);
        expect(newId).not.toBe(oldId);
        const [first] = await exportEvents(w);
        expect(valueOf(first)).toMatchObject({ rows: 2500, recheckId: oldId });

        // (b)
        const before = await recheckHash(w);
        const a = await rawGet(server.origin, FEE, pa1);
        const b = await rawGet(server.origin, FEE, pa1);
        expect(a.status).toBe(200);
        expect(b.status).toBe(200);
        expect(sha256(a.body)).toBe(sha256(b.body));
        expect(dataRows(a.body.toString('utf8'))).toHaveLength(2501);
        const events = (await exportEvents(w)).slice(1);
        expect(events).toHaveLength(2);
        for (const event of events) {
          expect(valueOf(event)).toMatchObject({ rows: 2501, recheckId: newId });
        }
        expect(await recheckHash(w)).toBe(before);
      } finally {
        await server.close();
      }
    },
    TIMEOUT,
  );

  it(
    'TC-R1-55-20 at most 2 exports run at the same time',
    async () => {
      const w = world();
      const { recheckId } = await gx(w);
      await w.pg.guardOff('prb_central', (c) =>
        c.query(
          "update public.drive_config_recheck_item set old_fee_code = repeat('x', 8000) where recheck_id = $1::bigint",
          [recheckId],
        ),
      );
      const cookie = await w.cookie('SA1');
      const server = await listen(w);
      try {
        const one = await openGet(server.origin, FEE, cookie);
        const two = await openGet(server.origin, FEE, cookie);
        expect(one.statusCode).toBe(200);
        expect(two.statusCode).toBe(200);
        one.pause();
        two.pause();
        const before = await w.auditCounts();

        const third = await rawGet(server.origin, FEE, cookie);
        expect(third.status).toBe(429);
        expect(JSON.parse(third.body.toString('utf8'))).toStrictEqual({
          error: 'too_many_requests',
          requestId: third.headers['x-request-id'],
        });
        expect(third.headers['retry-after']).toBe('5');
        expect(third.headers['content-type']).toBe('application/json; charset=utf-8');
        expect(third.headers['content-disposition']).toBeUndefined();
        expect((await w.auditCounts()).event).toBe(before.event);

        const drives = await w.send('SA1', 'get', DRIVES);
        expect(drives.status).toBe(200);

        one.socket.destroy();
        two.socket.destroy();
        await sleep(1000);
        const next = await rawGet(server.origin, FEE, cookie);
        expect(next.status).toBe(200);
        expect(dataRows(next.body.toString('utf8'))).toHaveLength(2500);
      } finally {
        await server.close();
      }
    },
    TIMEOUT,
  );
});
