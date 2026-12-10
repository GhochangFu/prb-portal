// The helpers of the telemetry tests of the API (R1-40).
import type { ReadableSpan } from '@opentelemetry/sdk-trace';

const WORD = /[0-9A-Za-z]/;

// Hit(V, T) of the test-case file: T has V where the character before and the character after
// (when there is one) are not in [0-9A-Za-z]. A code of 6 digits inside a longer number or an ID
// is no hit.
export function hit(value: string, text: string): boolean {
  let from = 0;
  for (;;) {
    const at = text.indexOf(value, from);
    if (at < 0) return false;
    const before = at === 0 ? '' : (text[at - 1] ?? '');
    const after = text[at + value.length] ?? '';
    if (!WORD.test(before) && !WORD.test(after)) return true;
    from = at + 1;
  }
}

// JSON.stringify of each part of a span that an exporter sends: the name, the status (with its
// message), the instrumentation scope, the attributes, the events, the links and the resource
// attributes.
export function spanText(span: ReadableSpan): string {
  return JSON.stringify([
    span.name,
    span.status,
    span.instrumentationScope,
    span.attributes,
    span.events,
    span.links,
    span.resource.attributes,
  ]);
}
