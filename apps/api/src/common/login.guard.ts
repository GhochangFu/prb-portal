import {
  type CanActivate,
  type ExecutionContext,
  ForbiddenException,
  Inject,
  Injectable,
  InternalServerErrorException,
  Optional,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { sessionEnded } from '@prb/accounts';
import { errorFields } from '@prb/audit';
import { LOGGER, cookieValue, originAllowed, requestIdOf } from '@prb/http';
import type { Request } from 'express';
import type { Logger } from 'pino';
import { attachSession } from '../account/request.js';
import { NO_SESSION_TOUCH } from '../account/session/no-touch.decorator.js';
import {
  SESSION_COOKIE,
  SESSION_TOKEN_PATTERN,
  type SessionRecord,
} from '../account/session/session.store.js';
import { SESSION_CHECK, type SessionCheck } from '../account/tokens.js';
import { IS_PUBLIC } from './public.decorator.js';

// True for a method that changes no data (GET, HEAD, OPTIONS), or for the Origin of the portal:
// the rule of @prb/http, also used by the OTP service. Else a request gives 403.
function originOk(req: Request, check: SessionCheck): boolean {
  return originAllowed(req.method, req.headers.origin, check.portalOrigin);
}

// Deny by default (design 16). In the candidate group (R1-06) each request with a method that
// changes data needs the Origin of the portal, also on a route with @Public() (no login CSRF):
// else 403. This check is the first check (R1-12, planner decision P8): it comes before the
// session check, so a request from another site gets 403 with or without a session, and does not
// move the idle end of a session. A route with @Public() then passes. In the admin group (no
// session check; R1-07 adds the staff login) each other route gives 401. In the candidate group
// the route needs the session cookie: the guard reads only the cookie __Host-prb_session, never
// the header Authorization. A route with @NoSessionTouch() does not move the idle end of the
// session. Then the guard reads the staff lock of the account in the database (R1-116): a locked
// account, and a session from before the last lock or unlock, give 401 on each route. Redis is not
// the authority: the end of the sessions there is only a clean-up.
@Injectable()
export class LoginGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    @Inject(LOGGER) private readonly logger: Logger,
    @Optional() @Inject(SESSION_CHECK) private readonly check?: SessionCheck,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const targets = [context.getHandler(), context.getClass()];
    const isPublic = this.reflector.getAllAndOverride<boolean | undefined>(IS_PUBLIC, targets);
    const check = this.check;
    const req = context.switchToHttp().getRequest<Request>();
    if (check !== undefined && !originOk(req, check)) throw new ForbiddenException();
    if (isPublic === true) return true;
    if (check === undefined) throw new UnauthorizedException();
    const token = cookieValue(req.headers.cookie, SESSION_COOKIE);
    if (token === undefined || !SESSION_TOKEN_PATTERN.test(token)) {
      throw new UnauthorizedException();
    }
    const noTouch = this.reflector.getAllAndOverride<boolean | undefined>(
      NO_SESSION_TOUCH,
      targets,
    );
    const record = await this.use(check, token, noTouch !== true, req);
    if (record === undefined) throw new UnauthorizedException();
    attachSession(req, token, record);
    return true;
  }

  // An error of Redis or of PostgreSQL gives 1 log line (the name and the code of the error, never
  // the token) and 500: no route works when the state of the account is not known. A session of an
  // account that is not there passes: the handler ends it (endSessionOfMissingAccount).
  private async use(
    check: SessionCheck,
    token: string,
    touch: boolean,
    req: Request,
  ): Promise<SessionRecord | undefined> {
    try {
      const record = await check.sessions.use(token, { touch });
      if (record === undefined) return undefined;
      const access = await check.accessOf(record.accountId);
      if (access === undefined || !sessionEnded(access, record.createdAt)) return record;
      await this.endAccess(check, record.accountId, req);
      return undefined;
    } catch (error) {
      this.logger.error(
        { event: 'session_check_failed', ...errorFields(error), requestId: requestIdOf(req) },
        'session check failed',
      );
      throw new InternalServerErrorException();
    }
  }

  // The clean-up of Redis. The request gives 401 also when it fails (1 log line).
  private async endAccess(check: SessionCheck, accountId: string, req: Request): Promise<void> {
    try {
      await check.endAccess(accountId);
    } catch (error) {
      this.logger.error(
        {
          event: 'account_access_end_failed',
          ...errorFields(error),
          accountId,
          requestId: requestIdOf(req),
        },
        'account access end failed',
      );
    }
  }
}
