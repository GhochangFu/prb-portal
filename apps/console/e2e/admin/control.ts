// The client of the control server of services.ts. Each call gives the time of the clock of M.
import type { ControlOp, Fault } from './services';
import { readState } from './state';

function controlUrl(): string {
  const value = readState()?.env.PRB_E2E_CONTROL_URL;
  if (value === undefined || value === '') {
    throw new Error('PRB_E2E_CONTROL_URL is not set: the setup project admin-setup did not run');
  }
  return value;
}

export async function send(op: ControlOp): Promise<number> {
  const res = await fetch(controlUrl(), {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(op),
  });
  if (res.status !== 200) throw new Error(`control ${op.op}: ${await res.text()}`);
  return ((await res.json()) as { nowMs: number }).nowMs;
}

export interface Control {
  send(op: ControlOp): Promise<number>;
  now(): Promise<number>; // the time of the clock of M (ms)
  clock(fixedMs: number | null): Promise<void>; // null: the real clock
  mStop(): Promise<void>;
  mStart(env?: Record<string, string>): Promise<void>; // the default settings with these changes
  redisStop(): Promise<void>;
  redisStart(): Promise<void>;
  fault(fault: Fault): Promise<void>; // the next matching request to the forwarder
  faultClear(): Promise<void>;
  reset(): Promise<void>;
}

export const control: Control = {
  send,
  now: () => send({ op: 'now' }),
  clock: async (fixedMs) => {
    await send({ op: 'clock', fixedMs });
  },
  mStop: async () => {
    await send({ op: 'm-stop' });
  },
  mStart: async (env) => {
    await send(env === undefined ? { op: 'm-start' } : { op: 'm-start', env });
  },
  redisStop: async () => {
    await send({ op: 'redis-stop' });
  },
  redisStart: async () => {
    await send({ op: 'redis-start' });
  },
  fault: async (fault) => {
    await send({ op: 'fault', ...fault });
  },
  faultClear: async () => {
    await send({ op: 'fault-clear' });
  },
  reset: async () => {
    await send({ op: 'reset' });
  },
};
