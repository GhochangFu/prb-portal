// The settings of the PDF renderer (R1-17 planner decision P14) and the checksum key of the
// legacy application PDF (R1-76). A bad setting names the variable and never shows a value
// (design §16).
import { isAbsolute } from 'node:path';
import { ConfigError } from '@prb/config';
import { z } from 'zod';

export interface DocumentsConfig {
  /** PDF_CHROMIUM_PATH: an absolute path, 1 to 255 characters. undefined: the Playwright browser. */
  chromiumPath: string | undefined;
  /** PDF_RENDER_TIMEOUT_MS: default 30000, 1000 to 120000. */
  renderTimeoutMs: number;
  /**
   * APPLICATION_PDF_CHECKSUM_KEY: 32 to 256 characters. undefined: not set. The property is not
   * enumerable: JSON.stringify, util.inspect and a spread of the object do not show it.
   */
  readonly checksumKey: string | undefined;
}

const CHECKSUM_KEY = 'APPLICATION_PDF_CHECKSUM_KEY';

// An empty value is the same as no value.
const empty = (value: unknown) => (value === '' ? undefined : value);

const schema = z.object({
  PDF_CHROMIUM_PATH: z.preprocess(
    empty,
    z
      .string()
      .max(255)
      .refine((value) => isAbsolute(value))
      .optional(),
  ),
  PDF_RENDER_TIMEOUT_MS: z.preprocess(
    empty,
    z
      .string()
      .regex(/^[0-9]{1,6}$/)
      .transform(Number)
      .refine((n) => n >= 1000 && n <= 120_000)
      .optional(),
  ),
  [CHECKSUM_KEY]: z.preprocess(empty, z.string().min(32).max(256).optional()),
});

/** Throws ConfigError of @prb/config with the names of the bad settings, never a value. */
export function loadDocumentsConfig(env: NodeJS.ProcessEnv): DocumentsConfig {
  const result = schema.safeParse(env);
  // Only the paths of the issues: an issue can hold the received value.
  const names = result.success ? [] : result.error.issues.map((issue) => String(issue.path[0]));
  // A test key never signs a real PDF (R1-76 planner decision P10).
  const key = env[CHECKSUM_KEY];
  if (env.NODE_ENV === 'production' && key !== undefined && key.startsWith('fake-')) {
    names.push(CHECKSUM_KEY);
  }
  if (!result.success || names.length > 0) throw new ConfigError([...new Set(names)]);
  const config = {
    chromiumPath: result.data.PDF_CHROMIUM_PATH,
    renderTimeoutMs: result.data.PDF_RENDER_TIMEOUT_MS ?? 30_000,
  };
  Object.defineProperty(config, 'checksumKey', {
    value: result.data[CHECKSUM_KEY],
    enumerable: false,
    writable: false,
  });
  return config as DocumentsConfig;
}
