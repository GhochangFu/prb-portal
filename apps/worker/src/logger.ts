// The pino logger of the worker: the logger of @prb/http/logger, with the same redaction and the
// trace fields (R1-40, 1 rule for all loggers). The job functions log only names, counts and
// codes: no URL, no key and no value of a row (design §16).
import { createLogger } from '@prb/http/logger';
import type { DestinationStream, Logger } from 'pino';
import type { WorkerConfig } from './config.js';

export function createWorkerLogger(config: WorkerConfig, stream?: DestinationStream): Logger {
  return createLogger({ logLevel: config.logLevel, base: { service: 'worker' } }, stream);
}
