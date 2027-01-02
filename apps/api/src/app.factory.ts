import 'reflect-metadata';
import {
  type DynamicModule,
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
import { AccountCoreModule } from './account/account-core.module.js';
import type { AccountAppOptions } from './account/account.runtime.js';
import { AppModule } from './app.module.js';
import type { ApiConfig } from './config.js';
import { seatMatrixBody } from './drive-draft/matrix-body.js';
import { HelpdeskModule } from './helpdesk/helpdesk.module.js';
import { HELPDESK_SEARCH_PATH, helpdeskSearchBody } from './helpdesk/raw-body.js';
import { StaffCoreModule } from './staff/staff-core.module.js';
import type { StaffAppOptions } from './staff/staff.runtime.js';

export type { AccountAppOptions } from './account/account.runtime.js';
export type { StaffAppOptions } from './staff/staff.runtime.js';
// The entry api/app (in the form of otp/app): the portal e2e setup starts the candidate group in its
// own process with these 2 functions.
export { loadApiConfig } from './config.js';
export type { ApiConfig } from './config.js';

// The largest JSON body of the candidate group, in bytes (R1-12). A larger body gets 413
// payload_too_large from SafeErrorFilter.
export const CANDIDATE_BODY_LIMIT_BYTES = 16384;

export interface CreateAppOptions {
  // Extra modules for this app only (tests).
  modules?: Type[];
  // Where the log lines go. Default: standard output.
  logStream?: DestinationStream;
  // The clock, the queue prefix and the hasher of the candidate accounts (tests).
  account?: AccountAppOptions;
  // The clock, the hasher and the notifier of the staff accounts (tests).
  staff?: StaffAppOptions;
  // The telemetry handle of the group (R1-40). Default: no spans and no metrics.
  telemetry?: Telemetry;
  // false: no handlers of SIGTERM and SIGINT. main.ts stops the app and then flushes the
  // telemetry itself (planner decision P9). Default true.
  signals?: boolean;
}

function loggerModule(logger: Logger): Type {
  @Global()
  @Module({ providers: [{ provide: LOGGER, useValue: logger }], exports: [LOGGER] })
  class LoggerModule {}
  return LoggerModule;
}

function telemetryOption(options: CreateAppOptions): { telemetry?: Telemetry } {
  return options.telemetry === undefined ? {} : { telemetry: options.telemetry };
}

// The core modules that need the settings: the candidate accounts in the candidate group (R1-06),
// the staff accounts in the admin group (R1-07). The helpdesk (R1-25) is here and not in
// GROUP_MODULES of groups.ts: it needs the Aadhaar key ring of the settings of the admin group.
function groupCoreModules(config: ApiConfig, options: CreateAppOptions): DynamicModule[] {
  const connections = {
    centralDatabaseUrl: config.centralDatabaseUrl,
    redisUrl: config.redisUrl,
    redisQueueUrl: config.redisQueueUrl,
  };
  if (config.apiGroup === 'admin') {
    // loadApiConfig gives the settings of the staff accounts for this group.
    if (config.staff === undefined) throw new Error('staff_settings_missing');
    if (config.helpdesk === undefined) throw new Error('helpdesk_settings_missing');
    if (config.staffOtp === undefined) throw new Error('staff_otp_settings_missing');
    const staff = { ...options.staff, ...telemetryOption(options) };
    return [
      StaffCoreModule.forConfig(config.staff, config.staffOtp, staff, connections),
      HelpdeskModule.forConfig(config.helpdesk),
    ];
  }
  // loadApiConfig gives the settings of the candidate group for this group.
  if (config.candidate === null) throw new Error('candidate_settings_missing');
  const account = { ...options.account, ...telemetryOption(options) };
  return [AccountCoreModule.forConfig(config.candidate, account, connections)];
}

export async function createApp(
  config: ApiConfig,
  options: CreateAppOptions = {},
): Promise<NestExpressApplication> {
  const logger = createLogger(
    { logLevel: config.logLevel, base: { group: config.apiGroup } },
    options.logStream,
  );
  // R1-139: a fixed code is only for a test server. The line does not show the code.
  if (config.candidate?.otp.testServerCode !== undefined) {
    logger.warn({ event: 'test_server_code_enabled' }, 'test_server_code_enabled');
  }
  // R1-173: staff open the files of the candidates with no virus scan. Only for a server with no scan.
  if (config.nodeEnv === 'production' && config.helpdesk?.filesScan === 'off') {
    logger.warn({ event: 'files_scan_off' }, 'files_scan_off');
  }
  const root = AppModule.forGroup(config, [
    loggerModule(logger),
    ...groupCoreModules(config, options),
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
  // The SERVER span comes first: each log line of the request has its trace fields (R1-40).
  if (options.telemetry !== undefined) app.use(httpTelemetry(options.telemetry));
  app.use(createHttpLogger(logger));
  app.use(helmet());
  // No browser or CDN keeps an answer of the API (TC-R1-06-111, TC-R1-07-51).
  app.use(noStore);
  if (config.apiGroup === 'candidate') {
    // In place of the JSON parser of Nest (limit 100 KB): Nest does not add its own JSON parser
    // when one is there.
    app.useBodyParser('json', { limit: CANDIDATE_BODY_LIMIT_BYTES });
  }
  if (config.apiGroup === 'admin') {
    // The raw body of the helpdesk search only (R1-25 P4, lead ruling F12: no rawBody for the
    // whole admin group). It runs before the JSON parser of Nest, which then skips the request.
    app.use(HELPDESK_SEARCH_PATH, helpdeskSearchBody);
    app.use(seatMatrixBody);
  }
  app.useGlobalPipes(
    new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }),
  );
  app.useGlobalFilters(new SafeErrorFilter(logger));
  if (options.signals ?? true) app.enableShutdownHooks();
  return app;
}
