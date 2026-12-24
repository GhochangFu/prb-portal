// The parts of the staff lock with no database (R1-116): the drives of the warning, the names that
// are not the names of the login delay of R1-46, and the markers of the 3 routes.
import { readFileSync } from 'node:fs';
import { DiscoveryModule } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import { describe, expect, it } from 'vitest';
import { CandidateLockController } from '../src/candidate-lock/candidate-lock.controller.js';
import {
  CLOSING_SOON_MS,
  CandidateLockService,
  LOCK_ACTIONS,
  closingSoon,
} from '../src/candidate-lock/candidate-lock.service.js';
import { StaffRouteCheck } from '../src/staff/route-check.js';

const T0 = Date.parse('2026-12-28T06:30:00.000Z');
const drive = (driveCode: string, seconds: number, opens = -3600) => ({
  driveCode,
  name: `Drive ${driveCode}`,
  opensAt: T0 + opens * 1000,
  closesAt: T0 + seconds * 1000,
});

describe('the staff lock with no database', () => {
  it('TC-R1-116-46 the warning has each open drive that ends in the next 72 hours, the first end first', () => {
    expect(CLOSING_SOON_MS).toBe(259_200_000);
    const drives = [
      drive('d_late', 259_199),
      drive('d_end', 259_200),
      drive('d_now', 0),
      drive('d_first', 1),
      drive('d_closed', -1),
      drive('d_not_open', 7200, 3600),
      drive('d_opens_now', 9000, 0),
    ];
    expect(closingSoon(drives, new Date(T0))).toStrictEqual([
      { driveCode: 'd_first', name: 'Drive d_first', closesAt: '2026-12-28T06:30:01.000Z' },
      { driveCode: 'd_opens_now', name: 'Drive d_opens_now', closesAt: '2026-12-28T09:00:00.000Z' },
      { driveCode: 'd_late', name: 'Drive d_late', closesAt: '2026-12-31T06:29:59.000Z' },
    ]);
    expect(closingSoon([drive('d_end', 259_200)], new Date(T0))).toEqual([]);
  });

  it('TC-R1-116-07 the audit actions are not the actions of the login delay', () => {
    expect(LOCK_ACTIONS).toEqual({
      lock: 'account.staff_lock',
      unlock: 'account.staff_unlock',
      read: 'account.staff_lock_read',
    });
    for (const action of ['account.login_locked', 'account.login_unlock']) {
      expect(Object.values(LOCK_ACTIONS)).not.toContain(action);
    }
    // The log events and the error codes: a line of the login that names 1 kind never names the other.
    const read = (path: string): string =>
      readFileSync(new URL(`../src/${path}`, import.meta.url), 'utf8');
    const lockService = read('candidate-lock/candidate-lock.service.ts');
    const names = [...lockService.matchAll(/'(candidate_staff_\w+|already_locked|not_locked)'/g)];
    expect(names.length).toBeGreaterThan(0);
    expect(lockService).not.toMatch(/'(login_locked|login_refused|too_many_requests)'/);
    const login = read('account/session/login.service.ts');
    expect(login).toContain("event: 'login_staff_locked'");
    expect(login).toContain("'account_staff_locked'");
  });

  it('TC-R1-116-09 (markers) each route needs the permission candidate.account_lock for all drives', async () => {
    const module = await Test.createTestingModule({
      imports: [DiscoveryModule],
      controllers: [CandidateLockController],
      providers: [StaffRouteCheck, { provide: CandidateLockService, useValue: {} }],
    }).compile();
    const routes = module.get(StaffRouteCheck).routes();
    await module.close();
    const access = [{ kind: 'permission', code: 'candidate.account_lock', scope: { kind: 'all' } }];
    expect(
      Object.fromEntries(routes.map((route) => [`${route.method} ${route.path}`, route.access])),
    ).toStrictEqual({
      'GET /admin/v1/candidate-locks/:candidateId': access,
      'POST /admin/v1/candidate-locks/:candidateId/lock': access,
      'POST /admin/v1/candidate-locks/:candidateId/unlock': access,
    });
  });
});
