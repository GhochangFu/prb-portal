// A trace from a request to its job (R1-40, lead scope "Trace context goes from the API/OTP
// service to the worker through the BullMQ jobs"): the SERVER span of the request, the PRODUCER span
// of the job, the CONSUMER span in the worker, and the trace fields of the worker lines. The context
// text is outside the encrypted job data. No OTP code, no context of the caller and no baggage goes
// through.
import { context, propagation, SpanKind, SpanStatusCode, trace } from '@opentelemetry/api';
import type { ReadableSpan } from '@opentelemetry/sdk-trace';
import {
  createNotifier,
  decryptJobPayload,
  openNotificationQueue,
  TransientSendError,
  type SmsAdapter,
} from '@prb/notify';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { A1, IPC, OTP_REQUEST, OTP_VERIFY, type AccountWorld } from '../account-world.js';
import { hit, spanText } from './hit.js';
import { useSvcWorld } from './svc-world.js';

const svc = useSvcWorld();

const MOB = '9876543210';
const MOB2 = '9876543211';
const RESET_OTP = '/candidate/v1/password-reset/otp';
const CALLER_TRACE = '4bf92f3577b34da6a3ce929d0e0e4736';
const CALLER = {
  traceparent: `00-${CALLER_TRACE}-00f067aa0ba902b7-01`,
  tracestate: 'k=v',
  baggage: `mobile=${MOB}`,
};

async function until(check: () => boolean | Promise<boolean>, limitMs: number): Promise<void> {
  const end = Date.now() + limitMs;
  while (!(await check())) {
    if (Date.now() > end) throw new Error(`the condition is not true after ${String(limitMs)} ms`);
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
}

const traceOf = (span: ReadableSpan): string => span.spanContext().traceId;
const idOf = (span: ReadableSpan): string => span.spanContext().spanId;
const parentOf = (span: ReadableSpan): string | undefined => span.parentSpanContext?.spanId;

function only(spans: ReadableSpan[], what: string): ReadableSpan {
  expect(spans, what).toHaveLength(1);
  return spans[0] as ReadableSpan;
}

function serverSpans(spans: ReadableSpan[], route: string): ReadableSpan[] {
  return spans.filter((s) => s.kind === SpanKind.SERVER && s.attributes['http.route'] === route);
}

function queueSpans(spans: ReadableSpan[], kind: SpanKind, traceId?: string): ReadableSpan[] {
  return spans.filter(
    (s) =>
      s.kind === kind &&
      s.attributes['messaging.destination.name'] === 'notification' &&
      (traceId === undefined || traceOf(s) === traceId),
  );
}

// The IDs of the notification jobs of the world (the keys P:notification:<uuid>).
// A job ID (UUID) after the prefix <P>:notification:.
const JOB_ID = /^[0-9a-f-]{36}$/;

async function jobIds(w: AccountWorld): Promise<string[]> {
  const prefix = `${w.queuePrefix}:notification:`;
  return (await w.queueRedis.keys(`${prefix}*`))
    .filter((key) => JOB_ID.test(key.slice(prefix.length)))
    .map((key) => key.slice(prefix.length));
}

function smsTo(w: AccountWorld, mobile: string): number {
  return w.fs.sent.filter((m) => m.to === `+91${mobile}`).length;
}

describe('a trace from a request to its job', () => {
  it('TC-R1-40-31 the job of an OTP request is in the trace of the request', async () => {
    const s = svc();
    const { w } = s;
    const log = await s.startW();
    const o = await w.o();
    const res = await o.send('post', OTP_REQUEST, {
      body: { purpose: 'registration', channel: 'sms', recipient: MOB },
      ip: IPC,
    });
    expect(res.status).toBe(202);
    await until(() => smsTo(w, MOB) === 1, 10_000);
    const server = only(serverSpans(s.spans(), OTP_REQUEST), 'SERVER');
    const t = traceOf(server);
    await until(() => queueSpans(s.spans(), SpanKind.CONSUMER, t).length > 0, 10_000);

    const q = only(queueSpans(s.spans(), SpanKind.PRODUCER), 'PRODUCER');
    expect(traceOf(q)).toBe(t);
    const ofTrace = s
      .spans()
      .filter((span) => traceOf(span) === t)
      .map(idOf);
    expect(ofTrace).toContain(parentOf(q));
    const c = only(queueSpans(s.spans(), SpanKind.CONSUMER), 'CONSUMER');
    expect(traceOf(c)).toBe(t);
    expect(parentOf(c)).toBe(idOf(q));

    const [jobId] = await jobIds(w);
    const jobLines = s.lines(log).filter((line) => line.jobId === jobId);
    expect(jobLines.length).toBeGreaterThan(0);
    for (const line of jobLines) expect(line.trace_id, JSON.stringify(line)).toBe(t);
  });

  it('TC-R1-40-32 the trace context is outside the job data', async () => {
    const s = svc();
    const { w } = s;
    const o = await w.o();
    const res = await o.send('post', OTP_REQUEST, {
      body: { purpose: 'registration', channel: 'sms', recipient: MOB },
      ip: IPC,
    });
    expect(res.status).toBe(202);
    const ids = await jobIds(w);
    expect(ids).toHaveLength(1);
    const jobId = ids[0] ?? '';
    const hash = await w.queueRedis.hgetall(`${w.queuePrefix}:notification:${jobId}`);
    const data = JSON.parse(hash.data ?? '') as Record<string, unknown>;
    expect(Object.keys(data).sort()).toEqual(['enc', 'v']);
    expect(data.v).toBe(1);
    const key = Buffer.from(w.env.NOTIFY_JOB_KEY ?? '', 'base64');
    const payload = decryptJobPayload(key, jobId, data);
    expect(Object.keys(payload).sort()).toEqual(
      [
        'channel',
        'expiresAt',
        'purpose',
        'queuedAt',
        'recipient',
        'templateCode',
        'variables',
      ].sort(),
    );
    const server = only(serverSpans(s.spans(), OTP_REQUEST), 'SERVER');
    const q = only(queueSpans(s.spans(), SpanKind.PRODUCER), 'PRODUCER');
    const text = `00-${traceOf(server)}-${idOf(q)}-01`;
    const holders = Object.entries(hash)
      .filter(([field, value]) => field !== 'data' && value.includes(text))
      .map(([field]) => field);
    expect(holders.length).toBeGreaterThan(0);
  });

  it('TC-R1-40-33 the job of a password reset is in the trace of the API request', async () => {
    const s = svc();
    const { w } = s;
    await w.seedA1();
    await s.startW();
    const c = await w.c();
    const res = await c.send('post', RESET_OTP, { body: { login: A1.mobile } });
    expect(res.status).toBe(202);
    await until(() => smsTo(w, A1.mobile) === 1, 10_000);
    const server = only(serverSpans(s.spans(), RESET_OTP), 'SERVER');
    const t = traceOf(server);
    await until(() => queueSpans(s.spans(), SpanKind.CONSUMER, t).length > 0, 10_000);
    const q = only(queueSpans(s.spans(), SpanKind.PRODUCER, t), 'PRODUCER');
    const consumer = only(queueSpans(s.spans(), SpanKind.CONSUMER, t), 'CONSUMER');
    expect(server.resource.attributes['service.name']).toBe('prb-api-candidate');
    expect(parentOf(consumer)).toBe(idOf(q));
  });

  it('TC-R1-40-36 a retried job has 2 CONSUMER spans with the same parent', async () => {
    const s = svc();
    const { w } = s;
    w.configure({ NOTIFY_BACKOFF_MS: '1000' });
    w.fs.failNext(1, () => new TransientSendError('x'));
    await s.startW();
    const o = await w.o();
    const res = await o.send('post', OTP_REQUEST, {
      body: { purpose: 'registration', channel: 'sms', recipient: MOB },
      ip: IPC,
    });
    expect(res.status).toBe(202);
    const t = traceOf(only(serverSpans(s.spans(), OTP_REQUEST), 'SERVER'));
    await until(() => queueSpans(s.spans(), SpanKind.CONSUMER, t).length >= 2, 15_000);
    const q = only(queueSpans(s.spans(), SpanKind.PRODUCER, t), 'PRODUCER');
    const consumers = queueSpans(s.spans(), SpanKind.CONSUMER);
    expect(consumers).toHaveLength(2);
    for (const consumer of consumers) {
      expect(traceOf(consumer)).toBe(t);
      expect(parentOf(consumer)).toBe(idOf(q));
    }
    expect(consumers.map((consumer) => consumer.status.code)).toEqual([
      SpanStatusCode.ERROR,
      SpanStatusCode.OK,
    ]);
    const points = (await s.points()).filter(
      (p) =>
        p.metric === 'prb.worker.job.duration' &&
        p.attributes['prb.queue'] === 'notification' &&
        p.attributes['prb.job.name'] === 'send',
    );
    const countOf = (result: string) =>
      points
        .filter((p) => p.attributes['prb.job.result'] === result)
        .reduce((sum, p) => sum + p.count, 0);
    expect(countOf('failed')).toBe(1);
    expect(countOf('completed')).toBe(1);
  });

  it('TC-R1-40-37 2 requests at the same time keep their own traces', async () => {
    const s = svc();
    const { w } = s;
    const log = await s.startW({ changes: { NOTIFY_CONCURRENCY: '20' } });
    const o = await w.o();
    const send = (recipient: string) =>
      o.send('post', OTP_REQUEST, {
        body: { purpose: 'registration', channel: 'sms', recipient },
        ip: IPC,
      });
    const [r1, r2] = await Promise.all([send(MOB), send(MOB2)]);
    expect(r1.status).toBe(202);
    expect(r2.status).toBe(202);
    await until(() => smsTo(w, MOB) === 1 && smsTo(w, MOB2) === 1, 10_000);
    const servers = serverSpans(s.spans(), OTP_REQUEST);
    expect(servers).toHaveLength(2);
    // The SERVER span of each request: its log lines have the requestId of the answer.
    const traceOfRequest = (requestId: string): string => {
      const line = s.lines(o).find((l) => l.requestId === requestId && l.trace_id !== undefined);
      return String(line?.trace_id);
    };
    const t1 = traceOfRequest(r1.headers['x-request-id'] as string);
    const t2 = traceOfRequest(r2.headers['x-request-id'] as string);
    expect(t1).not.toBe(t2);
    expect(servers.map(traceOf).sort()).toEqual([t1, t2].sort());
    await until(
      () =>
        queueSpans(s.spans(), SpanKind.CONSUMER, t1).length === 1 &&
        queueSpans(s.spans(), SpanKind.CONSUMER, t2).length === 1,
      10_000,
    );
    // The job of each request: the job ID of the worker line of its trace.
    const jobOf = (t: string): string => {
      const line = s.lines(log).find((l) => l.trace_id === t && typeof l.jobId === 'string');
      return String(line?.jobId);
    };
    const jobs = { [t1]: jobOf(t1), [t2]: jobOf(t2) };
    const requests = {
      [t1]: r1.headers['x-request-id'] as string,
      [t2]: r2.headers['x-request-id'] as string,
    };
    expect((await jobIds(w)).sort()).toEqual(Object.values(jobs).sort());
    for (const [mine, other] of [
      [t1, t2],
      [t2, t1],
    ] as const) {
      for (const line of [...s.lines(log), ...s.lines(o)].filter((l) => l.trace_id === mine)) {
        const text = JSON.stringify(line);
        expect(text).not.toContain(jobs[other]);
        expect(text).not.toContain(requests[other]);
      }
    }
  });

  it('TC-R1-40-40 baggage does not go to the job or to the worker', async () => {
    const s = svc();
    const { w } = s;
    const otp = w.handle('prb-otp');
    if (otp === undefined) throw new Error('no handle');
    // A test adapter: the active baggage at each send of the worker.
    const seen: unknown[] = [];
    const sms: SmsAdapter = {
      provider: w.fs.provider,
      send(message) {
        seen.push(propagation.getActiveBaggage());
        return w.fs.send(message);
      },
    };
    const connection = w.queueRedis.duplicate();
    const bullmq = otp.bullmq();
    const queue = openNotificationQueue({
      connection,
      prefix: w.queuePrefix,
      ...(bullmq === undefined ? {} : { telemetry: bullmq }),
    });
    try {
      const notifier = createNotifier({
        queue,
        jobKey: Buffer.from(w.env.NOTIFY_JOB_KEY ?? '', 'base64'),
        attempts: 3,
        backoffMs: 1000,
      });
      const baggage = propagation.createBaggage({ mobile: { value: MOB } });
      await otp.tracer.startActiveSpan('test.baggage', async (span) => {
        await context.with(propagation.setBaggage(context.active(), baggage), () =>
          notifier.enqueue({
            templateCode: 'otp_registration_sms',
            channel: 'sms',
            recipient: MOB,
            variables: { code: '482913' },
            purpose: 'registration',
            expiresAt: new Date(Date.now() + 600_000),
          }),
        );
        span.end();
      });
      const ids = await jobIds(w);
      expect(ids).toHaveLength(1);
      const hash = await w.queueRedis.hgetall(`${w.queuePrefix}:notification:${ids[0] ?? ''}`);
      for (const [field, value] of Object.entries(hash)) {
        if (field === 'data') continue;
        expect(value).not.toContain(MOB);
        expect(value.toLowerCase()).not.toContain('baggage');
      }
      await s.startW({ sms });
      await until(() => smsTo(w, MOB) === 1, 10_000);
      expect(seen).toEqual([undefined]);
      await until(() => queueSpans(s.spans(), SpanKind.CONSUMER).length === 1, 10_000);
      const consumer = only(queueSpans(s.spans(), SpanKind.CONSUMER), 'CONSUMER');
      expect(JSON.stringify(consumer.attributes)).not.toContain(MOB);
      expect(trace.getActiveSpan()).toBeUndefined();
    } finally {
      await queue.close();
      connection.disconnect();
    }
  });

  it('TC-R1-40-55 no OTP code is in a span', async () => {
    const s = svc();
    const { w } = s;
    await s.startW();
    const o = await w.o();
    const target = { purpose: 'registration', channel: 'sms', recipient: MOB } as const;
    const requested = await o.send('post', OTP_REQUEST, { body: target, ip: IPC });
    expect(requested.status).toBe(202);
    await until(() => smsTo(w, MOB) === 1, 10_000);
    const message = w.fs.sent.find((m) => m.to === `+91${MOB}`);
    const code = /\b([0-9]{6})\b/.exec(message?.text ?? '')?.[1] ?? '';
    expect(code).toMatch(/^[0-9]{6}$/);
    const verified = await o.send('post', OTP_VERIFY, { body: { ...target, code }, ip: IPC });
    expect(verified.status).toBe(200);
    await until(() => queueSpans(s.spans(), SpanKind.CONSUMER).length === 1, 10_000);
    expect(s.spans().length).toBeGreaterThan(0);
    for (const span of s.spans()) expect(hit(code, spanText(span)), span.name).toBe(false);
    const redisSpans = s.spans().filter((span) => span.attributes['db.system.name'] === 'redis');
    expect(redisSpans.length).toBeGreaterThan(0);
    for (const span of redisSpans) {
      expect(span.attributes['db.statement']).toBeUndefined();
      expect(span.attributes['db.query.text']).toBeUndefined();
    }
  });

  it('TC-R1-40-58 a trace context of the caller is not used', async () => {
    const s = svc();
    const { w } = s;
    for (const app of [await w.c(), await w.o()]) {
      s.clear();
      let call = request(app.server).get('/health');
      for (const [name, value] of Object.entries(CALLER)) call = call.set(name, value);
      const res = await call;
      expect(res.status).toBe(200);
      const server = only(serverSpans(s.spans(), '/health'), 'SERVER');
      expect(traceOf(server)).not.toBe(CALLER_TRACE);
      expect(server.parentSpanContext).toBeUndefined();
      for (const span of s.spans()) {
        const text = JSON.stringify(span.attributes);
        expect(text).not.toContain(MOB);
        expect(text).not.toContain('k=v');
      }
      const requestId = res.headers['x-request-id'] as string;
      const lines = s.lines(app).filter((l) => l.requestId === requestId);
      expect(lines.length).toBeGreaterThan(0);
      for (const line of lines) expect(line.trace_id).toBe(traceOf(server));
    }
  });
});
