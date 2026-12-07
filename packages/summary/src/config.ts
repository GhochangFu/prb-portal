// The settings of the summary jobs of the worker. A bad setting gives a ConfigError that names
// the variables, never a value. Each number is a string that a regular expression checks before
// Number(...).
import { ConfigError } from '@prb/config';
import { z } from 'zod';

export interface SummaryJobsConfig {
  copyIntervalSeconds: number; // default 5
  batchSize: number; // default 1000
}

// A whole number from min to max (at most 5 digits).
function wholeNumber(min: number, max: number) {
  return z
    .string()
    .regex(/^[0-9]{1,5}$/)
    .refine((value) => Number(value) >= min && Number(value) <= max)
    .optional();
}

const schema = z.object({
  SUMMARY_COPY_INTERVAL_SECONDS: wholeNumber(1, 60),
  SUMMARY_BATCH_SIZE: wholeNumber(1, 10000),
});

export function loadSummaryJobsConfig(env: NodeJS.ProcessEnv): SummaryJobsConfig {
  const result = schema.safeParse(env);
  if (!result.success) {
    // Only the paths of the issues: an issue can hold the received value.
    const bad = new Set(result.error.issues.map((issue) => String(issue.path[0])));
    // In the order of the schema.
    throw new ConfigError(Object.keys(schema.shape).filter((variable) => bad.has(variable)));
  }
  return {
    copyIntervalSeconds: Number(result.data.SUMMARY_COPY_INTERVAL_SECONDS ?? '5'),
    batchSize: Number(result.data.SUMMARY_BATCH_SIZE ?? '1000'),
  };
}
