import { afterEach, describe, expect, it } from 'vitest';
import { startOtlpReceiver } from './otlp-receiver.js';

let stop: (() => Promise<void>) | undefined;

afterEach(async () => {
  await stop?.();
  stop = undefined;
});

describe('startOtlpReceiver', () => {
  it('TC-R1-40-94 the receiver keeps the JSON body of /v1/traces and /v1/metrics and refuses other paths', async () => {
    const receiver = await startOtlpReceiver();
    stop = receiver.stop;
    expect(receiver.url).toMatch(/^http:\/\/127\.0\.0\.1:[0-9]+$/);

    const post = (path: string, body: unknown, method = 'POST') =>
      fetch(`${receiver.url}${path}`, {
        method,
        headers: { 'Content-Type': 'application/json' },
        ...(method === 'GET' ? {} : { body: JSON.stringify(body) }),
      });

    const traces = await post('/v1/traces', { resourceSpans: [{ a: 1 }] });
    expect(traces.status).toBe(200);
    expect(await traces.json()).toEqual({});
    const metrics = await post('/v1/metrics', { resourceMetrics: [] });
    expect(metrics.status).toBe(200);

    expect((await post('/v1/logs', {})).status).toBe(404);
    expect((await post('/v1/traces', undefined, 'GET')).status).toBe(404);
    expect((await post('/metrics', {})).status).toBe(404);

    expect(receiver.requests).toEqual([
      { path: '/v1/traces', body: { resourceSpans: [{ a: 1 }] } },
      { path: '/v1/metrics', body: { resourceMetrics: [] } },
    ]);
  });

  it('TC-R1-40-94 (limits) a body that is not JSON or is over 1 MB is refused and not kept', async () => {
    const receiver = await startOtlpReceiver();
    stop = receiver.stop;
    const bad = await fetch(`${receiver.url}/v1/traces`, { method: 'POST', body: 'not json' });
    expect(bad.status).toBe(400);
    const big = await fetch(`${receiver.url}/v1/traces`, {
      method: 'POST',
      body: JSON.stringify({ x: 'a'.repeat(1024 * 1024) }),
    }).catch(() => undefined);
    if (big !== undefined) expect(big.status).toBe(413);
    expect(receiver.requests).toEqual([]);
  });
});
