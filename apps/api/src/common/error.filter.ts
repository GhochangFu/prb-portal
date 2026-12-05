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

function statusOf(exception: unknown): number {
  if (exception instanceof HttpException) return exception.getStatus();
  // Errors of the body parser carry a 4xx status (for example 400 for bad JSON).
  if (exception instanceof Error && 'status' in exception) {
    const status = Number(exception.status);
    if (status >= 400 && status < 500) return status;
  }
  return 500;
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
