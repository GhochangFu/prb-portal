// The telemetry of the recorder (R1-40, design §17.1): 1 root span for each run and 1 counter of
// the runs by their result. An attribute has only a fixed text: no ID, no drive code and no text of
// a draft (design §16).
import { ROOT_CONTEXT, SpanStatusCode, context, trace } from '@opentelemetry/api';
import type { RunResult } from '@prb/drive-config/recorder';
import { withTelemetry, type Telemetry } from '@prb/telemetry';

export interface RunTelemetry {
  // Makes 1 run in its span, so its queries and its log lines have the trace. Counts the run.
  run(work: () => Promise<RunResult>): Promise<RunResult>;
  // Counts a try to connect that failed: there is no run, but the process works.
  noConnection(): void;
}

const RESULT = 'prb.recorder.result';

export function runTelemetry(telemetry: Telemetry): RunTelemetry {
  const runs = telemetry.meter.createCounter('prb.recorder.runs');
  return {
    async run(work) {
      const span = telemetry.tracer.startSpan('recorder.run', { root: true });
      const ctx = withTelemetry(trace.setSpan(ROOT_CONTEXT, span), telemetry);
      try {
        const run = await context.with(ctx, work);
        // A request that ended has its state as the result.
        const result = run.kind === 'done' ? run.state : run.kind;
        span.setAttribute(RESULT, result);
        if (run.kind === 'done' && run.code !== null) {
          span.setAttribute('prb.recorder.code', run.code);
        }
        if (result === 'fault' || result === 'failed') {
          span.setStatus({ code: SpanStatusCode.ERROR });
        }
        runs.add(1, { [RESULT]: result });
        return run;
      } finally {
        span.end();
      }
    },
    noConnection() {
      runs.add(1, { [RESULT]: 'fault' });
    },
  };
}
