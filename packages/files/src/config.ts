// The settings of the file store and of the upload limits. A bad setting names the variable and
// never shows a value (design §16).
import { ConfigError } from '@prb/config';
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
  uploadLinksPerHour: number; // UPLOAD_LINKS_PER_HOUR, 20, 1 to 1000
}

// An empty value is the same as no value.
const empty = (value: unknown) => (value === '' ? undefined : value);

// An http or https origin: no path, no query, no fragment, no user part.
// The address of the store or of its signed links: https, or http when NODE_ENV is development or
// test (R1-35, the rule of AUDIT_S3_ENDPOINT). With http, a candidate file and its signed link are
// in clear on the network. A missing or other NODE_ENV counts as production.
function originSchema(env: NodeJS.ProcessEnv) {
  const httpAllowed = env.NODE_ENV === 'development' || env.NODE_ENV === 'test';
  return z.string().refine((value) => {
    if (!URL.canParse(value)) return false;
    const url = new URL(value);
    if (url.origin !== value) return false;
    return url.protocol === 'https:' || (url.protocol === 'http:' && httpAllowed);
  });
}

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

const optionalText = z.preprocess(empty, z.string().optional());

function schemaOf(env: NodeJS.ProcessEnv) {
  return z.object({
    FILES_S3_BUCKET: z.string().min(1),
    FILES_S3_ENDPOINT: z.preprocess(empty, originSchema(env).optional()),
    FILES_S3_PUBLIC_ENDPOINT: originSchema(env),
    FILES_S3_REGION: z.string().min(1),
    FILES_S3_ACCESS_KEY_ID: optionalText,
    FILES_S3_SECRET_ACCESS_KEY: optionalText,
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
    uploadLinksPerHour: s.UPLOAD_LINKS_PER_HOUR ?? 20,
  };
}
