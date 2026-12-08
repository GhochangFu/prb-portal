// The probe routes of the admin group M (R1-07 test-case file, only in the tests): PH, PV, PVD, PD
// and PW. Each route has 1 access marker, and each probe counts its calls. PW writes 1
// audit_event probe.write with the audit context of the request.
import { Controller, Get, HttpCode, Inject, Module, Param, Post, Req } from '@nestjs/common';
import { withAudit } from '@prb/audit';
import type { Request } from 'express';
import { auditContextOf } from '../src/audit/request-audit.js';
import { RequirePermission } from '../src/staff/access.decorators.js';
import type { StaffRuntime } from '../src/staff/staff.runtime.js';
import { STAFF_RUNTIME } from '../src/staff/tokens.js';

export type ProbeName = 'PH' | 'PV' | 'PVD' | 'PD' | 'PW';

// The calls of each probe. The staff world sets each count to 0 before each test.
export const probeCalls: Record<ProbeName, number> = { PH: 0, PV: 0, PVD: 0, PD: 0, PW: 0 };

export function resetProbeCalls(): void {
  for (const name of Object.keys(probeCalls) as ProbeName[]) probeCalls[name] = 0;
}

// The paths of the probes.
export const PH = (d: string): string => `/admin/v1/probe/drives/${d}/helpdesk`;
export const PV = (d: string, b: string): string =>
  `/admin/v1/probe/drives/${d}/boards/${b}/verification`;
export const PVD = (d: string): string => `/admin/v1/probe/drives/${d}/verification`;
export const PD = (d: string): string => `/admin/v1/probe/drives/${d}/dashboard`;
export const PW = '/admin/v1/probe/write';

@Controller('admin/v1/probe')
class StaffProbeController {
  constructor(@Inject(STAFF_RUNTIME) private readonly runtime: StaffRuntime) {}

  @RequirePermission('helpdesk.search', { kind: 'drive', drive: 'd' })
  @Get('drives/:d/helpdesk')
  helpdesk(@Param('d') d: string): { probe: ProbeName; drive: string } {
    probeCalls.PH += 1;
    return { probe: 'PH', drive: d };
  }

  @RequirePermission('verification.work', { kind: 'board', drive: 'd', board: 'b' })
  @Get('drives/:d/boards/:b/verification')
  boardVerification(@Param('d') d: string): { probe: ProbeName; drive: string } {
    probeCalls.PV += 1;
    return { probe: 'PV', drive: d };
  }

  @RequirePermission('verification.work', { kind: 'drive', drive: 'd' })
  @Get('drives/:d/verification')
  driveVerification(@Param('d') d: string): { probe: ProbeName; drive: string } {
    probeCalls.PVD += 1;
    return { probe: 'PVD', drive: d };
  }

  @RequirePermission('dashboard.read', { kind: 'drive', drive: 'd' })
  @Get('drives/:d/dashboard')
  dashboard(@Param('d') d: string): { probe: ProbeName; drive: string } {
    probeCalls.PD += 1;
    return { probe: 'PD', drive: d };
  }

  @RequirePermission('staff.manage', { kind: 'all' })
  @Post('write')
  @HttpCode(200)
  async write(@Req() req: Request): Promise<{ probe: ProbeName }> {
    probeCalls.PW += 1;
    const context = auditContextOf(req, { action: 'probe.write', objectType: 'probe' });
    await withAudit(this.runtime.db, context, () => Promise.resolve());
    return { probe: 'PW' };
  }
}

@Module({ controllers: [StaffProbeController] })
export class StaffProbeModule {}
