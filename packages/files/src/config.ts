// The settings of the file store and of the upload limits. A bad setting names the variable and
// never shows a value (design §16).
import { ConfigError, isExampleSecret, portalOriginSchema } from '@prb/config';
import { z } from 'zod';

export interface FilesConfig {
  s3: {
    bucket: string;
    endpoint: string | undefined; // undefined: AWS S3
    publicEndpoint: string; // the origin that the browser uses
    region: string;
    accessKeyId: string | undefined; // both undefined: the default credentials of the SDK
    secretAccessKey: string | undefined;
  };
  uploadLinkTtlSeconds: number; // UPLOAD_LINK_TTL_SECONDS, 300, 1 to 900
  readLinkTtlSeconds: number; // READ_LINK_TTL_SECONDS, 60, 1 to 300
  uploadConfirmTtlSeconds: number; // UPLOAD_CONFIRM_TTL_SECONDS, 1800, 60 to 86400
  uploadLinksPerHour: number; // UPLOAD_LINKS_PER_HOUR, 60, 1 to 1000
}

// An empty value is the same as no value.
const empty = (value: unknown) => (value === '' ? undefined : value);

function whole(lowest: number, highest: number) {
  return z.preprocess(
    empty,
    z
      .string()
      .regex(/^[0-9]{1,6}$/)
      .transform(Number)
      .refine((n) => n >= lowest && n <= highest)
      .optional(),
  );
}

// An optional key of the store: an example value of .env.example only in development and test (R1-35).
const keySchema = (env: NodeJS.ProcessEnv) =>
  z.preprocess(
    empty,
    z
      .string()
      .refine((value) => !isExampleSecret(env, value))
      .optional(),
  );

// The 2 addresses have the origin rule of @prb/config: https, or http only when NODE_ENV is
// development or test (R1-35). With http, a candidate file and its signed link are in clear on the
// network.
function schemaOf(env: NodeJS.ProcessEnv) {
  return z.object({
    FILES_S3_BUCKET: z.string().min(1),
    FILES_S3_ENDPOINT: z.preprocess(empty, portalOriginSchema(env).optional()),
    FILES_S3_PUBLIC_ENDPOINT: portalOriginSchema(env),
    FILES_S3_REGION: z.string().min(1),
    FILES_S3_ACCESS_KEY_ID: keySchema(env),
    FILES_S3_SECRET_ACCESS_KEY: keySchema(env),
    UPLOAD_LINK_TTL_SECONDS: whole(1, 900),
    READ_LINK_TTL_SECONDS: whole(1, 300),
    UPLOAD_CONFIRM_TTL_SECONDS: whole(60, 86400),
    UPLOAD_LINKS_PER_HOUR: whole(1, 1000),
  });
}

/** Throws ConfigError of @prb/config with the names of the bad settings, never a value. */
export function loadFilesConfig(env: NodeJS.ProcessEnv): FilesConfig {
  const result = schemaOf(env).safeParse(env);
  if (!result.success) {
    // Only the paths of the issues: an issue can hold the received value.
    const names = result.error.issues.map((issue) => String(issue.path[0]));
    throw new ConfigError([...new Set(names)]);
  }
  const s = result.data;
  // The 2 keys go together. The name of the missing one is in the error.
  if ((s.FILES_S3_ACCESS_KEY_ID === undefined) !== (s.FILES_S3_SECRET_ACCESS_KEY === undefined)) {
    throw new ConfigError([
      s.FILES_S3_ACCESS_KEY_ID === undefined
        ? 'FILES_S3_ACCESS_KEY_ID'
        : 'FILES_S3_SECRET_ACCESS_KEY',
    ]);
  }
  return {
    s3: {
      bucket: s.FILES_S3_BUCKET,
      endpoint: s.FILES_S3_ENDPOINT,
      publicEndpoint: s.FILES_S3_PUBLIC_ENDPOINT,
      region: s.FILES_S3_REGION,
      accessKeyId: s.FILES_S3_ACCESS_KEY_ID,
      secretAccessKey: s.FILES_S3_SECRET_ACCESS_KEY,
    },
    uploadLinkTtlSeconds: s.UPLOAD_LINK_TTL_SECONDS ?? 300,
    readLinkTtlSeconds: s.READ_LINK_TTL_SECONDS ?? 60,
    uploadConfirmTtlSeconds: s.UPLOAD_CONFIRM_TTL_SECONDS ?? 1800,
    uploadLinksPerHour: s.UPLOAD_LINKS_PER_HOUR ?? 60,
  };
}

/** FILES_SCAN (R1-173). required: staff open a file only after a clean virus scan. off: no check. */
export type FilesScan = 'off' | 'required';

/**
 * Reads FILES_SCAN alone. A missing or empty value is off only in development and test; each other
 * environment must say it (no silent "off"). Throws ConfigError with the name only.
 */
export function loadFilesScan(env: NodeJS.ProcessEnv): FilesScan {
  const value = env.FILES_SCAN;
  if (value === 'off' || value === 'required') return value;
  const unset = value === undefined || value === '';
  if (unset && (env.NODE_ENV === 'development' || env.NODE_ENV === 'test')) return 'off';
  throw new ConfigError(['FILES_SCAN']);
}
