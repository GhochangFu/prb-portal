// The route tables of the contact change by staff (R1-105): the markers of the routes of the admin
// group, the public routes of the candidate group, and no value of a person in a path or a query.
import { ROUTE_ARGS_METADATA } from '@nestjs/common/constants.js';
import { RouteParamtypes } from '@nestjs/common/enums/route-paramtypes.enum.js';
import { DiscoveryModule } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import { getMetadataStorage } from 'class-validator';
import { describe, expect, it } from 'vitest';
import { ContactRequestController } from '../src/contact-request/admin/contact-request.controller.js';
import { ListQueryDto } from '../src/contact-request/admin/contact-request.dto.js';
import { ContactRequestService } from '../src/contact-request/admin/contact-request.service.js';
import { ContactFinderController } from '../src/contact-request/admin/finder.controller.js';
import { ContactFinderService } from '../src/contact-request/admin/finder.service.js';
import { ContactReviewService } from '../src/contact-request/admin/review.service.js';
import { ContactRequestAccountController } from '../src/contact-request/candidate/account.controller.js';
import { ContactRequestAccountService } from '../src/contact-request/candidate/account.service.js';
import { ContactRequestPublicController } from '../src/contact-request/candidate/public.controller.js';
import { ContactRequestPublicService } from '../src/contact-request/candidate/public.service.js';
import { StaffRouteCheck, routeProblems, type RouteInfo } from '../src/staff/route-check.js';
import { StaffSecondFactorController } from '../src/staff/session/second-factor.controller.js';
import { StaffSecondFactorService } from '../src/staff/session/second-factor.service.js';

const ADMIN = [ContactFinderController, ContactRequestController, StaffSecondFactorController];
const CANDIDATE = [ContactRequestPublicController, ContactRequestAccountController];
const SERVICES = [
  ContactFinderService,
  ContactRequestService,
  ContactReviewService,
  StaffSecondFactorService,
  ContactRequestPublicService,
  ContactRequestAccountService,
];

type Controller = (typeof ADMIN | typeof CANDIDATE)[number];

async function routesOf(controllers: Controller[]): Promise<RouteInfo[]> {
  const module = await Test.createTestingModule({
    imports: [DiscoveryModule],
    controllers,
    providers: [
      StaffRouteCheck,
      ...SERVICES.map((service) => ({ provide: service, useValue: {} })),
    ],
  }).compile();
  try {
    return module.get(StaffRouteCheck).routes();
  } finally {
    await module.close();
  }
}

const nameOf = (route: RouteInfo): string => `${route.method} ${route.path}`;
const permission = (code: string) => ({ kind: 'permission', code, scope: { kind: 'all' } });

// The handlers of the controllers that read @Query, each "<class>.<method>" with the data (the
// name of 1 key, or undefined for all keys) and the class of the argument.
function queryReaders(controllers: Controller[]): Record<string, { data: unknown; type: unknown }> {
  const readers: Record<string, { data: unknown; type: unknown }> = {};
  for (const controller of controllers) {
    const prototype = controller.prototype as object;
    for (const name of Object.getOwnPropertyNames(prototype)) {
      const args = (Reflect.getMetadata(ROUTE_ARGS_METADATA, controller, name) ?? {}) as Record<
        string,
        { index: number; data?: unknown }
      >;
      const types = (Reflect.getMetadata('design:paramtypes', prototype, name) ?? []) as unknown[];
      for (const [key, { index, data }] of Object.entries(args)) {
        if (key.split(':')[0] !== String(RouteParamtypes.QUERY)) continue;
        readers[`${controller.name}.${name}`] = { data, type: types[index] };
      }
    }
  }
  return readers;
}

describe('the routes of the contact change by staff', () => {
  it('TC-R1-105-09 each admin route has exactly 1 marker, and the renew route needs only the session', async () => {
    const routes = await routesOf(ADMIN);
    expect(Object.fromEntries(routes.map((route) => [nameOf(route), route.access]))).toStrictEqual({
      'POST /admin/v1/contact-requests': [permission('candidate.contact_change')],
      'POST /admin/v1/contact-requests/find': [permission('candidate.contact_change')],
      'GET /admin/v1/contact-requests/candidates/:candidateId': [
        permission('candidate.contact_change'),
      ],
      'GET /admin/v1/contact-requests': [permission('candidate.contact_change_review')],
      'GET /admin/v1/contact-requests/:id': [permission('candidate.contact_change_review')],
      'POST /admin/v1/contact-requests/:id/cancel': [permission('candidate.contact_change_review')],
      'POST /admin/v1/session/second-factor/renew': [
        { kind: 'session', whenPasswordMustChange: false },
      ],
    });
    expect(routes.filter((route) => route.isPublic)).toEqual([]);
    expect(routeProblems(routes)).toEqual([]);
  });

  it('TC-R1-105-09 only the codes and the complete are public in the candidate group', async () => {
    const routes = await routesOf(CANDIDATE);
    expect(
      Object.fromEntries(routes.map((route) => [nameOf(route), route.isPublic])),
    ).toStrictEqual({
      'POST /candidate/v1/contact-request/codes': true,
      'POST /candidate/v1/contact-request/complete': true,
      'GET /candidate/v1/account/contact-request': false,
      'POST /candidate/v1/account/contact-request/refuse': false,
    });
  });

  it('TC-R1-105-09 no path has another parameter than an ID, and only the list reads the query', async () => {
    const routes = [...(await routesOf(ADMIN)), ...(await routesOf(CANDIDATE))];
    const names = routes.flatMap((route) =>
      [...route.path.matchAll(/:([^/]+)/g)].map((match) => match[1]),
    );
    expect([...new Set(names)].sort()).toEqual(['candidateId', 'id']);

    expect(queryReaders([...ADMIN, ...CANDIDATE])).toStrictEqual({
      'ContactRequestController.list': { data: undefined, type: ListQueryDto },
    });
    // The ValidationPipe refuses each key that has no rule in the class.
    const rules = getMetadataStorage().getTargetValidationMetadatas(ListQueryDto, '', false, false);
    expect([...new Set(rules.map((rule) => rule.propertyName))].sort()).toEqual([
      'cursor',
      'state',
    ]);
  });
});
