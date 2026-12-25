// The worker thread of the recorder (R1-108): 1 task, 1 answer. It has no setting and no database.
import { parentPort, workerData } from 'node:worker_threads';
import { runCheck } from './check.js';
import type { CheckTask } from './check.js';

parentPort?.postMessage(runCheck(workerData as CheckTask));
