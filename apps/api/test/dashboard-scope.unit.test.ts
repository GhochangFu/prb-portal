// The drive scope of the dashboard (R1-24, design §10): the list keeps only the drives that the
// permission check allows, and the guard refuses the statistics of a drive outside the scope
// before the service runs. No real account has a 1-drive dashboard scope yet (R1-07
// TC-R1-07-77, owner question Q3), so the check is a test double.
import { ForbiddenException, type ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { StaffAccount, StaffGrant } from '@prb/staff';
import { pino } from 'pino';
import { describe, expect, it, vi } from 'vitest';
import { DashboardController } from '../src/dashboard/dashboard.controller.js';
import { visibleDrives } from '../src/dashboard/drive-scope.js';
import { StaffGuard } from '../src/staff/staff.guard.js';
import type { StaffRuntime } from '../src/staff/staff.runtime.js';

const ACCOUNT: StaffAccount = {
  id: '6f1c2b9e-7d4a-4c1e-9b2f-0a1b2c3d4e5f',
  email: 'pu9@prb.example.test',
  name: 'ASHA DAS',
  role: 'prb_user',
  status: 'active',
  passwordHash: 'not-a-hash',
  passwordMustChange: false,
  firstPasswordExpiresAt: null,
  totpSecretEnc: 'not-a-secret',
  totpEnabledAt: new Date('2026-12-01T00:00:00.000Z'),
};

// The double of the decision: true only for (dashboard.read, drive kpsi26).
const onlyKpsi26 = vi.hoisted(
  () =>
    (
      _role: string,
      _grants: readonly unknown[],
      code: string,
      target: { kind: string; driveCode?: string },
    ) =>
      code === 'dashboard.read' && target.kind === 'drive' && target.driveCode === 'kpsi26',
);

vi.mock('@prb/staff', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@prb/staff')>();
  return {
    ...actual,
    allows: vi.fn(onlyKpsi26),
    findStaffById: vi.fn(() => Promise.resolve(ACCOUNT)),
    activeGrantsOf: vi.fn(() => Promise.resolve([] as StaffGrant[])),
  };
});

const CONSOLE_ORIGIN = 'https://console.prb.example.test';
const TOKEN = 'a'.repeat(43);

function guard(): StaffGuard {
  const runtime = {
    config: { consoleOrigin: CONSOLE_ORIGIN },
    db: {},
    sessions: {
      use: vi.fn(() => Promise.resolve({ accountId: ACCOUNT.id, createdAt: 0, lastSeenAt: 0 })),
      endAll: vi.fn(() => Promise.resolve()),
    },
  } as unknown as StaffRuntime;
  return new StaffGuard(new Reflector(), pino({ level: 'silent' }), runtime);
}

// The handler of the statistics route (the function that holds its access marker).
const HANDLER: unknown = Reflect.get(DashboardController.prototype, 'statistics');

// The context of GET /admin/v1/dashboard/drives/:driveCode/statistics.
function statisticsContext(driveCode: string): ExecutionContext {
  const req = {
    ip: '203.0.113.7',
    method: 'GET',
    headers: { cookie: `__Host-prb_staff=${TOKEN}`, origin: CONSOLE_ORIGIN },
    params: { driveCode },
    query: {},
  };
  return {
    switchToHttp: () => ({ getRequest: () => req }),
    getHandler: () => HANDLER,
    getClass: () => DashboardController,
  } as unknown as ExecutionContext;
}

describe('the drive scope of the dashboard', () => {
  it('TC-R1-24-45 (b) the filter keeps only the drives that the check allows', () => {
    const drives = ['kpc26', 'kpsi26', 'wbpc26'].map((driveCode) => ({ driveCode }));
    const can = (driveCode: string): boolean =>
      onlyKpsi26('prb_user', [], 'dashboard.read', { kind: 'drive', driveCode });
    expect(visibleDrives(drives, can).map((drive) => drive.driveCode)).toEqual(['kpsi26']);
    expect(visibleDrives([], can)).toEqual([]);
  });

  it('TC-R1-24-45 (c) the guard refuses a drive outside the scope', async () => {
    await expect(guard().canActivate(statisticsContext('wbpc26'))).rejects.toBeInstanceOf(
      ForbiddenException,
    );
    await expect(guard().canActivate(statisticsContext('kpsi26'))).resolves.toBe(true);
  });
});
