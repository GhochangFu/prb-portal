// The metric counters of the login (R1-46): the wrong tries, the new delays and locks, and the
// refused requests. The only attribute keys are group, step and scope: no login text, no IP address
// and no account ID.
import { createTelemetryMemory, startTelemetry } from '@prb/telemetry';
import { afterAll, describe, expect, it } from 'vitest';
import { createLoginMetrics } from '../src/common/login-limit/login-metrics.js';

const memory = createTelemetryMemory();
const handle = startTelemetry(
  { exporter: 'none', endpoint: null, metricIntervalMs: 60000, warnDisabled: false },
  { serviceName: 'prb-api-candidate', exporter: 'memory', memory },
);

afterAll(async () => {
  await handle.shutdown();
});

describe('login metrics', () => {
  it('TC-R1-46-33 (meter) the 3 login counters have only the attributes group, step and scope', async () => {
    const metrics = createLoginMetrics(handle, 'staff');
    metrics.failure('password');
    metrics.failure('password');
    metrics.failure('second_factor');
    metrics.lock('account_ip');
    metrics.lock('account');
    metrics.refused();
    metrics.refused();
    metrics.refused();

    const points = (await memory.points()).filter((point) => point.metric.startsWith('prb.login.'));
    expect(points.map(({ metric, attributes, sum }) => ({ metric, attributes, sum }))).toEqual(
      expect.arrayContaining([
        {
          metric: 'prb.login.failures',
          attributes: { group: 'staff', step: 'password' },
          sum: 2,
        },
        {
          metric: 'prb.login.failures',
          attributes: { group: 'staff', step: 'second_factor' },
          sum: 1,
        },
        { metric: 'prb.login.locks', attributes: { group: 'staff', scope: 'account_ip' }, sum: 1 },
        { metric: 'prb.login.locks', attributes: { group: 'staff', scope: 'account' }, sum: 1 },
        { metric: 'prb.login.refused', attributes: { group: 'staff' }, sum: 3 },
      ]),
    );
    expect(points).toHaveLength(5);

    const off = createLoginMetrics(undefined, 'candidate');
    expect(() => {
      off.failure('password');
      off.failure('second_factor');
      off.lock('account');
      off.lock('account_ip');
      off.refused();
    }).not.toThrow();
  });

  it('TC-R1-70-37 [metric unit] the counter prb.login.trusted has only the attribute group', async () => {
    createLoginMetrics(handle, 'staff').trusted();

    const points = (await memory.points()).filter((point) => point.metric === 'prb.login.trusted');
    expect(points.map(({ metric, attributes, sum }) => ({ metric, attributes, sum }))).toEqual([
      { metric: 'prb.login.trusted', attributes: { group: 'staff' }, sum: 1 },
    ]);
    expect(points[0]?.attributes).toEqual({ group: 'staff' });

    const off = createLoginMetrics(undefined, 'candidate');
    expect(() => {
      off.trusted();
    }).not.toThrow();
  });
});
