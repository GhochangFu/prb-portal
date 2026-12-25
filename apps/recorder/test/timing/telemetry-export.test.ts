// The telemetry of the built entry (dist/main.js) as a child process (R1-108): OTLP over HTTP to a
// fake receiver. It runs in the timing run, with the other tests of the entry file.
import { fileURLToPath } from 'node:url';
import { otlpPoints, otlpSpans, startEntry, startOtlpReceiver } from '@prb/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startRecorderWorld, type RecorderWorld } from '../recorder-world.js';

const mainJs = fileURLToPath(new URL('../../dist/main.js', import.meta.url));

let w: RecorderWorld;

beforeAll(async () => {
  w = await startRecorderWorld();
});

afterAll(async () => {
  await w.stop();
});

describe('telemetry of the recorder entry', () => {
  it('TC-R1-108-147 the recorder sends its span and its metric over OTLP HTTP', async () => {
    await w.sent();
    const receiver = await startOtlpReceiver();
    const p = startEntry(mainJs, {
      PATH: process.env.PATH,
      NODE_ENV: 'production',
      RECORDER_DATABASE_URL: w.pg.recorderUrl,
      RECORDER_RESERVED_DRIVE_CODES: '',
      LOG_LEVEL: 'info',
      OTEL_EXPORTER_OTLP_ENDPOINT: receiver.url,
      OTEL_METRIC_EXPORT_INTERVAL: '1000',
    });
    const isRecorded = (attributes: Record<string, unknown>) =>
      attributes['prb.recorder.result'] === 'recorded';
    try {
      await expect
        .poll(
          () => ({
            span: otlpSpans(receiver.requests)
              .filter(({ name, attributes }) => name === 'recorder.run' && isRecorded(attributes))
              .map(({ service, parentSpanId }) => [service, parentSpanId]),
            metric: otlpPoints(receiver.requests).some(
              ({ service, metric, attributes }) =>
                service === 'prb-recorder' &&
                metric === 'prb.recorder.runs' &&
                isRecorded(attributes),
            ),
          }),
          { timeout: 50_000 },
        )
        .toEqual({ span: [['prb-recorder', '']], metric: true });
      p.signal('SIGTERM');
      expect((await p.exited).code, p.stdout() + p.stderr()).toBe(0);
    } finally {
      await p.kill();
      await receiver.stop();
    }
  });
});
