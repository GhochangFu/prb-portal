import { Controller, Get, Inject, Res } from '@nestjs/common';
import type { ApiGroup } from '@prb/config';
import type { Response } from 'express';
import { Public } from '../common/public.decorator.js';
import { API_GROUP } from '../tokens.js';
import { type CheckState, HealthService } from './health.service.js';

export interface HealthBody {
  status: 'ok' | 'error';
  group: ApiGroup;
  checks: { postgres: CheckState; redis: CheckState };
}

@Controller('health')
export class HealthController {
  constructor(
    private readonly health: HealthService,
    @Inject(API_GROUP) private readonly group: ApiGroup,
  ) {}

  @Public()
  @Get()
  async check(@Res({ passthrough: true }) res: Response): Promise<HealthBody> {
    const [postgres, redis] = await Promise.all([this.health.postgres(), this.health.redisState()]);
    const ok = postgres === 'up' && redis === 'up';
    res.status(ok ? 200 : 503);
    return { status: ok ? 'ok' : 'error', group: this.group, checks: { postgres, redis } };
  }
}
