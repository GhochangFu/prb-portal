import { Controller, Get, Inject, Res } from '@nestjs/common';
import type { Response } from 'express';
import { type CheckState, HealthService } from './health.service.js';

export interface HealthBody {
  status: 'ok' | 'error';
  service: 'otp';
  checks: { redis: CheckState; queueRedis: CheckState };
}

@Controller('health')
export class HealthController {
  constructor(@Inject(HealthService) private readonly health: HealthService) {}

  @Get()
  async check(@Res({ passthrough: true }) res: Response): Promise<HealthBody> {
    const [redis, queueRedis] = await Promise.all([
      this.health.redisState(),
      this.health.queueRedisState(),
    ]);
    const ok = redis === 'up' && queueRedis === 'up';
    res.status(ok ? 200 : 503);
    return { status: ok ? 'ok' : 'error', service: 'otp', checks: { redis, queueRedis } };
  }
}
