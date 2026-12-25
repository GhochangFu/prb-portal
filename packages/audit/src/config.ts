// The settings of the audit jobs of the worker. A bad setting gives a ConfigError that names the
// variables, never a value: a value can be a key (design §16). Each number is a string that a
// regular expression checks before Number(...).
import { ConfigError, isExampleSecret } from '@prb/config';
import { z } from 'zod';
import type { AuditS3Config } from './store.js';

export interface AuditJobsConfig {
  s3: AuditS3Config;
  retentionDays: number;
  linkIntervalSeconds: number; // default 60
  unlinkedMaxAgeMinutes: number; // default 60
  // R1-43: the window days of the windowed chain check (decision D9). Default 7.
  checkWindowDays: number;
}

// A whole number from min to max (at most 5 digits).
function wholeNumber(min: number, max: number) {
  return z
    .string()
    .regex(/^[0-9]{1,5}$/)
    .refine((value) => Number(value) >= min && Number(value) <= max);
}

const schema = z.object({
  // The rules of an S3 bucket name: 3 to 63 lowercase letters, digits, dots and hyphens.
  AUDIT_S3_BUCKET: z.string().regex(/^[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$/),
  // Not set: AWS S3. Else the http or https URL of an S3-compatible store (http only in
  // development and test: see plainHttpEndpoint).
  AUDIT_S3_ENDPOINT: z
    .string()
    .refine((value) => {
      if (!URL.canParse(value)) return false;
      const url = new URL(value);
      // No user name or password in the URL: a key goes only in the key settings.
      return (
        (url.protocol === 'http:' || url.protocol === 'https:') &&
        url.hostname !== '' &&
        url.username === '' &&
        url.password === ''
      );
    })
    .optional(),
  AUDIT_S3_REGION: z
    .string()
    .regex(/^[a-z0-9-]{1,32}$/)
    .optional(),
  AUDIT_S3_ACCESS_KEY_ID: z.string().min(1).optional(),
  AUDIT_S3_SECRET_ACCESS_KEY: z.string().min(1).optional(),
  AUDIT_RETENTION_DAYS: wholeNumber(1, 36500),
  AUDIT_LINK_INTERVAL_SECONDS: wholeNumber(10, 3600).optional(),
  AUDIT_UNLINKED_MAX_AGE_MINUTES: wholeNumber(5, 10080).optional(),
  AUDIT_CHECK_WINDOW_DAYS: wholeNumber(1, 366).optional(),
});

// A plain http endpoint sends the copies and the signed requests without TLS: it is allowed only
// when NODE_ENV is development or test. A missing or other NODE_ENV counts as production.
function plainHttpEndpoint(env: NodeJS.ProcessEnv): boolean {
  const endpoint = env.AUDIT_S3_ENDPOINT;
  if (endpoint === undefined || !URL.canParse(endpoint)) return false;
  return (
    new URL(endpoint).protocol === 'http:' &&
    env.NODE_ENV !== 'development' &&
    env.NODE_ENV !== 'test'
  );
}

export function loadAuditJobsConfig(env: NodeJS.ProcessEnv): AuditJobsConfig {
  const result = schema.safeParse(env);
  // Only the paths of the issues: an issue can hold the received value.
  const bad = new Set(result.success ? [] : result.error.issues.map((i) => String(i.path[0])));
  if (plainHttpEndpoint(env)) bad.add('AUDIT_S3_ENDPOINT');
  // The example keys of .env.example, only in development and test (R1-35).
  for (const name of ['AUDIT_S3_ACCESS_KEY_ID', 'AUDIT_S3_SECRET_ACCESS_KEY']) {
    if (isExampleSecret(env, env[name])) bad.add(name);
  }
  if (!result.success || bad.size > 0) {
    // In the order of the schema.
    throw new ConfigError(Object.keys(schema.shape).filter((variable) => bad.has(variable)));
  }
  const s = result.data;
  // Both keys, or none (then the SDK finds its own credentials, for example a role of the host).
  if ((s.AUDIT_S3_ACCESS_KEY_ID === undefined) !== (s.AUDIT_S3_SECRET_ACCESS_KEY === undefined)) {
    throw new ConfigError(['AUDIT_S3_ACCESS_KEY_ID', 'AUDIT_S3_SECRET_ACCESS_KEY']);
  }
  const linkIntervalSeconds = Number(s.AUDIT_LINK_INTERVAL_SECONDS ?? '60');
  const unlinkedMaxAgeMinutes = Number(s.AUDIT_UNLINKED_MAX_AGE_MINUTES ?? '60');
  // An unlinked row must have more time than 1 link interval before the chain check reports it.
  if (unlinkedMaxAgeMinutes * 60 <= linkIntervalSeconds) {
    throw new ConfigError(['AUDIT_LINK_INTERVAL_SECONDS', 'AUDIT_UNLINKED_MAX_AGE_MINUTES']);
  }
  return {
    s3: {
      bucket: s.AUDIT_S3_BUCKET,
      endpoint: s.AUDIT_S3_ENDPOINT,
      region: s.AUDIT_S3_REGION ?? 'ap-south-1',
      accessKeyId: s.AUDIT_S3_ACCESS_KEY_ID,
      secretAccessKey: s.AUDIT_S3_SECRET_ACCESS_KEY,
    },
    retentionDays: Number(s.AUDIT_RETENTION_DAYS),
    linkIntervalSeconds,
    unlinkedMaxAgeMinutes,
    checkWindowDays: Number(s.AUDIT_CHECK_WINDOW_DAYS ?? '7'),
  };
}
