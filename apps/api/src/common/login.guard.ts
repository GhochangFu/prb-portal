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
import { errorFields } from '@prb/audit';
import { LOGGER, cookieValue, requestIdOf } from '@prb/http';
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

// The methods that change no data. Each other method with a session needs the Origin of the
// portal (a request from another site gives 403).
const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

// True for a method that changes no data, or for the Origin of the portal.
function originOk(req: Request, check: SessionCheck): boolean {
  return SAFE_METHODS.has(req.method) || req.headers.origin === check.portalOrigin;
}

// Deny by default (design 16). In the candidate group (R1-06) each request with a method that
// changes data needs the Origin of the portal, also on a route with @Public() (no login CSRF):
// else 403, before the route does work. A route with @Public() then passes. In the admin group (no
// session check; R1-07 adds the staff login) each other route gives 401. In the candidate group
// the route needs the session cookie: the guard reads only the cookie __Host-prb_session, never
// the header Authorization. A route with @NoSessionTouch() does not move the idle end of the
// session.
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
    if (isPublic === true) {
      if (check !== undefined && !originOk(req, check)) throw new ForbiddenException();
      return true;
    }
    if (check === undefined) throw new UnauthorizedException();
    const token = cookieValue(req.headers.cookie, SESSION_COOKIE);
    if (token === undefined || !SESSION_TOKEN_PATTERN.test(token)) {
      throw new UnauthorizedException();
    }
    const sameSite = originOk(req, check);
    const noTouch = this.reflector.getAllAndOverride<boolean | undefined>(
      NO_SESSION_TOUCH,
      targets,
    );
    // A request from another site does not move the idle end.
    const record = await this.use(check, token, noTouch !== true && sameSite, req);
    if (record === undefined) throw new UnauthorizedException();
    if (!sameSite) throw new ForbiddenException();
    attachSession(req, token, record);
    return true;
  }

  // An error of Redis gives 1 log line (the name and the code of the error, never the token) and
  // 500.
  private async use(
    check: SessionCheck,
    token: string,
    touch: boolean,
    req: Request,
  ): Promise<SessionRecord | undefined> {
    try {
      return await check.sessions.use(token, { touch });
    } catch (error) {
      this.logger.error(
        { event: 'session_check_failed', ...errorFields(error), requestId: requestIdOf(req) },
        'session check failed',
      );
      throw new InternalServerErrorException();
    }
  }
}
