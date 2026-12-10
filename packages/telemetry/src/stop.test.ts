// The stop of a service entry (R1-40, TC-R1-40-18): on SIGTERM or SIGINT, close the service, send
// the last spans and exit with code 0. Review of PR #45: also when the signal comes during the
// start, and also when the close fails.
import { EventEmitter } from 'node:events';
import { describe, expect, it } from 'vitest';
import { stopOnSignals } from './stop.js';

function harness() {
  const signals = new EventEmitter();
  const order: string[] = [];
  let exited: (code: number) => void = () => undefined;
  const exit = new Promise<number>((resolve) => (exited = resolve));
  const deps = {
    once: (signal: NodeJS.Signals, listener: () => void) => {
      signals.once(signal, listener);
    },
    exit: (code: number) => {
      order.push(`exit ${String(code)}`);
      exited(code);
    },
  };
  const telemetry = {
    shutdown: () => {
      order.push('flush');
      return Promise.resolve();
    },
  };
  return { signals, order, exit, deps, telemetry };
}

describe('stopOnSignals', () => {
  it.each(['SIGTERM', 'SIGINT'] as const)(
    'TC-R1-40-18 (stop) a %s during the start waits for the service, closes it, flushes and exits 0',
    async (signal) => {
      const h = harness();
      let created: (service: { close(): Promise<void> }) => void = () => undefined;
      const started = new Promise<{ close(): Promise<void> }>((resolve) => (created = resolve));
      stopOnSignals(started, h.telemetry, h.deps);
      h.signals.emit(signal);
      await new Promise((resolve) => setTimeout(resolve, 10));
      expect(h.order).toEqual([]);
      created({
        close: () => {
          h.order.push('close');
          return Promise.resolve();
        },
      });
      expect(await h.exit).toBe(0);
      expect(h.order).toEqual(['close', 'flush', 'exit 0']);
    },
  );

  it('TC-R1-40-18 (stop) a failed close still flushes and exits 0', async () => {
    const h = harness();
    stopOnSignals(
      Promise.resolve({ close: () => Promise.reject(new Error('close failed')) }),
      h.telemetry,
      h.deps,
    );
    h.signals.emit('SIGTERM');
    expect(await h.exit).toBe(0);
    expect(h.order).toEqual(['flush', 'exit 0']);
  });

  it('TC-R1-40-18 (stop) a failed start still flushes and exits 0', async () => {
    const h = harness();
    const started = Promise.reject(new Error('start failed'));
    started.catch(() => undefined);
    stopOnSignals(started, h.telemetry, h.deps);
    h.signals.emit('SIGINT');
    expect(await h.exit).toBe(0);
    expect(h.order).toEqual(['flush', 'exit 0']);
  });
});
