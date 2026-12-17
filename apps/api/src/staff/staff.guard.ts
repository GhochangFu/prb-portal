// The guard of the admin group (R1-07, design 10 and 16). It denies by default: a route needs 1
// access marker. The role, the grants and the scope come from PostgreSQL for each request (no
// cache). The body, the query and the headers of the browser never set the actor, the role, the
// permission or the scope: the guard reads only the cookies, the path parameters of the route and
// the account row. The steps, in this order:
// 1. req.ip is not an IP address that PostgreSQL inet accepts: 400, before any work.
// 2. No marker, or more than 1 (the markers of the method and of the class): 401.
// 3. sameSite: a method that changes no data, or the Origin of the console.
// 4. A public route: !sameSite gives 403.
// 5. A pending route: the pending cookie and its pending state, else 401; !sameSite gives 403.
// 6. A session or permission route: only the cookie __Host-prb_staff (never the header
//    Authorization), else 401. A request from another site does not move the idle end. A request
//    with the header X-Prb-Background: 1 (the automatic refresh of the console) does not move it.
//    A route with @NoSessionTouch() does not move it either: its handler moves it (R1-52).
// 7. The account and its active grants. No account, not active, or the role vle_operator (design
//    §5.1: the VLE requests are in the candidate group): all its sessions end, then 401. !sameSite
//    gives 403.
// 8. An account that must change its password: 403 password_change_required, except on a session
//    route with whenPasswordMustChange. A permission route: allows() of @prb/staff with the target
//    of the path parameters, else 403 (the body does not name the permission).
// 9. A method that changes data with a Content-Type that is not application/json: 415.
import {
  BadRequestException,
  type CanActivate,
  type ExecutionContext,
  ForbiddenException,
  Inject,
  Injectable,
  InternalServerErrorException,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { errorFields, isAuditIp } from '@prb/audit';
import {
  CodedHttpException,
  LOGGER,
  cookieValue,
  isSafeMethod,
  originAllowed,
  requestIdOf,
} from '@prb/http';
import {
  activeGrantsOf,
  allows,
  findStaffById,
  type StaffAccount,
  type StaffGrant,
  type Target,
} from '@prb/staff';
import type { Request } from 'express';
import type { Logger } from 'pino';
import { IS_PUBLIC } from '../common/public.decorator.js';
import { canLogIn } from './access-rule.js';
import {
  NO_SESSION_TOUCH,
  accessMarkersOf,
  type RouteScope,
  type StaffAccess,
} from './access.decorators.js';
import { attachPending, attachStaff } from './request.js';
import {
  STAFF_PENDING_COOKIE,
  STAFF_SESSION_COOKIE,
  STAFF_TOKEN_PATTERN,
} from './session/staff-session.store.js';
import type { StaffRuntime } from './staff.runtime.js';
import { STAFF_RUNTIME } from './tokens.js';

const JSON_TYPE = 'application/json';

// A background request (the automatic refresh of the console, R1-24 Q4) does not move the idle
// end: an open dashboard must not keep a session alive. The header gives no right.
export const BACKGROUND_HEADER = 'x-prb-background';

// The media type of a Content-Type header in lower case, without its parameters.
function mediaTypeOf(header: string): string | undefined {
  return header.split(';')[0]?.trim().toLowerCase();
}

// The target of a permission route, from the path parameters with the names of the scope.
// undefined when a parameter is not there.
function targetOf(
  scope: RouteScope,
  params: Record<string, string | undefined>,
): Target | undefined {
  if (scope.kind === 'all') return { kind: 'all' };
  const driveCode = params[scope.drive];
  if (driveCode === undefined) return undefined;
  if (scope.kind === 'drive') return { kind: 'drive', driveCode };
  if (scope.kind === 'board') {
    const boardCode = params[scope.board];
    return boardCode === undefined ? undefined : { kind: 'board', driveCode, boardCode };
  }
  const venueCode = params[scope.venue];
  return venueCode === undefined ? undefined : { kind: 'venue', driveCode, venueCode };
}

@Injectable()
export class StaffGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    @Inject(LOGGER) private readonly logger: Logger,
    @Inject(STAFF_RUNTIME) private readonly runtime: StaffRuntime,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const req = context.switchToHttp().getRequest<Request>();
    const ip = req.ip;
    if (ip === undefined || !isAuditIp(ip)) throw new BadRequestException();

    const targets = [context.getHandler(), context.getClass()];
    const isPublic = this.reflector.getAllAndOverride<boolean | undefined>(IS_PUBLIC, targets);
    const markers = accessMarkersOf(this.reflector, targets);
    const sameSite = originAllowed(
      req.method,
      req.headers.origin,
      this.runtime.config.consoleOrigin,
    );

    if (isPublic === true && markers.length === 0) {
      if (!sameSite) throw new ForbiddenException();
    } else {
      const [access] = markers;
      if (isPublic === true || access === undefined || markers.length > 1) {
        throw new UnauthorizedException();
      }
      if (access.kind === 'pending') await this.pending(req, sameSite);
      else {
        const noTouch =
          this.reflector.getAllAndOverride<boolean | undefined>(NO_SESSION_TOUCH, targets) === true;
        await this.session(req, access, sameSite, noTouch);
      }
    }

    const type = req.headers['content-type'];
    if (!isSafeMethod(req.method) && type !== undefined && mediaTypeOf(type) !== JSON_TYPE) {
      throw new CodedHttpException(415, 'unsupported_media_type');
    }
    return true;
  }

  private async pending(req: Request, sameSite: boolean): Promise<void> {
    const token = cookieValue(req.headers.cookie, STAFF_PENDING_COOKIE);
    if (token === undefined || !STAFF_TOKEN_PATTERN.test(token)) {
      throw new UnauthorizedException();
    }
    const record = await this.redisStep(req, () => this.runtime.pending.read(token));
    if (record === undefined) throw new UnauthorizedException();
    if (!sameSite) throw new ForbiddenException();
    attachPending(req, { token, record });
  }

  private async session(
    req: Request,
    access: Exclude<StaffAccess, { kind: 'pending' }>,
    sameSite: boolean,
    noTouch: boolean,
  ): Promise<void> {
    const token = cookieValue(req.headers.cookie, STAFF_SESSION_COOKIE);
    if (token === undefined || !STAFF_TOKEN_PATTERN.test(token)) {
      throw new UnauthorizedException();
    }
    const { sessions, db } = this.runtime;
    const background = req.headers[BACKGROUND_HEADER] === '1';
    const record = await this.redisStep(req, () =>
      sessions.use(token, { touch: sameSite && !background && !noTouch }),
    );
    if (record === undefined) throw new UnauthorizedException();

    let account: StaffAccount | undefined;
    let grants: StaffGrant[];
    try {
      account = await findStaffById(db, record.accountId);
      grants = account === undefined ? [] : await activeGrantsOf(db, account.id);
    } catch (error) {
      this.logger.error(
        {
          event: 'staff_access_check_failed',
          ...errorFields(error),
          ip: req.ip,
          requestId: requestIdOf(req),
        },
        'staff access check failed',
      );
      throw new InternalServerErrorException();
    }
    // A session needs the 2FA of the account. The command reset-super-admin-2fa removes the 2FA in
    // the database (in Redis it clears only the login limit, not the sessions): the next request
    // ends each session of the account.
    if (!canLogIn(account) || account.totpEnabledAt === null) {
      await this.redisStep(req, () => sessions.endAll(record.accountId));
      throw new UnauthorizedException();
    }
    if (!sameSite) throw new ForbiddenException();
    attachStaff(req, { account, grants, session: { token, record } });

    if (
      account.passwordMustChange &&
      !(access.kind === 'session' && access.whenPasswordMustChange)
    ) {
      throw new CodedHttpException(403, 'password_change_required');
    }
    if (access.kind === 'permission') {
      const target = targetOf(access.scope, req.params as Record<string, string | undefined>);
      if (target === undefined || !allows(account.role, grants, access.code, target)) {
        throw new ForbiddenException();
      }
    }
  }

  // An error of Redis gives 1 log line (the name and the code of the error, never the token) and
  // 500.
  private async redisStep<T>(req: Request, run: () => Promise<T>): Promise<T> {
    try {
      return await run();
    } catch (error) {
      this.logger.error(
        {
          event: 'staff_session_check_failed',
          ...errorFields(error),
          ip: req.ip,
          requestId: requestIdOf(req),
        },
        'staff session check failed',
      );
      throw new InternalServerErrorException();
    }
  }
}
