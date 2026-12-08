// The checks of each request of the OTP service that changes data (owner review 2 I2). The Origin
// check is the rule of LoginGuard of the API (TC-R1-06-108): each method that is not GET, HEAD or
// OPTIONS needs the header Origin equal to PORTAL_ORIGIN, else 403 forbidden. So a form of another
// site cannot send requests from the browsers of its visitors. Then the body must be JSON: a
// Content-Type that is not application/json (the parameters, for example charset, are not part of
// the check) gives 415 unsupported_media_type. The guard runs before the pipes and the route, so
// a refused request changes no bot-check counter, no OTP state and no limit, and adds no job.
import {
  type CanActivate,
  type ExecutionContext,
  ForbiddenException,
  Injectable,
} from '@nestjs/common';
import { CodedHttpException } from '@prb/http';
import type { Request } from 'express';

// The methods that change no data.
const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);
const JSON_TYPE = 'application/json';

// The media type of a Content-Type header in lower case, without its parameters.
function mediaTypeOf(header: string | undefined): string | undefined {
  return header?.split(';')[0]?.trim().toLowerCase();
}

@Injectable()
export class PortalRequestGuard implements CanActivate {
  constructor(private readonly portalOrigin: string) {}

  canActivate(context: ExecutionContext): boolean {
    const req = context.switchToHttp().getRequest<Request>();
    if (SAFE_METHODS.has(req.method)) return true;
    if (req.headers.origin !== this.portalOrigin) throw new ForbiddenException();
    if (mediaTypeOf(req.headers['content-type']) !== JSON_TYPE) {
      throw new CodedHttpException(415, 'unsupported_media_type');
    }
    return true;
  }
}
