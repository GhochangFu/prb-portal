// The route check of the admin group (R1-07, deny by default). At the start, it reads each route
// of each controller of the app. Each route must have exactly 1 access marker: @Public() or 1 of
// the markers of access.decorators.ts. The code of @RequirePermission must be in the catalogue,
// its scope kind must be allowed for the code, and each path parameter of the scope must be in the
// path. Else the app does not start: a route with no marker is never served.
import { Injectable, type OnApplicationBootstrap, RequestMethod } from '@nestjs/common';
import { METHOD_METADATA, PATH_METADATA } from '@nestjs/common/constants.js';
import { DiscoveryService, MetadataScanner, Reflector } from '@nestjs/core';
import { PERMISSIONS, isPermissionCode, type ScopeKind } from '@prb/staff';
import { IS_PUBLIC } from '../common/public.decorator.js';
import { STAFF_ACCESS, type RouteScope, type StaffAccess } from './access.decorators.js';

export interface RouteInfo {
  method: string;
  path: string;
  isPublic: boolean;
  access: StaffAccess[]; // each marker found
}

// The names of the path parameters that a scope reads.
function scopeParameters(scope: RouteScope): string[] {
  switch (scope.kind) {
    case 'all':
      return [];
    case 'drive':
      return [scope.drive];
    case 'board':
      return [scope.drive, scope.board];
    case 'venue':
      return [scope.drive, scope.venue];
  }
}

// The problem of a permission marker, or undefined.
function permissionProblem(path: string, code: string, scope: RouteScope): string | undefined {
  if (!isPermissionCode(code)) return `unknown permission ${code}`;
  const allowed: readonly ScopeKind[] = PERMISSIONS[code].scopes;
  if (!allowed.includes(scope.kind)) return `scope ${scope.kind} is not allowed for ${code}`;
  const names = new Set([...path.matchAll(/:([A-Za-z0-9_]+)/g)].map((match) => match[1]));
  const missing = scopeParameters(scope).find((name) => !names.has(name));
  return missing === undefined ? undefined : `no path parameter :${missing}`;
}

// The problems, each as '<METHOD> <path>: <text>', in the order of the routes.
export function routeProblems(routes: readonly RouteInfo[]): string[] {
  const problems: string[] = [];
  for (const route of routes) {
    const markers = route.access.length + (route.isPublic ? 1 : 0);
    let problem: string | undefined;
    if (markers === 0) problem = 'no access marker';
    else if (markers > 1) problem = 'more than 1 access marker';
    else {
      const [access] = route.access;
      if (access?.kind === 'permission') {
        problem = permissionProblem(route.path, access.code, access.scope);
      }
    }
    if (problem !== undefined) problems.push(`${route.method} ${route.path}: ${problem}`);
  }
  return problems;
}

function texts(value: unknown): string[] {
  if (Array.isArray(value)) return value.filter((item) => typeof item === 'string');
  return typeof value === 'string' ? [value] : [];
}

// '/' + the parts, with 1 slash between the parts and no slash at the end.
function joinPath(controllerPath: string, methodPath: string): string {
  const path = `/${controllerPath}/${methodPath}`.replace(/\/+/g, '/');
  return path.length > 1 && path.endsWith('/') ? path.slice(0, -1) : path;
}

@Injectable()
export class StaffRouteCheck implements OnApplicationBootstrap {
  constructor(
    private readonly discovery: DiscoveryService,
    private readonly scanner: MetadataScanner,
    private readonly reflector: Reflector,
  ) {}

  // Each route of each controller of the app, with the markers that StaffGuard reads (handler,
  // then class).
  routes(): RouteInfo[] {
    const routes: RouteInfo[] = [];
    for (const wrapper of this.discovery.getControllers()) {
      const controller: unknown = wrapper.metatype;
      if (typeof controller !== 'function') continue;
      const prototype = controller.prototype as Record<string, unknown>;
      const controllerPaths = texts(Reflect.getMetadata(PATH_METADATA, controller));
      for (const name of this.scanner.getAllMethodNames(prototype)) {
        const handler = prototype[name];
        if (typeof handler !== 'function') continue;
        const requestMethod: unknown = Reflect.getMetadata(METHOD_METADATA, handler);
        if (typeof requestMethod !== 'number') continue;
        const targets = [handler, controller];
        const isPublic = this.reflector.getAllAndOverride<boolean | undefined>(IS_PUBLIC, targets);
        const access =
          this.reflector.getAllAndOverride<StaffAccess[] | undefined>(STAFF_ACCESS, targets) ?? [];
        for (const controllerPath of controllerPaths.length > 0 ? controllerPaths : ['']) {
          for (const methodPath of texts(Reflect.getMetadata(PATH_METADATA, handler))) {
            routes.push({
              method: RequestMethod[requestMethod] ?? String(requestMethod),
              path: joinPath(controllerPath, methodPath),
              isPublic: isPublic === true,
              access,
            });
          }
        }
      }
    }
    return routes;
  }

  onApplicationBootstrap(): void {
    const problems = routeProblems(this.routes());
    if (problems.length > 0) {
      throw new Error(`staff_route_check_failed: ${problems.join('; ')}`);
    }
  }
}
