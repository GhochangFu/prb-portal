// The settings of the bot check (owner decision 2026-12-08). A bad setting gives a ConfigError that
// names the variables in the order of the schema, never a value: a value can be a key.
import { ConfigError, isExampleSecret } from '@prb/config';
import { z } from 'zod';
import { FAKE_HMAC_KEY } from './fake.js';

export interface BotCheckConfig {
  adapter: 'pow' | 'fake';
  hmacKey: string | null; // null only with the adapter 'fake'
  difficultyBits: number;
  challengeTtlSeconds: number;
  ipFree: number;
  deviceFree: number;
  windowSeconds: number;
}

// A whole number from min to max (at most 5 digits). No value gives the default.
function wholeNumber(min: number, max: number, fallback: number) {
  return z
    .string()
    .regex(/^[0-9]{1,5}$/)
    .refine((value) => Number(value) >= min && Number(value) <= max)
    .optional()
    .transform((value) => (value === undefined ? fallback : Number(value)));
}

const botCheckSchema = z.object({
  BOT_CHECK_ADAPTER: z.enum(['pow', 'fake']),
  // The key of the challenge signature and of the keyed hashes: 32 characters or more.
  BOT_CHECK_HMAC_KEY: z.string().min(32).optional(),
  // Owner decision: 18 bits, a challenge is valid 300 s, 10 requests for each IP address and 5
  // for each device in 600 s for each action without a challenge.
  BOT_CHECK_DIFFICULTY_BITS: wholeNumber(8, 28, 18),
  BOT_CHECK_CHALLENGE_TTL_SECONDS: wholeNumber(60, 900, 300),
  BOT_CHECK_IP_FREE: wholeNumber(1, 10000, 10),
  BOT_CHECK_DEVICE_FREE: wholeNumber(1, 10000, 5),
  BOT_CHECK_WINDOW_SECONDS: wholeNumber(60, 86400, 600),
});

// The bot-check settings. The adapter 'fake' is refused when NODE_ENV is not development or test:
// it lets each robot through. The adapter 'pow' needs BOT_CHECK_HMAC_KEY.
export function loadBotCheckConfig(env: NodeJS.ProcessEnv): BotCheckConfig {
  const result = botCheckSchema.safeParse(env);
  // Only the paths of the issues: an issue can hold the received value.
  const bad = new Set(
    result.success ? [] : result.error.issues.map((issue) => String(issue.path[0])),
  );
  const developmentOrTest = env.NODE_ENV === 'development' || env.NODE_ENV === 'test';
  if (env.BOT_CHECK_ADAPTER === 'fake' && !developmentOrTest) bad.add('BOT_CHECK_ADAPTER');
  if (env.BOT_CHECK_ADAPTER === 'pow' && env.BOT_CHECK_HMAC_KEY === undefined) {
    bad.add('BOT_CHECK_HMAC_KEY');
  }
  // A key of .env.example is refused outside development and test (R1-35).
  if (isExampleSecret(env, env.BOT_CHECK_HMAC_KEY)) bad.add('BOT_CHECK_HMAC_KEY');
  if (!result.success || bad.size > 0) {
    throw new ConfigError(Object.keys(botCheckSchema.shape).filter((name) => bad.has(name)));
  }
  const s = result.data;
  return {
    adapter: s.BOT_CHECK_ADAPTER,
    hmacKey: s.BOT_CHECK_HMAC_KEY ?? null,
    difficultyBits: s.BOT_CHECK_DIFFICULTY_BITS,
    challengeTtlSeconds: s.BOT_CHECK_CHALLENGE_TTL_SECONDS,
    ipFree: s.BOT_CHECK_IP_FREE,
    deviceFree: s.BOT_CHECK_DEVICE_FREE,
    windowSeconds: s.BOT_CHECK_WINDOW_SECONDS,
  };
}

// The key of the keyed hashes and of the pow signature: the fixed text of the adapter 'fake', or
// BOT_CHECK_HMAC_KEY. Throws ConfigError for the adapter 'pow' without a key.
export function hashKeyOf(config: BotCheckConfig): string {
  if (config.adapter === 'fake') return FAKE_HMAC_KEY;
  if (config.hmacKey === null) throw new ConfigError(['BOT_CHECK_HMAC_KEY']);
  return config.hmacKey;
}
