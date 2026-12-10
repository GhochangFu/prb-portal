// The world SVC of the R1-40 test-case file (test support, not a test): the account world with 1
// memory M for all services, the real clock and 1 Redis for the state and the queues, plus the real
// worker W (startWorker of worker/app) with a memory handle prb-worker on M and a LogCapture for
// L(W). The candidate group C, the admin group M and the OTP service O get their memory handles
// from the account world.
import type { ReadableSpan } from '@opentelemetry/sdk-trace';
import type { SmsAdapter } from '@prb/notify';
import { createTelemetryMemory, type MemoryPoint, type TelemetryMemory } from '@prb/telemetry';
import { afterEach } from 'vitest';
import { loadWorkerConfig, startWorker, type RunningWorker } from 'worker/app';
import { useAccountWorld, type AccountWorld } from '../account-world.js';
import { LogCapture } from '../helpers.js';
import { workerEnv } from '../queue-redis-world.js';

export interface SvcWorld {
  w: AccountWorld;
  memory: TelemetryMemory;
  // Starts W with the worker settings of the world and the changes. Gives L(W). The world closes
  // W after the test, before the apps.
  startW(options?: { changes?: Record<string, string>; sms?: SmsAdapter }): Promise<LogCapture>;
  spans(): ReadableSpan[];
  points(): Promise<MemoryPoint[]>;
  // The parsed lines of a log.
  lines(log: { lines: string[] } | { logs: { lines: string[] } }): Record<string, unknown>[];
  clear(): void;
}

// realClock: default true. false: the fake clock of the account world (w.at), for the TOTP steps
// and the resend cooldown of the flows of TC-R1-40-60.
export function useSvcWorld(options: { realClock?: boolean } = {}): () => SvcWorld {
  const memory = createTelemetryMemory();
  const account = useAccountWorld({
    telemetry: { memory },
    realClock: options.realClock ?? true,
    queueRedis: 'same',
  });
  const workers: RunningWorker[] = [];

  // Registered after the hooks of the account world: it runs before them (vitest runs the after
  // hooks in the reverse order), so W stops before the apps and the queue.
  afterEach(async () => {
    for (const worker of workers.splice(0)) await worker.close();
  });

  return () => {
    const w = account();
    return {
      w,
      memory,
      async startW(options = {}) {
        const log = new LogCapture();
        const telemetry = w.handle('prb-worker');
        const worker = await startWorker(loadWorkerConfig(workerEnv(w, options.changes)), {
          prefix: w.queuePrefix,
          schedule: false,
          logStream: log,
          now: () => w.now(),
          smsAdapter: options.sms ?? w.fs,
          emailAdapter: w.fe,
          ...(telemetry === undefined ? {} : { telemetry }),
        });
        workers.push(worker);
        return log;
      },
      spans: () => memory.spans,
      points: () => memory.points(),
      lines(log) {
        const source = 'logs' in log ? log.logs : log;
        return source.lines.map((line) => JSON.parse(line) as Record<string, unknown>);
      },
      clear: () => {
        memory.clear();
      },
    };
  };
}
