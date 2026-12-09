// The HTTP middleware of the telemetry (R1-40, planner decisions P4, P5 and P8): 1 SERVER span for
// each request and the metric http.server.request.duration. The attributes come from a fixed list:
// no query, no header, no cookie and no value of a path parameter (a route with a parameter has no
// url.path). The span is always a new root span: the headers traceparent, tracestate and baggage
// of the caller are not read, because they are input that the caller controls (legacy problem 1).
import {
  context,
  ROOT_CONTEXT,
  SpanKind,
  SpanStatusCode,
  trace,
  type Attributes,
} from '@opentelemetry/api';
import { withTelemetry, type Telemetry } from '@prb/telemetry';
import type { NextFunction, Request, Response } from 'express';

const KNOWN_METHODS = new Set(['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS']);

// The route template of the request (for example /a/:id), or undefined when no route matched.
function routeOf(req: Request): string | undefined {
  const path = (req.route as { path?: unknown } | undefined)?.path;
  if (typeof path !== 'string') return undefined;
  return `${req.baseUrl}${path}`;
}

export function httpTelemetry(
  telemetry: Telemetry,
): (req: Request, res: Response, next: NextFunction) => void {
  const duration = telemetry.meter.createHistogram('http.server.request.duration', { unit: 's' });
  return (req, res, next) => {
    if (!telemetry.enabled) {
      next();
      return;
    }
    const method = KNOWN_METHODS.has(req.method) ? req.method : '_OTHER';
    const started = performance.now();
    const span = telemetry.tracer.startSpan(method, {
      kind: SpanKind.SERVER,
      root: true,
      attributes: { 'http.request.method': method },
    });
    const ctx = withTelemetry(trace.setSpan(ROOT_CONTEXT, span), telemetry);
    // The listeners of the request and of the response (for example the line of pino-http at the
    // end of the request) run in the context of the span.
    context.bind(ctx, req);
    context.bind(ctx, res);
    let done = false;
    const finish = (): void => {
      if (done) return;
      done = true;
      const attributes: Attributes = {
        'http.request.method': method,
        'http.response.status_code': res.statusCode,
      };
      const route = routeOf(req);
      if (route !== undefined) {
        attributes['http.route'] = route;
        span.updateName(`${method} ${route}`);
      }
      if (res.statusCode >= 500) {
        attributes['error.type'] = String(res.statusCode);
        span.setStatus({ code: SpanStatusCode.ERROR });
      }
      duration.record((performance.now() - started) / 1000, attributes);
      span.setAttributes(attributes);
      if (route !== undefined && !route.includes(':') && !route.includes('*')) {
        span.setAttribute('url.path', route);
      }
      span.end();
    };
    res.once('finish', finish);
    res.once('close', finish);
    context.with(ctx, next);
  };
}
