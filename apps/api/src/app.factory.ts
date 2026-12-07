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
import { ConfigError } from '@prb/config';
import helmet from 'helmet';
import type { DestinationStream, Logger } from 'pino';
import { AppModule } from './app.module.js';
import { SafeErrorFilter } from './common/error.filter.js';
import { createHttpLogger, createLogger, LOGGER } from './common/logger.js';
import { PinoNestLogger } from './common/nest-logger.js';
import type { ApiConfig } from './config.js';
import type { OtpAppOptions, OtpRuntime } from './otp/otp.runtime.js';
import { OTP_RUNTIME } from './tokens.js';

export interface CreateAppOptions {
  // Extra modules for this app only (tests).
  modules?: Type[];
  // Where the log lines go. Default: standard output.
  logStream?: DestinationStream;
  // The clock, the directory, the templates and the queue prefix of the OTP routes (tests).
  otp?: OtpAppOptions;
}

function loggerModule(logger: Logger): Type {
  @Global()
  @Module({ providers: [{ provide: LOGGER, useValue: logger }], exports: [LOGGER] })
  class LoggerModule {}
  return LoggerModule;
}

// The settings of the OTP module. Only the candidate group gets this module.
function otpRuntimeModule(runtime: OtpRuntime): Type {
  @Global()
  @Module({ providers: [{ provide: OTP_RUNTIME, useValue: runtime }], exports: [OTP_RUNTIME] })
  class OtpRuntimeModule {}
  return OtpRuntimeModule;
}

// The modules that the group needs from the settings. The candidate group has the OTP routes:
// it does not start without the OTP settings.
function settingsModules(config: ApiConfig, options: CreateAppOptions): Type[] {
  if (config.apiGroup !== 'candidate') return [];
  if (config.otp === undefined) throw new ConfigError(['OTP_HMAC_KEY', 'NOTIFY_JOB_KEY']);
  return [
    otpRuntimeModule({ config: config.otp, redisUrl: config.redisUrl, options: options.otp ?? {} }),
  ];
}

export async function createApp(
  config: ApiConfig,
  options: CreateAppOptions = {},
): Promise<NestExpressApplication> {
  const groupModules = settingsModules(config, options);
  const logger = createLogger(config, options.logStream);
  const root = AppModule.forGroup(config, [
    loggerModule(logger),
    ...groupModules,
    ...(options.modules ?? []),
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
  app.use(createHttpLogger(logger));
  app.use(helmet());
  app.useGlobalPipes(
    new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }),
  );
  app.useGlobalFilters(new SafeErrorFilter(logger));
  app.enableShutdownHooks();
  return app;
}
