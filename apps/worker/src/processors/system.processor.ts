import type { Job } from 'bullmq';

export interface PingResult {
  pong: true;
}

// Jobs of the queue `system`. An unknown job fails with `unknown_job`; the worker continues.
export function processSystemJob(job: Job): Promise<PingResult> {
  switch (job.name) {
    case 'system.ping':
      return Promise.resolve({ pong: true });
    default:
      return Promise.reject(new Error('unknown_job'));
  }
}
