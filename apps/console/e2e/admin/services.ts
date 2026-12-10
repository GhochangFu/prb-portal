// The services of the admin console tests (planner decision D14), in a process of their own: the
// setup project (services.setup.ts) starts this file with Node.js, and the teardown project
// (services.teardown.ts) stops it with SIGTERM. The process starts PostgreSQL of @prb/test-world
// in state A with the drives kpc26, kpsi26 and wbpc26 (ready), the registry rows wbps26 (creating)
// and wbx26 (failed), a Redis of its own, the admin group M (api/app) with the settings S7 and a
// clock that the tests can fix, the forwarder to M (the ADMIN_API_URL of the console server, with
// an optional fault) and the control server (control.ts is its client). When all services are
// ready, the process writes the state file (state.ts) with the URLs, STAFF_TOTP_KEY and the 2 log
// file paths (the values PRB_E2E_*). No value goes to a file of the repository.
import { createServer, request, type IncomingMessage, type ServerResponse } from 'node:http';
import { createWriteStream } from 'node:fs';
import { rename, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { startAuditWorld } from '@prb/test-world';
import { staffTestEnv, startOwnRedis } from '@prb/testing';
import { createApp, loadApiConfig } from 'api/app';
import { API_PORT, CONTROL_PORT, E2E_ORIGIN, TAP_PORT } from './ports.ts';
import { STATE_FILE, consoleLogFile, type ServicesState } from './state.ts';

const CENTRAL = 'prb_central';
// The drives of E of the test-case file.
const READY_DRIVES = ['kpc26', 'kpsi26', 'wbpc26'];
const UNREADY_DRIVES = [
  ['wbps26', 'creating'],
  ['wbx26', 'failed'],
] as const;
// The drives of state A of the test world that are not in E: state failed, so that the list of
// the ready drives is the list of E.
const OTHER_DRIVES = ['drive_a', 'drive_b'];

type App = Awaited<ReturnType<typeof createApp>>;

// A fault of the forwarder: it answers the next request with the method and the path (the path
// with or without the query) with the status and the body, and does not send it to M.
export interface Fault {
  method: string;
  path: string;
  status: number;
  body: string;
}

// The operations of the control server (POST /control, JSON). Each answer is { nowMs }: the time
// of the clock of M.
export type ControlOp =
  | { op: 'now' }
  | { op: 'clock'; fixedMs: number | null }
  | { op: 'm-stop' }
  | { op: 'm-start'; env?: Record<string, string> }
  | { op: 'redis-stop' }
  | { op: 'redis-start' }
  | ({ op: 'fault' } & Fault)
  | { op: 'fault-clear' }
  // The real clock, no fault, Redis running, M running with the default settings.
  | { op: 'reset' };

function listen(server: ReturnType<typeof createServer>, port: number): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, '127.0.0.1', resolve);
  });
}

function closeServer(server: ReturnType<typeof createServer>): Promise<void> {
  return new Promise<void>((resolve) => {
    server.closeAllConnections();
    server.close(() => {
      resolve();
    });
  });
}

// Sends the request to M as it is (the console server already sets X-Forwarded-For).
function pipeToM(req: IncomingMessage, res: ServerResponse): void {
  const upstream = request(
    {
      hostname: '127.0.0.1',
      port: API_PORT,
      method: req.method,
      path: req.url ?? '/',
      headers: req.headers,
    },
    (answer) => {
      answer.on('error', () => {
        res.destroy();
      });
      res.writeHead(answer.statusCode ?? 502, answer.statusMessage, answer.rawHeaders);
      answer.pipe(res);
    },
  );
  upstream.on('error', () => {
    if (!res.headersSent) res.writeHead(502);
    res.end();
  });
  req.on('error', () => {
    upstream.destroy();
  });
  res.on('error', () => {
    upstream.destroy();
  });
  req.pipe(upstream);
}

async function readBody(req: IncomingMessage): Promise<string> {
  const chunks: Buffer[] = [];
  for await (const chunk of req) chunks.push(chunk as Buffer);
  return Buffer.concat(chunks).toString('utf8');
}

// Starts each service. Each stop function goes into stops, the last started first.
async function start(
  dir: string,
  stops: (() => Promise<unknown>)[],
): Promise<Record<string, string>> {
  // allSettled: a container that started is stopped also when the other did not start.
  const [auditStart, redisStart] = await Promise.allSettled([startAuditWorld(), startOwnRedis()]);
  if (redisStart.status === 'fulfilled') stops.unshift(() => redisStart.value.stop());
  if (auditStart.status === 'fulfilled') stops.unshift(() => auditStart.value.stop());
  if (auditStart.status === 'rejected') throw auditStart.reason;
  if (redisStart.status === 'rejected') throw redisStart.reason;
  const audit = auditStart.value;
  const redis = redisStart.value;
  await audit.stateA(...READY_DRIVES);
  // The registry of E. No row goes through a trigger (a test set-up, not a change of the portal).
  await audit.guardOff(CENTRAL, async (c) => {
    for (const [code, state] of UNREADY_DRIVES) {
      await c.query(
        'insert into public.drive_database (drive_code, host, port, database_name, state) values ($1, $2, $3, $4, $5) on conflict (drive_code) do update set state = excluded.state',
        [code, audit.host, audit.port, `prb_drive_${code}`, state],
      );
    }
    await c.query(
      "update public.drive_database set state = 'failed' where drive_code = any($1::text[])",
      [OTHER_DRIVES],
    );
  });

  // S7: the staff settings with new keys at each run, and the origin of the tests.
  const staffEnv = staffTestEnv();
  const baseEnv: Record<string, string> = {
    ...staffEnv,
    NODE_ENV: 'test',
    API_GROUP: 'admin',
    PORT: String(API_PORT),
    TRUST_PROXY_HOPS: '1',
    CONSOLE_ORIGIN: E2E_ORIGIN,
    CENTRAL_DATABASE_URL: audit.appUrl,
    REDIS_URL: redis.url,
    LOG_LEVEL: 'info',
  };
  const apiLog = join(dir, 'api.log');
  await writeFile(apiLog, '');

  // The clock of M: the real clock, or a fixed time.
  let fixedMs: number | null = null;
  const now = (): Date => new Date(fixedMs ?? Date.now());

  let m: App | undefined;
  let mOverrides: Record<string, string> = {};
  const startM = async (overrides: Record<string, string>): Promise<void> => {
    const app = await createApp(loadApiConfig({ ...baseEnv, ...overrides, NODE_ENV: 'test' }), {
      logStream: createWriteStream(apiLog, { flags: 'a' }),
      staff: { now },
      signals: false,
    });
    await app.listen(API_PORT, '127.0.0.1');
    m = app;
    mOverrides = overrides;
  };
  const stopM = async (): Promise<void> => {
    const app = m;
    m = undefined;
    if (app !== undefined) await app.close();
  };
  await startM({});
  stops.unshift(stopM);

  let redisStopped = false;
  let fault: Fault | undefined;

  // The forwarder: ADMIN_API_URL of the console server.
  const tap = createServer((req, res) => {
    const url = req.url ?? '/';
    const current = fault;
    if (
      current !== undefined &&
      current.method === req.method &&
      (current.path === url || current.path === url.split('?')[0])
    ) {
      fault = undefined;
      req.resume();
      res.writeHead(current.status, { 'content-type': 'application/json; charset=utf-8' });
      res.end(current.body);
      return;
    }
    pipeToM(req, res);
  });
  await listen(tap, TAP_PORT);
  stops.unshift(() => closeServer(tap));

  const handle = async (op: ControlOp): Promise<void> => {
    switch (op.op) {
      case 'now':
        return;
      case 'clock':
        fixedMs = op.fixedMs;
        return;
      case 'm-stop':
        await stopM();
        return;
      case 'm-start':
        await stopM();
        await startM(op.env ?? {});
        return;
      case 'redis-stop':
        redisStopped = true;
        await redis.stopServer();
        return;
      case 'redis-start':
        await redis.startServer();
        redisStopped = false;
        return;
      case 'fault':
        fault = { method: op.method, path: op.path, status: op.status, body: op.body };
        return;
      case 'fault-clear':
        fault = undefined;
        return;
      case 'reset':
        fixedMs = null;
        fault = undefined;
        if (redisStopped) {
          await redis.startServer();
          redisStopped = false;
        }
        if (m === undefined || Object.keys(mOverrides).length > 0) {
          await stopM();
          await startM({});
        }
        return;
    }
  };

  // The control server: 1 operation at a time.
  let queue: Promise<unknown> = Promise.resolve();
  const control = createServer((req, res) => {
    const run = async (): Promise<void> => {
      try {
        if (req.method !== 'POST' || req.url !== '/control') {
          res.writeHead(404).end();
          return;
        }
        const op = JSON.parse(await readBody(req)) as ControlOp;
        await handle(op);
        res.writeHead(200, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ nowMs: now().getTime() }));
      } catch (error) {
        res.writeHead(500, { 'content-type': 'text/plain' });
        res.end(error instanceof Error ? error.message : String(error));
      }
    };
    queue = queue.then(run, run);
  });
  await listen(control, CONTROL_PORT);
  stops.unshift(() => closeServer(control));

  const centralAdmin = new URL(audit.adminUrl);
  centralAdmin.pathname = `/${CENTRAL}`;
  return {
    PRB_E2E_ADMIN_URL: centralAdmin.toString(),
    PRB_E2E_APP_URL: audit.appUrl,
    PRB_E2E_REDIS_URL: redis.url,
    PRB_E2E_TOTP_KEY: staffEnv.STAFF_TOTP_KEY,
    PRB_E2E_CONTROL_URL: `http://127.0.0.1:${String(CONTROL_PORT)}/control`,
    PRB_E2E_API_LOG: apiLog,
    PRB_E2E_CONSOLE_LOG: consoleLogFile(),
  };
}

async function stopAll(stops: (() => Promise<unknown>)[]): Promise<void> {
  for (const stop of stops.splice(0)) {
    try {
      await stop();
    } catch (error) {
      process.stderr.write(`stop failed: ${String(error)}\n`);
    }
  }
}

async function main(): Promise<void> {
  const dir = process.argv[2];
  if (dir === undefined) throw new Error('usage: node services.ts <temporary directory>');
  const stops: (() => Promise<unknown>)[] = [];
  let stopping = false;
  const stop = (code: number): void => {
    if (stopping) return;
    stopping = true;
    void stopAll(stops)
      .then(() => rm(STATE_FILE, { force: true }))
      .finally(() => process.exit(code));
  };
  process.on('SIGTERM', () => {
    stop(0);
  });
  process.on('SIGINT', () => {
    stop(0);
  });
  try {
    const env = await start(dir, stops);
    const state: ServicesState = { pid: process.pid, dir, env };
    // Write, then rename: a reader never sees a part of the file. Only this user can read it.
    const part = `${STATE_FILE}.${String(process.pid)}`;
    await writeFile(part, JSON.stringify(state), { mode: 0o600 });
    await rename(part, STATE_FILE);
    process.stdout.write('services ready\n');
  } catch (error) {
    process.stderr.write(
      `start failed: ${error instanceof Error ? (error.stack ?? error.message) : String(error)}\n`,
    );
    stop(1);
  }
}

void main();
