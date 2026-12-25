// The raw body of the search route only (R1-25, planner decision P4, lead ruling F12). The search
// reads the raw text of its body (parseSearchBody refuses a key given 2 times, which JSON.parse
// hides), so this middleware reads the body of POST HELPDESK_SEARCH_PATH into req.rawBody before
// the JSON parser of Nest. No other route of the admin group gets a raw body. A body of more than
// HELPDESK_BODY_MAX_BYTES bytes gives 413 payload_too_large (readLimitedBody).
import type { RawBodyRequest } from '@nestjs/common';
import type { NextFunction, Request, Response } from 'express';
import { readLimitedBody } from '../http/limited-body.js';
import { HELPDESK_BODY_MAX_BYTES } from './search-input.js';

export const HELPDESK_SEARCH_PATH = '/admin/v1/helpdesk/search';

export function helpdeskSearchBody(req: Request, _res: Response, next: NextFunction): void {
  if (req.method !== 'POST') {
    next();
    return;
  }
  readLimitedBody(req, HELPDESK_BODY_MAX_BYTES, (result) => {
    if (!result.ok) {
      next(result.error);
      return;
    }
    (req as RawBodyRequest<Request>).rawBody = result.body;
    next();
  });
}
