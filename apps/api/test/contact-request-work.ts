// The recorder of the work of the public contact request steps (R1-105, TC-R1-105-41 and -42): the
// SQL statements of the process and the commands of its Redis, before the answer of 1 request. The
// SQL text has each value as $n. Redis itself gives its commands (MONITOR): the calls of the
// scripts, and also each command that a Lua script runs. In the arguments, a keyed hash is <hash>
// and a number is <n>, so 2 lists are equal when the same work ran on other keys and values.
import { randomUUID } from 'node:crypto';
import type { ServerResponse } from 'node:http';
import type { Redis } from 'ioredis';
import pg from 'pg';
import type request from 'supertest';
import { vi } from 'vitest';
import type { AccountWorld, ApiApp } from './account-world.js';
import { runtimeOf } from './login-lock-world.js';

export interface Work {
  sql: string[]; // the statement and the number of its values
  redis: string[]; // the source (client or lua), the command and its arguments
}

export interface Recorded {
  res: request.Response;
  before: Work; // the work before the answer
}

// The work with no command of the job queue: a job has a new ID and a new ciphertext, and it goes into
// the queue before or after the answer.
export function withoutQueue(work: Work): Work {
  return { sql: work.sql, redis: work.redis.filter((line) => !line.includes(':notification')) };
}

export interface WorkRecorder {
  // Sends 1 request and gives its work. Only 1 request at a time.
  of(send: () => Promise<request.Response>): Promise<Recorded>;
  stop(): void;
}

const MARKER_LIMIT_MS = 5000;

function shapeOf(value: string): string {
  return value.replace(/[0-9a-f]{64}/g, '<hash>').replace(/[0-9]+/g, '<n>');
}

// A script has its SHA-1 digest as its first argument (EVALSHA). ioredis sends the full text (EVAL)
// the first time on a connection: a test sends each step 1 time before it compares.
function commandOf(args: string[], source: string): string {
  const [name = '', first = '', ...rest] = args;
  const from = source === 'lua' ? 'lua' : 'client';
  const command = name.toLowerCase();
  if (command === 'evalsha') return [from, 'script', first, ...rest.map(shapeOf)].join(' ');
  return [from, command, ...args.slice(1).map(shapeOf)].join(' ');
}

// The statement of a call of pg.Client.query (a text, or an object with text and values).
function statementOf(query: unknown, values: unknown): string {
  const { text, values: own } =
    typeof query === 'string'
      ? { text: query, values: undefined }
      : (query as { text: string; values?: unknown[] });
  const count = (own ?? (Array.isArray(values) ? values : [])).length;
  return `${text} [${String(count)}]`;
}

// The end of the answer cuts the 2 lists. The marks of the Redis list are 2 ECHO commands on the
// client of the service. Redis runs the first one after the commands of the step before (MONITOR
// can give those late), and the second one after each command that the service sent before the
// answer.
export async function recordWork(w: AccountWorld, c: ApiApp): Promise<WorkRecorder> {
  const { redis } = runtimeOf(c);
  const monitor: Redis = await w.redis.monitor();
  let sql: string[] = [];
  let commands: string[][] = [];
  let sources: string[] = [];
  let cut = -1; // the count of the statements before the answer
  let marker = '';
  let markedAt = 0; // the count of the commands before the last marker
  let marked: () => void = () => undefined;
  // The next ECHO with a new marker. An error when MONITOR does not give it.
  const nextMark = (): Promise<void> => {
    marker = `marker-${randomUUID()}`;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        reject(new Error('no marker'));
      }, MARKER_LIMIT_MS);
      marked = () => {
        clearTimeout(timer);
        resolve();
      };
    });
  };

  monitor.on('monitor', (_time: string, args: string[], source: string) => {
    if (args[1] === marker) {
      // At once, not after the promise: 1 read can give more commands after the marker.
      markedAt = commands.length;
      marked();
      return;
    }
    commands.push(args);
    sources.push(source);
  });

  const prototype = pg.Client.prototype as unknown as {
    query: (...args: unknown[]) => unknown;
  };
  const query = prototype.query;
  const spy = vi.spyOn(prototype, 'query').mockImplementation(function (
    this: unknown,
    ...args: unknown[]
  ) {
    sql.push(statementOf(args[0], args[1]));
    return query.apply(this, args);
  });

  const server = c.app.getHttpServer() as NodeJS.EventEmitter;
  const onRequest = (_req: unknown, res: ServerResponse): void => {
    const end = res.end.bind(res) as (...args: unknown[]) => ServerResponse;
    res.end = ((...args: unknown[]) => {
      if (cut < 0) cut = sql.length;
      void redis.echo(marker);
      return end(...args);
    }) as ServerResponse['end'];
  };
  server.prependListener('request', onRequest);

  return {
    async of(send) {
      const started = nextMark();
      await Promise.all([redis.echo(marker), started]);
      sql = [];
      commands = [];
      sources = [];
      cut = -1;
      const answered = nextMark();
      const [res] = await Promise.all([send(), answered]);
      return {
        res,
        before: {
          sql: sql.slice(0, cut),
          redis: commands
            .slice(0, markedAt)
            .map((args, index) => commandOf(args, sources[index] ?? '')),
        },
      };
    },
    stop() {
      spy.mockRestore();
      server.removeListener('request', onRequest);
      monitor.disconnect();
    },
  };
}
