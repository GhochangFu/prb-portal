import 'reflect-metadata';
import {
  Global,
  Module,
  type NestApplicationOptions,
  type Type,
  ValidationPipe,
} from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import {
  createHttpLogger,
  createLogger,
  httpTelemetry,
  LOGGER,
  noStore,
  PinoNestLogger,
  SafeErrorFilter,
} from '@prb/http';
import type { Telemetry } from '@prb/telemetry';
import helmet from 'helmet';
import type { DestinationStream, Logger } from 'pino';
import { AppModule } from './app.module.js';
import type { OtpAppConfig } from './config.js';
import type { OtpAppOptions, OtpRuntime } from './otp/otp.runtime.js';
import { PortalRequestGuard } from './portal-request.guard.js';
import { OTP_RUNTIME } from './tokens.js';

export interface CreateAppOptions {
  // Where the log lines go. Default: standard output.
  logStream?: DestinationStream;
  // The clock, the directory, the templates and the queue prefix of the OTP routes (tests).
  otp?: OtpAppOptions;
  // The telemetry handle of the service (R1-40). Default: no spans and no metrics.
  telemetry?: Telemetry;
  // true (default): NestJS handles SIGTERM and SIGINT. main.ts gives false: it closes the app and
  // flushes the telemetry itself (planner decision P9).
  signals?: boolean;
}

// The logger and the settings of the OTP module, for all modules of the app.
function sharedModule(logger: Logger, runtime: OtpRuntime): Type {
  @Global()
  @Module({
    providers: [
      { provide: LOGGER, useValue: logger },
      { provide: OTP_RUNTIME, useValue: runtime },
    ],
    exports: [LOGGER, OTP_RUNTIME],
  })
  class SharedModule {}
  return SharedModule;
}

// The same HTTP set-up as the API (apps/api): the security headers, the strict body, the trusted
// proxies, the request log, the safe error body and the shutdown hooks. Each request that changes
// data needs the Origin of the portal and a JSON body (PortalRequestGuard, owner review 2 I2).
export async function createApp(
  config: OtpAppConfig,
  options: CreateAppOptions = {},
): Promise<NestExpressApplication> {
  const logger = createLogger(
    { logLevel: config.logLevel, base: { service: 'otp' } },
    options.logStream,
  );
  // R1-139: a fixed code is only for a test server. The line does not show the code.
  if (config.otp.testServerCode !== undefined) {
    logger.warn({ event: 'test_server_code_enabled' }, 'test_server_code_enabled');
  }
  const telemetry = options.telemetry;
  const runtime: OtpRuntime = {
    config: config.otp,
    botCheck: config.botCheck,
    redisUrl: config.redisUrl,
    redisQueueUrl: config.redisQueueUrl,
    directoryDatabaseUrl: config.directoryDatabaseUrl,
    options: {
      ...(options.otp ?? {}),
      ...(telemetry === undefined ? {} : { telemetry }),
    },
  };
  const root = AppModule.forRedis(config.redisUrl, config.redisQueueUrl, [
    sharedModule(logger, runtime),
  ]);
  const nestOptions: NestApplicationOptions = {
    logger: new PinoNestLogger(logger),
    abortOnError: false,
  };
  const app = await NestFactory.create<NestExpressApplication>(root, nestOptions);
  app.disable('x-powered-by');
  // req.ip is the client address that the last trustProxyHops proxies give in X-Forwarded-For.
  // With 0, X-Forwarded-For is not used and req.ip is the address of the connection.
  app.set('trust proxy', config.trustProxyHops);
  // The span of the request comes first, so that each log line of the request has its trace.
  if (telemetry !== undefined) app.use(httpTelemetry(telemetry));
  app.use(createHttpLogger(logger));
  app.use(helmet());
  // No browser or proxy keeps an answer: the verify route gives a verification token (R1-35).
  app.use(noStore);
  app.useGlobalGuards(new PortalRequestGuard(config.portalOrigin));
  app.useGlobalPipes(
    new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }),
  );
  app.useGlobalFilters(new SafeErrorFilter(logger));
  if (options.signals ?? true) app.enableShutdownHooks();
  return app;
}
