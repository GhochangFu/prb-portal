// The pino logger of the worker. The job functions log only names, counts and codes: no URL, no
// key and no value of a row (design §16).
import { type DestinationStream, type Logger, pino } from 'pino';
import type { WorkerConfig } from './config.js';

export function createWorkerLogger(config: WorkerConfig, stream?: DestinationStream): Logger {
  const options = { level: config.logLevel, base: { service: 'worker' } };
  return stream ? pino(options, stream) : pino(options);
}
