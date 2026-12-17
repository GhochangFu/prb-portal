// The reader of the server log (serverLog of the world). The tests use a PassThrough in place of
// the log stream of the container, so they run without Docker.
import { PassThrough } from 'node:stream';
import { describe, expect, it } from 'vitest';
import { createServerLogReader } from './server-log.js';

// A fake log: each open gives a new stream that starts with the old lines of the server.
function fakeLog(oldText: string): {
  open: () => Promise<PassThrough>;
  opens: () => number;
  current: () => PassThrough;
} {
  const streams: PassThrough[] = [];
  return {
    open: () => {
      const stream = new PassThrough();
      streams.push(stream);
      stream.write(oldText);
      return Promise.resolve(stream);
    },
    opens: () => streams.length,
    current: () => {
      const stream = streams.at(-1);
      if (stream === undefined) throw new Error('no stream');
      return stream;
    },
  };
}

let marks = 0;
const newMark = (): string => {
  marks += 1;
  return `mark-${String(marks)}`;
};

describe('the reader of the server log', () => {
  it('TC-R1-29-06 (world support) serverLog opens the log stream 1 time for all reads', async () => {
    const log = fakeLog('ready\n');
    const reader = createServerLogReader({ open: log.open, waitMs: 1_000, newMark });
    const first = await reader.read((mark) => {
      log.current().write(`LOG:  line-a\nLOG:  ${mark}\n`);
      return Promise.resolve();
    });
    const second = await reader.read((mark) => {
      log.current().write(`LOG:  line-b\nLOG:  ${mark}\n`);
      return Promise.resolve();
    });
    expect(log.opens()).toBe(1);
    expect(first).toContain('ready\nLOG:  line-a\n');
    expect(second.startsWith(first)).toBe(true);
    expect(second).toContain('LOG:  line-b\n');
    reader.close();
  });

  it('TC-R1-29-06 (world support) serverLog finds a mark that 2 chunks split', async () => {
    const log = fakeLog('ready\n');
    const reader = createServerLogReader({ open: log.open, waitMs: 1_000, newMark });
    const text = await reader.read((mark) => {
      const half = Math.floor(mark.length / 2);
      log.current().write(`LOG:  ${mark.slice(0, half)}`);
      setTimeout(() => log.current().write(`${mark.slice(half)}\n`), 10);
      return Promise.resolve();
    });
    expect(text).toMatch(/LOG: {2}mark-\d+\n$/);
    reader.close();
  });

  it('TC-R1-29-06 (world support) serverLog gives server_log_mark_not_found and keeps the stream', async () => {
    const log = fakeLog('ready\n');
    const reader = createServerLogReader({ open: log.open, waitMs: 50, newMark });
    await expect(reader.read(() => Promise.resolve())).rejects.toThrow('server_log_mark_not_found');
    const text = await reader.read((mark) => {
      log.current().write(`LOG:  ${mark}\n`);
      return Promise.resolve();
    });
    expect(log.opens()).toBe(1);
    expect(text.startsWith('ready\n')).toBe(true);
    reader.close();
  });

  it('TC-R1-29-06 (world support) serverLog opens a new stream after an error of the stream', async () => {
    const log = fakeLog('ready\n');
    const reader = createServerLogReader({ open: log.open, waitMs: 1_000, newMark });
    await expect(
      reader.read(() => {
        log.current().destroy(new Error('stream broke'));
        return Promise.resolve();
      }),
    ).rejects.toThrow('stream broke');
    const text = await reader.read((mark) => {
      log.current().write(`LOG:  ${mark}\n`);
      return Promise.resolve();
    });
    expect(log.opens()).toBe(2);
    expect(text.startsWith('ready\n')).toBe(true);
    reader.close();
  });

  it('TC-R1-29-06 (world support) serverLog gives the error of the mark write', async () => {
    const log = fakeLog('ready\n');
    const reader = createServerLogReader({ open: log.open, waitMs: 1_000, newMark });
    await expect(reader.read(() => Promise.reject(new Error('no admin')))).rejects.toThrow(
      'no admin',
    );
    reader.close();
  });

  it('TC-R1-29-06 (world support) close ends the stream and a waiting read', async () => {
    const log = fakeLog('ready\n');
    const reader = createServerLogReader({ open: log.open, waitMs: 1_000, newMark });
    const read = reader.read(() => Promise.resolve());
    await new Promise((resolve) => setTimeout(resolve, 10));
    reader.close();
    await expect(read).rejects.toThrow('server_log_closed');
    expect(log.current().destroyed).toBe(true);
  });
});
