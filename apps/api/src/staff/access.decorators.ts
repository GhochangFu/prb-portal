// The access markers of the routes of the admin group (R1-07, design 16: each endpoint checks the
// login and the permission on the server). Each route has exactly 1 marker: @Public() (of
// common/public.decorator.ts), @StaffPending(), @StaffSession() or @RequirePermission(code,
// scope). StaffGuard reads the marker; StaffRouteCheck stops the start when a route has no marker
// or more than 1. A marker adds its value to a list, so that the check sees 2 markers on 1 route.
import { SetMetadata } from '@nestjs/common';
import type { Reflector } from '@nestjs/core';
import type { PermissionCode } from '@prb/staff';

export const STAFF_ACCESS = 'prb:staffAccess';

// Where the guard reads the drive, the board or the venue: the names of path parameters. The kind
// all is for a permission that has no drive (for example staff.manage).
export type RouteScope =
  | { kind: 'all' }
  | { kind: 'drive'; drive: string }
  | { kind: 'board'; drive: string; board: string }
  | { kind: 'venue'; drive: string; venue: string };

export type StaffAccess =
  | { kind: 'pending' }
  | { kind: 'session'; whenPasswordMustChange: boolean }
  | { kind: 'permission'; code: string; scope: RouteScope };

type AccessDecorator = MethodDecorator & ClassDecorator;

function accessMarker(access: StaffAccess): AccessDecorator {
  return (target: object, _key?: string | symbol, descriptor?: PropertyDescriptor): void => {
    // A method marker is on the function of the method, as SetMetadata of NestJS does.
    const holder: object = descriptor === undefined ? target : (descriptor.value as object);
    const found: unknown = Reflect.getMetadata(STAFF_ACCESS, holder);
    const list: StaffAccess[] = Array.isArray(found) ? (found as StaffAccess[]) : [];
    Reflect.defineMetadata(STAFF_ACCESS, [...list, access], holder);
  };
}

// Only the pending cookie of login step 1 (the second factor and the enrolment).
export const StaffPending = (): AccessDecorator => accessMarker({ kind: 'pending' });

// A full session, with no permission. whenPasswordMustChange true: the route also serves an
// account that must change its password.
export const StaffSession = (options: { whenPasswordMustChange?: boolean } = {}): AccessDecorator =>
  accessMarker({
    kind: 'session',
    whenPasswordMustChange: options.whenPasswordMustChange ?? false,
  });

// A full session and the permission in the scope of the route.
export const RequirePermission = (code: PermissionCode, scope: RouteScope): AccessDecorator =>
  accessMarker({ kind: 'permission', code, scope });

// R1-52: StaffGuard does not move the idle end of the session for this route. The handler moves
// it itself, after its audit row (POST /admin/v1/session/extend). This is not an access marker:
// the route still needs exactly 1 access marker.
export const NO_SESSION_TOUCH = 'prb:staffNoTouch';
export const NoSessionTouch = (): MethodDecorator => SetMetadata(NO_SESSION_TOUCH, true);

// Each access marker of a route: the markers of the method, then the markers of the class. A marker
// on the class and a marker on the method are 2 markers. StaffGuard and StaffRouteCheck read the
// markers with this function, so they count the same markers.
export function accessMarkersOf(
  reflector: Reflector,
  targets: Parameters<Reflector['getAll']>[1],
): StaffAccess[] {
  return reflector
    .getAll<unknown[]>(STAFF_ACCESS, targets)
    .flatMap((list) => (Array.isArray(list) ? (list as StaffAccess[]) : []));
}
