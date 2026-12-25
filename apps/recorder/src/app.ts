// The loop of the recorder (R1-108): it takes the requests of the sent drafts, 1 at a time. It has
// no server and no port: PostgreSQL is its only connection.
import { RecorderRefused, openRecorder, type Recorder } from '@prb/drive-config/recorder';
import type { DestinationStream } from 'pino';
import type { RecorderConfig } from './config.js';
import { createRecorderLogger, recorderLog } from './logger.js';

// The wait after a run with no request.
const IDLE_MS = 5_000;
// The wait after a fault, for example when the database does not answer.
const FAULT_MS = 15_000;

export interface RecorderOptions {
  // The stream of the log lines. Default: stdout.
  logStream?: DestinationStream;
  // Test options: the 2 waits.
  idleMs?: number;
  faultMs?: number;
}

export interface RunningRecorder {
  // Stops the loop. The present run gets 8 s at most; then its request gets a new try later.
  close(): Promise<void>;
  // The end of the loop: `closed`, or `refused` when the recorder cannot work with its login. It
  // never rejects.
  readonly finished: Promise<'closed' | 'refused'>;
}

// The start does not wait for the database, so a stop signal also works while it does not answer.
export function startRecorder(
  config: RecorderConfig,
  options: RecorderOptions = {},
): Promise<RunningRecorder> {
  const { idleMs = IDLE_MS, faultMs = FAULT_MS, logStream } = options;
  const log = recorderLog(createRecorderLogger(config, logStream));
  const stop = new AbortController();
  const { signal } = stop;
  const stopped = (): boolean => signal.aborted;
  let recorder: Recorder | undefined;

  // Waits, or ends at once at the stop.
  function pause(ms: number): Promise<void> {
    return new Promise((resolve) => {
      if (stopped()) {
        resolve();
        return;
      }
      const end = (): void => {
        clearTimeout(timer);
        signal.removeEventListener('abort', end);
        resolve();
      };
      const timer = setTimeout(end, ms);
      signal.addEventListener('abort', end, { once: true });
    });
  }

  // The recorder, or undefined when the database does not answer.
  async function open(): Promise<Recorder | undefined> {
    try {
      return await openRecorder(config, { log });
    } catch (error) {
      if (error instanceof RecorderRefused && error.code === 'database_unavailable') {
        return undefined;
      }
      throw error;
    }
  }

  async function loop(): Promise<void> {
    while (!stopped()) {
      recorder ??= await open();
      if (stopped()) {
        // The stop came while the start still connected.
        await recorder?.close();
        return;
      }
      const kind = recorder === undefined ? 'fault' : (await recorder.runOnce()).kind;
      // After a request, the next one can wait already.
      if (kind !== 'done') await pause(kind === 'fault' ? faultMs : idleMs);
    }
  }

  const finished = loop().then(
    () => 'closed' as const,
    (error: unknown) => {
      // Only the code: the message of another error can hold a part of the URL.
      const code = error instanceof RecorderRefused ? error.code : 'unexpected_error';
      log({ event: 'recorder_stopped', level: 'error', code });
      return 'refused' as const;
    },
  );

  let closing: Promise<void> | undefined;
  async function shut(): Promise<void> {
    stop.abort();
    // A start that still connects is not awaited: a dead connection can take minutes.
    if (recorder === undefined) return;
    await recorder.close();
    await finished;
  }

  return Promise.resolve({
    finished,
    close: () => (closing ??= shut()),
  });
}
