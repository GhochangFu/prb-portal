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
import { createHttpLogger, createLogger, LOGGER, PinoNestLogger, SafeErrorFilter } from '@prb/http';
import helmet from 'helmet';
import type { DestinationStream, Logger } from 'pino';
import { AppModule } from './app.module.js';
import type { ApiConfig } from './config.js';

export interface CreateAppOptions {
  // Extra modules for this app only (tests).
  modules?: Type[];
  // Where the log lines go. Default: standard output.
  logStream?: DestinationStream;
}

function loggerModule(logger: Logger): Type {
  @Global()
  @Module({ providers: [{ provide: LOGGER, useValue: logger }], exports: [LOGGER] })
  class LoggerModule {}
  return LoggerModule;
}

export async function createApp(
  config: ApiConfig,
  options: CreateAppOptions = {},
): Promise<NestExpressApplication> {
  const logger = createLogger(
    { logLevel: config.logLevel, base: { group: config.apiGroup } },
    options.logStream,
  );
  const root = AppModule.forGroup(config, [loggerModule(logger), ...(options.modules ?? [])]);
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
