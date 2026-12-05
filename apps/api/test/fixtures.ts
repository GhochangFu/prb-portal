// Test-only modules. They are added to an app only in the tests.
import { Body, Controller, Get, HttpCode, Inject, Module, Post } from '@nestjs/common';
import { IsString } from 'class-validator';
import type { Logger } from 'pino';
import { LOGGER } from '../src/common/logger.js';
import { Public } from '../src/common/public.decorator.js';

export const calls = { echo: 0, private: 0 };

export class EchoDto {
  @IsString()
  name!: string;
}

@Controller('candidate/v1')
class CandidateTestController {
  constructor(@Inject(LOGGER) private readonly logger: Logger) {}

  @Public()
  @Get('test-error')
  fail(): never {
    throw new Error('db password p@ss');
  }

  @Public()
  @Get('test-error-secret')
  failWithSecret(): never {
    throw Object.assign(new Error('lookup failed'), {
      password: 'SECRET-5',
      detail: { aadhaar: '777766665555' },
    });
  }

  // Like an HTTP client of another service that was refused: a server fault with a 4xx status.
  @Public()
  @Get('test-error-status')
  failWithStatus(): never {
    throw Object.assign(new Error('upstream refused the service login'), { status: 401 });
  }

  @Public()
  @HttpCode(200)
  @Post('test-echo')
  echo(@Body() body: EchoDto): { name: string } {
    calls.echo += 1;
    return { name: body.name };
  }

  // No @Public(): the guard must refuse a caller without a login.
  @Get('test-private')
  privateRoute(): { ok: boolean } {
    calls.private += 1;
    return { ok: true };
  }

  @Public()
  @Get('test-log-date')
  logDate(): { ok: boolean } {
    this.logger.info({ at: new Date('2026-01-02T03:04:05.000Z') }, 'test date');
    return { ok: true };
  }

  @Public()
  @Post('test-log')
  log(@Body() body: unknown): { ok: boolean } {
    this.logger.info({ body }, 'test');
    return { ok: true };
  }
}

@Module({ controllers: [CandidateTestController] })
export class CandidateTestModule {}

@Controller('admin/v1')
class AdminOnlyController {
  @Public()
  @Get('test-only')
  only(): { ok: boolean } {
    return { ok: true };
  }
}

@Module({ controllers: [AdminOnlyController] })
export class AdminOnlyTestModule {}
