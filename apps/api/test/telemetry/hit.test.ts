// The span text of the no-secret search (R1-40): each part of a span that an exporter sends.
import type { ReadableSpan } from '@opentelemetry/sdk-trace';
import { describe, expect, it } from 'vitest';
import { spanText } from './hit.js';

const CANARY = 'canary-7716';

function span(part: Partial<Record<string, unknown>>): ReadableSpan {
  return {
    name: 'n',
    status: { code: 0 },
    attributes: {},
    events: [],
    links: [],
    resource: { attributes: {} },
    instrumentationScope: { name: 's' },
    ...part,
  } as unknown as ReadableSpan;
}

describe('spanText', () => {
  it.each([
    ['the name', { name: `x.${CANARY}` }],
    ['the status message', { status: { code: 2, message: CANARY } }],
    ['the instrumentation scope', { instrumentationScope: { name: CANARY } }],
    ['an attribute', { attributes: { a: CANARY } }],
  ])('TC-R1-40-61 (span text) holds %s', (_part, part) => {
    expect(spanText(span(part))).toContain(CANARY);
  });
});
