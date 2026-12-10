// The console exporter (planner decision P11, open point O4): 1 JSON line for each span on the
// standard error, so that each line of the standard output stays a JSON log line.
import { ExportResultCode, type ExportResult } from '@opentelemetry/core';
import type { ReadableSpan, SpanExporter } from '@opentelemetry/sdk-trace';

export class StderrSpanExporter implements SpanExporter {
  export(spans: ReadableSpan[], resultCallback: (result: ExportResult) => void): void {
    for (const span of spans) {
      const { traceId, spanId } = span.spanContext();
      process.stderr.write(
        `${JSON.stringify({
          name: span.name,
          kind: span.kind,
          traceId,
          spanId,
          parentSpanId: span.parentSpanContext?.spanId,
          status: span.status,
          attributes: span.attributes,
          resource: span.resource.attributes,
        })}\n`,
      );
    }
    resultCallback({ code: ExportResultCode.SUCCESS });
  }

  shutdown(): Promise<void> {
    return Promise.resolve();
  }
}
