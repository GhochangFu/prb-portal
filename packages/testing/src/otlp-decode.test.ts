import { describe, expect, it } from 'vitest';
import { otlpPoints, otlpSpans } from './otlp-decode.js';

const resource = { attributes: [{ key: 'service.name', value: { stringValue: 'prb-otp' } }] };

describe('otlpSpans and otlpPoints', () => {
  it('TC-R1-40-94 (decode) the spans and the points of the OTLP JSON bodies', () => {
    const requests = [
      {
        path: '/v1/traces',
        body: {
          resourceSpans: [
            {
              resource,
              scopeSpans: [
                {
                  spans: [
                    {
                      traceId: 'a'.repeat(32),
                      spanId: 'b'.repeat(16),
                      name: 'GET /health',
                      kind: 2,
                      attributes: [
                        { key: 'http.route', value: { stringValue: '/health' } },
                        { key: 'http.response.status_code', value: { intValue: '200' } },
                        { key: 'ok', value: { boolValue: true } },
                        { key: 'x', value: { doubleValue: 1.5 } },
                        { key: 'list', value: { arrayValue: {} } },
                        { key: 'none' },
                      ],
                    },
                    {
                      traceId: 'a'.repeat(32),
                      spanId: 'c'.repeat(16),
                      parentSpanId: 'b'.repeat(16),
                      name: 'GET',
                      kind: 3,
                    },
                  ],
                },
              ],
            },
            {},
          ],
        },
      },
      {
        path: '/v1/metrics',
        body: {
          resourceMetrics: [
            {
              resource,
              scopeMetrics: [
                {
                  metrics: [
                    {
                      name: 'http.server.request.duration',
                      histogram: {
                        dataPoints: [
                          {
                            attributes: [{ key: 'http.route', value: { stringValue: '/health' } }],
                          },
                        ],
                      },
                    },
                    { name: 'n', sum: { dataPoints: [{}] } },
                  ],
                },
              ],
            },
            { scopeMetrics: [{}] },
          ],
        },
      },
      { path: '/v1/traces', body: {} },
      { path: '/v1/metrics', body: {} },
    ];
    expect(otlpSpans(requests)).toEqual([
      {
        service: 'prb-otp',
        traceId: 'a'.repeat(32),
        spanId: 'b'.repeat(16),
        parentSpanId: '',
        name: 'GET /health',
        kind: 2,
        attributes: {
          'http.route': '/health',
          'http.response.status_code': 200,
          ok: true,
          x: 1.5,
          list: { arrayValue: {} },
          none: undefined,
        },
      },
      {
        service: 'prb-otp',
        traceId: 'a'.repeat(32),
        spanId: 'c'.repeat(16),
        parentSpanId: 'b'.repeat(16),
        name: 'GET',
        kind: 3,
        attributes: {},
      },
    ]);
    expect(otlpPoints(requests)).toEqual([
      {
        service: 'prb-otp',
        metric: 'http.server.request.duration',
        attributes: { 'http.route': '/health' },
      },
      { service: 'prb-otp', metric: 'n', attributes: {} },
    ]);
  });
});
