// The reader of the server log of the world (serverLog). It opens the log stream of the container 1
// time and keeps it open: the stream gives the old lines and then each new line. A read writes a
// new mark to the log and waits only for the text after the read started. An earlier serverLog
// read the whole log again at each call; late in a long test file that took more than the wait
// (server_log_mark_not_found, TC-R1-55-07 on PR #100).
import type { Readable } from 'node:stream';

export interface ServerLogReaderDeps {
  // Opens the log stream of the container from its start (the stream follows the new lines).
  open: () => Promise<Readable>;
  // The longest time that a read waits for its mark.
  waitMs: number;
  // A new mark: a text that is not in the log yet.
  newMark: () => string;
}

export interface ServerLogReader {
  // Writes a new mark to the log (writeMark) and gives the whole log text up to and with the mark.
  read(writeMark: (mark: string) => Promise<void>): Promise<string>;
  // Ends the stream; a waiting read gets server_log_closed.
  close(): void;
}

interface Waiter {
  mark: string;
  // The text before this index was in the log before the read started.
  from: number;
  resolve: (text: string) => void;
  reject: (error: Error) => void;
  timer: NodeJS.Timeout;
}

export function createServerLogReader(deps: ServerLogReaderDeps): ServerLogReader {
  let stream: Readable | undefined;
  let opening: Promise<Readable> | undefined;
  let text = '';
  const waiters = new Set<Waiter>();

  const settle = (waiter: Waiter): void => {
    clearTimeout(waiter.timer);
    waiters.delete(waiter);
  };
  const failAll = (error: Error): void => {
    for (const waiter of [...waiters]) {
      settle(waiter);
      waiter.reject(error);
    }
  };
  // The stream is gone: the next read opens a new stream, which gives the whole log again.
  const drop = (gone: Readable, error: Error): void => {
    if (stream !== gone) return;
    stream = undefined;
    failAll(error);
  };

  const ensureOpen = async (): Promise<void> => {
    if (stream !== undefined) return;
    opening ??= deps.open().then((opened) => {
      text = '';
      // 1 UTF-8 decoder for the stream: a character that 2 chunks split stays whole.
      opened.setEncoding('utf8');
      opened.on('data', (chunk: string) => {
        const before = text.length;
        text += chunk;
        for (const waiter of [...waiters]) {
          // Only the new text, and the end of the old text that can hold the start of the mark.
          const start = Math.max(waiter.from, before - waiter.mark.length + 1);
          if (text.includes(waiter.mark, start)) {
            settle(waiter);
            waiter.resolve(text);
          }
        }
      });
      opened.on('error', (error: unknown) => {
        drop(opened, error instanceof Error ? error : new Error('server_log_failed'));
      });
      opened.on('close', () => {
        drop(opened, new Error('server_log_ended'));
      });
      stream = opened;
      return opened;
    });
    try {
      await opening;
    } finally {
      opening = undefined;
    }
  };

  return {
    async read(writeMark) {
      await ensureOpen();
      const mark = deps.newMark();
      const found = new Promise<string>((resolve, reject) => {
        const waiter: Waiter = {
          mark,
          from: text.length,
          resolve,
          reject,
          timer: setTimeout(() => {
            settle(waiter);
            reject(new Error('server_log_mark_not_found'));
          }, deps.waitMs),
        };
        waiters.add(waiter);
      });
      try {
        await writeMark(mark);
      } catch (error) {
        // The read ends with the error of the write; its waiter goes.
        for (const waiter of waiters) {
          if (waiter.mark === mark) {
            settle(waiter);
            waiter.reject(error instanceof Error ? error : new Error('server_log_mark_failed'));
          }
        }
      }
      return found;
    },
    close() {
      const current = stream;
      stream = undefined;
      failAll(new Error('server_log_closed'));
      current?.destroy();
    },
  };
}
