// The raw body of the search route only (R1-25, planner decision P4, lead ruling F12). The search
// reads the raw text of its body (parseSearchBody refuses a key given 2 times, which JSON.parse
// hides), so this middleware reads the body of POST HELPDESK_SEARCH_PATH into req.rawBody before
// the JSON parser of Nest. No other route of the admin group gets a raw body. A body of more than
// HELPDESK_BODY_MAX_BYTES bytes gives 413 payload_too_large (SafeErrorFilter); the rest of it is
// not read. The JSON parser of Nest then finds the request read and skips it.
import { BadRequestException, PayloadTooLargeException, type RawBodyRequest } from '@nestjs/common';
import type { NextFunction, Request, Response } from 'express';
import { HELPDESK_BODY_MAX_BYTES } from './search-input.js';

export const HELPDESK_SEARCH_PATH = '/admin/v1/helpdesk/search';

export function helpdeskSearchBody(req: Request, _res: Response, next: NextFunction): void {
  if (req.method !== 'POST') {
    next();
    return;
  }
  const declared = Number(req.headers['content-length'] ?? '0');
  if (Number.isFinite(declared) && declared > HELPDESK_BODY_MAX_BYTES) {
    next(new PayloadTooLargeException());
    return;
  }
  const chunks: Buffer[] = [];
  let size = 0;
  let settled = false;
  const finish = (error?: Error): void => {
    if (settled) return;
    settled = true;
    req.removeListener('data', onData);
    req.removeListener('end', onEnd);
    req.removeListener('error', onError);
    if (error !== undefined) {
      req.pause();
      next(error);
      return;
    }
    (req as RawBodyRequest<Request>).rawBody = Buffer.concat(chunks, size);
    next();
  };
  const onData = (chunk: Buffer): void => {
    size += chunk.length;
    if (size > HELPDESK_BODY_MAX_BYTES) finish(new PayloadTooLargeException());
    else chunks.push(chunk);
  };
  const onEnd = (): void => {
    finish();
  };
  const onError = (): void => {
    finish(new BadRequestException());
  };
  req.on('data', onData);
  req.on('end', onEnd);
  req.on('error', onError);
}
