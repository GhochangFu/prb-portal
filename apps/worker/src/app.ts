// The entry worker/app (in the form of otp/app): a test of another app starts the real worker.
export { loadWorkerConfig } from './config.js';
export type { WorkerConfig } from './config.js';
export { startWorker } from './worker.js';
export type { RunningWorker, WorkerOptions } from './worker.js';
