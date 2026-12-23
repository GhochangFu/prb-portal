// The body of a public contact request route must be JSON (R1-105, TC-R1-105-42): a Content-Type
// that is not application/json (its parameters, for example charset, are not part of the check)
// gives 415 unsupported_media_type, as in the OTP service. The guard runs after LoginGuard (the
// Origin check, 403) and before the pipes and the route: a refused request changes no limit and
// reads no account.
import { type CanActivate, type ExecutionContext, Injectable } from '@nestjs/common';
import { CodedHttpException } from '@prb/http';
import type { Request } from 'express';

const JSON_TYPE = 'application/json';

@Injectable()
export class JsonBodyGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const type = context.switchToHttp().getRequest<Request>().headers['content-type'];
    if (type?.split(';')[0]?.trim().toLowerCase() !== JSON_TYPE) {
      throw new CodedHttpException(415, 'unsupported_media_type');
    }
    return true;
  }
}
