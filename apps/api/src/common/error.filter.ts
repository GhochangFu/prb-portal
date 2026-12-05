// Each error response is { error, requestId } and shows no technical detail (design §16).
import { type ArgumentsHost, Catch, type ExceptionFilter, HttpException } from '@nestjs/common';
import type { Request, Response } from 'express';
import type { Logger } from 'pino';

const CODES: Record<number, string> = {
  400: 'bad_request',
  401: 'unauthorized',
  403: 'forbidden',
  404: 'not_found',
  405: 'method_not_allowed',
  413: 'payload_too_large',
  415: 'unsupported_media_type',
  429: 'too_many_requests',
};

export interface ErrorBody {
  error: string;
  requestId: string;
}

// Only an HttpException sets the status. Nest already turns the errors of the body parser into
// an HttpException. Any other error is a fault of the server, also when it has a `status` field
// (for example from an HTTP client of another service): it gives 500 and a log line.
function statusOf(exception: unknown): number {
  return exception instanceof HttpException ? exception.getStatus() : 500;
}

@Catch()
export class SafeErrorFilter implements ExceptionFilter {
  constructor(private readonly logger: Logger) {}

  catch(exception: unknown, host: ArgumentsHost): void {
    const http = host.switchToHttp();
    const req = http.getRequest<Request & { id?: unknown }>();
    const res = http.getResponse<Response>();
    const requestId = typeof req.id === 'string' ? req.id : '';
    let status = statusOf(exception);
    if (status >= 500) {
      this.logger.error({ err: exception, requestId }, 'unhandled error');
      status = 500;
    }
    const error = status === 500 ? 'internal_error' : (CODES[status] ?? 'bad_request');
    const body: ErrorBody = { error, requestId };
    res.status(status).json(body);
  }
}
