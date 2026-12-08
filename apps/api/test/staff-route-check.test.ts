// The route check of the admin group M (R1-07, TC-R1-07-55): each route has exactly 1 access
// marker (@Public(), @StaffPending(), @StaffSession() or @RequirePermission(code, scope)), the code
// is in the catalogue, the scope kind is allowed for the code, and each path parameter of the
// scope is in the path. Else the app does not start.
import { randomBytes } from 'node:crypto';
import {
  Controller,
  Get,
  Module,
  UnauthorizedException,
  type ExecutionContext,
  type Type,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { PermissionCode } from '@prb/staff';
import { pino } from 'pino';
import { describe, expect, it, vi } from 'vitest';
import { Public } from '../src/common/public.decorator.js';
import { RequirePermission, StaffPending, StaffSession } from '../src/staff/access.decorators.js';
import { StaffRouteCheck, routeProblems, type RouteInfo } from '../src/staff/route-check.js';
import { StaffGuard } from '../src/staff/staff.guard.js';
import type { StaffRuntime } from '../src/staff/staff.runtime.js';
import { useStaffWorld } from './staff-world.js';

const world = useStaffWorld();

@Controller('admin/v1/probe')
class UnmarkedController {
  @Get('unmarked')
  unmarked(): string {
    return 'no marker';
  }
}

@Controller('admin/v1/probe')
class TwoMarkersController {
  @Public()
  @RequirePermission('staff.manage', { kind: 'all' })
  @Get('two')
  two(): string {
    return 'two markers';
  }
}

// 1 marker on the class and 1 marker on the method: 2 markers on 1 route.
@StaffSession()
@Controller('admin/v1/probe')
class ClassAndMethodMarkerController {
  @RequirePermission('staff.manage', { kind: 'all' })
  @Get('class-and-method')
  both(): string {
    return 'two markers';
  }
}

@Controller('admin/v1/probe')
class UnknownCodeController {
  @RequirePermission('no.such.code' as PermissionCode, { kind: 'all' })
  @Get('unknown')
  unknown(): string {
    return 'unknown code';
  }
}

@Controller('admin/v1/probe')
class MissingParameterController {
  @RequirePermission('helpdesk.search', { kind: 'drive', drive: 'x' })
  @Get('drives/:d/missing')
  missing(): string {
    return 'no :x';
  }
}

function moduleOf(controller: Type): Type {
  @Module({ controllers: [controller] })
  class OneControllerModule {}
  return OneControllerModule;
}

async function startError(controller: Type): Promise<string> {
  let error: unknown;
  try {
    await world().m({ modules: [moduleOf(controller)] });
  } catch (e) {
    error = e;
  }
  expect(error).toBeInstanceOf(Error);
  const message = (error as Error).message;
  expect(message).toMatch(/^staff_route_check_failed: /);
  return message;
}

describe('the route check of the admin group', () => {
  it('TC-R1-07-55 each route has exactly 1 access marker, or the app does not start', async () => {
    const w = world();
    // (a) The real modules (with the probe routes) start.
    const m = await w.m();
    const routes = m.app.get(StaffRouteCheck).routes();
    expect(routes.length).toBeGreaterThan(0);
    for (const route of routes) {
      const label = `${route.method} ${route.path}`;
      expect(route.isPublic ? route.access.length : route.access.length - 1, label).toBe(0);
    }
    expect(routes.map((route) => `${route.method} ${route.path}`)).toEqual(
      expect.arrayContaining([
        'GET /health',
        'GET /admin/v1/meta',
        'GET /admin/v1/me',
        'GET /admin/v1/probe/drives/:d/helpdesk',
        'POST /admin/v1/probe/write',
      ]),
    );
    expect(routes.find((route) => route.path === '/admin/v1/me')?.access).toEqual([
      { kind: 'session', whenPasswordMustChange: true },
    ]);

    // (b) to (e): the start stops with a message that names the method and the path.
    expect(await startError(UnmarkedController)).toContain(
      'GET /admin/v1/probe/unmarked: no access marker',
    );
    expect(await startError(TwoMarkersController)).toContain(
      'GET /admin/v1/probe/two: more than 1 access marker',
    );
    expect(await startError(UnknownCodeController)).toContain(
      'GET /admin/v1/probe/unknown: unknown permission no.such.code',
    );
    expect(await startError(MissingParameterController)).toContain(
      'GET /admin/v1/probe/drives/:d/missing: no path parameter :x',
    );
  });

  it('TC-R1-07-55 [class and method marker] a class marker and a method marker on 1 route stop the start', async () => {
    expect(await startError(ClassAndMethodMarkerController)).toContain(
      'GET /admin/v1/probe/class-and-method: more than 1 access marker',
    );
  });

  it('TC-R1-07-55 [guard markers] StaffGuard counts a class marker and a method marker as 2: 401 with no session read', async () => {
    const use = vi.fn(() => Promise.resolve(undefined));
    const runtime = {
      config: { consoleOrigin: 'https://console.example.test' },
      sessions: { use },
    } as unknown as StaffRuntime;
    const guard = new StaffGuard(new Reflector(), pino({ enabled: false }), runtime);
    const req = {
      ip: '203.0.113.7',
      method: 'GET',
      params: {},
      headers: { cookie: `__Host-prb_staff=${randomBytes(32).toString('base64url')}` },
    };
    const context = {
      switchToHttp: () => ({ getRequest: () => req }),
      getHandler: (): unknown => Reflect.get(ClassAndMethodMarkerController.prototype, 'both'),
      getClass: () => ClassAndMethodMarkerController,
    } as unknown as ExecutionContext;
    await expect(guard.canActivate(context)).rejects.toBeInstanceOf(UnauthorizedException);
    expect(use).not.toHaveBeenCalled();
  });

  it('TC-R1-07-55 (unit) routeProblems gives a line for each problem', () => {
    const route = (path: string, isPublic: boolean, access: RouteInfo['access']): RouteInfo => ({
      method: 'GET',
      path,
      isPublic,
      access,
    });
    const routes: RouteInfo[] = [
      route('/ok/public', true, []),
      route('/ok/pending', false, [{ kind: 'pending' }]),
      route('/ok/session', false, [{ kind: 'session', whenPasswordMustChange: false }]),
      route('/ok/drives/:d/boards/:b', false, [
        {
          kind: 'permission',
          code: 'verification.work',
          scope: { kind: 'board', drive: 'd', board: 'b' },
        },
      ]),
      route('/ok/drives/:d/venues/:v', false, [
        {
          kind: 'permission',
          code: 'interview.marks',
          scope: { kind: 'venue', drive: 'd', venue: 'v' },
        },
      ]),
      route('/bad/none', false, []),
      route('/bad/public-and-session', true, [{ kind: 'session', whenPasswordMustChange: false }]),
      route('/bad/two', false, [{ kind: 'pending' }, { kind: 'pending' }]),
      route('/bad/code', false, [{ kind: 'permission', code: 'toString', scope: { kind: 'all' } }]),
      route('/bad/scope', false, [
        { kind: 'permission', code: 'staff.manage', scope: { kind: 'drive', drive: 'd' } },
      ]),
      route('/bad/drives/:d/boards/:x', false, [
        {
          kind: 'permission',
          code: 'verification.work',
          scope: { kind: 'board', drive: 'd', board: 'b' },
        },
      ]),
      route('/bad/venues/:v', false, [
        {
          kind: 'permission',
          code: 'interview.marks',
          scope: { kind: 'venue', drive: 'd', venue: 'v' },
        },
      ]),
    ];
    expect(routeProblems(routes)).toEqual([
      'GET /bad/none: no access marker',
      'GET /bad/public-and-session: more than 1 access marker',
      'GET /bad/two: more than 1 access marker',
      'GET /bad/code: unknown permission toString',
      'GET /bad/scope: scope drive is not allowed for staff.manage',
      'GET /bad/drives/:d/boards/:x: no path parameter :b',
      'GET /bad/venues/:v: no path parameter :d',
    ]);
    expect(routeProblems([])).toEqual([]);
  });

  it('TC-R1-07-55 (markers) the markers of 1 route are kept in a list', () => {
    class Marked {
      both(): void {
        // A method with 2 markers.
      }
    }
    const descriptor = Object.getOwnPropertyDescriptor(Marked.prototype, 'both');
    if (descriptor === undefined) throw new Error('no method');
    StaffPending()(Marked.prototype, 'both', descriptor);
    StaffSession()(Marked.prototype, 'both', descriptor);
    StaffSession({ whenPasswordMustChange: true })(Marked);
    expect(Reflect.getMetadata('prb:staffAccess', descriptor.value as object)).toEqual([
      { kind: 'pending' },
      { kind: 'session', whenPasswordMustChange: false },
    ]);
    expect(Reflect.getMetadata('prb:staffAccess', Marked)).toEqual([
      { kind: 'session', whenPasswordMustChange: true },
    ]);
  });
});
