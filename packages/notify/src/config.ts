// The settings of the OTP and notification code (design 16, 18). A bad setting gives a ConfigError
// that names the variables in the order of the schema, never a value: a value can be a key. No
// setting changes the length of a code. Only TEST_SERVER_OTP_CODE fixes a code, and only on a test
// server (R1-139, owner decision of 2026-12-28).
import { ConfigError, isExampleSecret } from '@prb/config';
import { z } from 'zod';
import { normalEmail } from './recipient.js';

// The settings that the API uses: the request, the verify and the jobs that it adds.
export interface OtpConfig {
  otpTtlSeconds: number;
  otpMaxTries: number;
  resendCooldownSeconds: number;
  recipientLimit: number;
  recipientWindowSeconds: number;
  recipientDayLimit: number;
  ipLimit: number;
  ipWindowSeconds: number;
  verifyIpLimit: number;
  verifyIpWindowSeconds: number;
  verificationTtlSeconds: number;
  attempts: number;
  backoffMs: number;
  otpHmacKey: string;
  notifyJobKey: Buffer; // 32 bytes
  // R1-139: the fixed code of a test server. Not there: each code is random.
  testServerCode?: string;
}

// The settings of the worker: all settings.
export interface NotifyConfig extends OtpConfig {
  concurrency: number;
  smsAdapter: 'fake' | 'relay';
  smsRelayUrl?: string; // only with smsAdapter 'relay': an https: origin, with no `/` at the end
  emailAdapter: 'memory' | 'smtp' | 'zeptomail';
  smtpUrl?: string;
  // Only with emailAdapter 'zeptomail'. The key is a secret: never log it.
  zeptomailApiKey?: string;
  zeptomailApiUrl?: string; // an https: origin, with no `/` at the end
  emailFrom: string;
  // 19 digits, or '' with smsAdapter 'relay' and no SMS_DLT_ENTITY_ID.
  smsDltEntityId: string;
  // Owner decision O7: true lets a NODE_ENV that is not development or test load the fake SMS and
  // the memory email adapters (for example a staging system). Default false.
  allowFakeSenders: boolean;
  // Owner decision O15: true when NODE_ENV is not development and not test. Then the SMTP adapter
  // requires TLS (smtps:, or STARTTLS on smtp:) and checks the certificate.
  smtpRequireTls: boolean;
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

// A URL with 1 of the schemes and a host, and with no query and no fragment: nodemailer reads
// options from the query (for example ignoreTLS), and they win over the options of the code
// (lead change L11).
function urlWithScheme(schemes: readonly string[]) {
  return z.string().refine((value) => {
    if (!URL.canParse(value) || value.includes('?') || value.includes('#')) return false;
    const url = new URL(value);
    return schemes.includes(url.protocol) && url.hostname !== '';
  });
}

// The key alone, without the scheme `Zoho-enczapikey`: visible ASCII characters with no space.
const ZEPTOMAIL_KEY = /^[\x21-\x7e]{16,1024}$/;
// An https: origin: a host name and an optional port. No user, path, query or fragment.
const HTTPS_ORIGIN = /^https:\/\/[A-Za-z0-9.-]+(:[0-9]{1,5})?\/?$/;

// The origin of a good value of ZEPTOMAIL_API_URL or SMS_RELAY_URL. Else null.
function httpsOrigin(value: string | undefined): string | null {
  if (value === undefined || !HTTPS_ORIGIN.test(value) || !URL.canParse(value)) return null;
  return new URL(value).origin;
}

const otpSchema = z.object({
  OTP_TTL_SECONDS: wholeNumber(60, 900, 600),
  OTP_MAX_TRIES: wholeNumber(1, 10, 5),
  OTP_RESEND_COOLDOWN_SECONDS: wholeNumber(30, 600, 60),
  OTP_RECIPIENT_LIMIT: wholeNumber(1, 100, 5),
  OTP_RECIPIENT_WINDOW_SECONDS: wholeNumber(600, 86400, 3600),
  // R1-122: the codes for 1 recipient in 1 day. The 2 resets have their own counts (otp/keys.ts), and
  // contact_request has its own limits (pair.service.ts).
  OTP_RECIPIENT_DAY_LIMIT: wholeNumber(1, 100, 15),
  // Owner decision O12: 120 requests and 240 verifies from 1 IP address in 10 minutes (kiosks,
  // cyber cafes and mobile networks share addresses).
  OTP_IP_LIMIT: wholeNumber(1, 10000, 120),
  OTP_IP_WINDOW_SECONDS: wholeNumber(60, 86400, 600),
  OTP_VERIFY_IP_LIMIT: wholeNumber(1, 10000, 240),
  OTP_VERIFY_IP_WINDOW_SECONDS: wholeNumber(60, 86400, 600),
  OTP_VERIFICATION_TTL_SECONDS: wholeNumber(60, 1800, 600),
  NOTIFY_ATTEMPTS: wholeNumber(1, 10, 4),
  NOTIFY_BACKOFF_MS: wholeNumber(100, 60000, 2000),
  // The key of the keyed hashes: 32 characters or more.
  OTP_HMAC_KEY: z.string().min(32),
  // The key of the job encryption: standard base64 of exactly 32 bytes.
  NOTIFY_JOB_KEY: z
    .string()
    .regex(/^[A-Za-z0-9+/]{43}=$/)
    .transform((value) => Buffer.from(value, 'base64')),
  // loadOtpConfig also checks the host of PORTAL_ORIGIN.
  TEST_SERVER_OTP_CODE: z
    .string()
    .regex(/^[0-9]{6}$/)
    .optional(),
});

const notifySchema = otpSchema.extend({
  NOTIFY_CONCURRENCY: wholeNumber(1, 100, 20),
  SMS_ADAPTER: z.enum(['fake', 'relay']),
  // loadNotifyConfig checks this value, only with SMS_ADAPTER=relay.
  SMS_RELAY_URL: z.string().optional(),
  EMAIL_ADAPTER: z.enum(['memory', 'smtp', 'zeptomail']),
  SMTP_URL: urlWithScheme(['smtp:', 'smtps:']).optional(),
  // loadNotifyConfig checks these 2 values, only with EMAIL_ADAPTER=zeptomail.
  ZEPTOMAIL_API_KEY: z.string().optional(),
  ZEPTOMAIL_API_URL: z.string().optional(),
  EMAIL_FROM: z
    .string()
    .refine((value) => normalEmail(value) !== null)
    .transform((value) => normalEmail(value) ?? value),
  // loadNotifyConfig requires it, except with SMS_ADAPTER=relay: the relay does not use it.
  SMS_DLT_ENTITY_ID: z
    .string()
    .regex(/^[0-9]{19}$/)
    .optional(),
  // Exactly true or false. Not set: false.
  NOTIFY_ALLOW_FAKE_SENDERS: z
    .enum(['true', 'false'])
    .optional()
    .transform((value) => value === 'true'),
});

// The names of the bad variables, in the order of the schema.
function configError(names: string[], bad: Set<string>): ConfigError {
  return new ConfigError(names.filter((name) => bad.has(name)));
}

// A key of .env.example is refused outside development and test (R1-35).
function addExampleKeys(env: NodeJS.ProcessEnv, bad: Set<string>): void {
  for (const name of ['OTP_HMAC_KEY', 'NOTIFY_JOB_KEY']) {
    if (isExampleSecret(env, env[name])) bad.add(name);
  }
}

// R1-139: the host of a test server has the word `test` or `demo` between dots or hyphens, for
// example test.prb.example. The last label does not count.
function isTestServer(portalOrigin: string | undefined): boolean {
  if (portalOrigin === undefined || !URL.canParse(portalOrigin)) return false;
  const words = new URL(portalOrigin).hostname
    .split('.')
    .slice(0, -1)
    .flatMap((label) => label.split('-'));
  return words.includes('test') || words.includes('demo');
}

function isLocalPortal(portalOrigin: string | undefined): boolean {
  if (portalOrigin === undefined) return true;
  if (!URL.canParse(portalOrigin)) return false;
  return ['localhost', '127.0.0.1', '[::1]'].includes(new URL(portalOrigin).hostname);
}

// The fixed code is refused when the portal is not a test server, so that a copy of the settings of
// the test server does not start in production. Development and test also accept no address and an
// address of the same computer. A wrong NODE_ENV alone does not open another host.
function addTestServerCode(env: NodeJS.ProcessEnv, bad: Set<string>): void {
  if (env.TEST_SERVER_OTP_CODE === undefined) return;
  const local = env.NODE_ENV === 'development' || env.NODE_ENV === 'test';
  if (local && isLocalPortal(env.PORTAL_ORIGIN)) return;
  if (!isTestServer(env.PORTAL_ORIGIN)) bad.add('TEST_SERVER_OTP_CODE');
}

// The 2 ZeptoMail settings. With another email adapter they are ignored: the result is empty. A
// bad value adds the name of its variable to `bad`.
function zeptomailValues(
  env: NodeJS.ProcessEnv,
  bad: Set<string>,
): Pick<NotifyConfig, 'zeptomailApiKey' | 'zeptomailApiUrl'> {
  if (env.EMAIL_ADAPTER !== 'zeptomail') return {};
  const key = env.ZEPTOMAIL_API_KEY;
  const origin = httpsOrigin(env.ZEPTOMAIL_API_URL);
  const goodKey = key !== undefined && ZEPTOMAIL_KEY.test(key);
  if (!goodKey) bad.add('ZEPTOMAIL_API_KEY');
  if (origin === null) bad.add('ZEPTOMAIL_API_URL');
  return goodKey && origin !== null ? { zeptomailApiKey: key, zeptomailApiUrl: origin } : {};
}

// The address of the SMS relay. With another SMS adapter it is ignored: the result is empty. A bad
// value adds 'SMS_RELAY_URL' to `bad`.
function relayValues(env: NodeJS.ProcessEnv, bad: Set<string>): Pick<NotifyConfig, 'smsRelayUrl'> {
  if (env.SMS_ADAPTER !== 'relay') return {};
  const origin = httpsOrigin(env.SMS_RELAY_URL);
  if (origin !== null) return { smsRelayUrl: origin };
  bad.add('SMS_RELAY_URL');
  return {};
}

// Only the paths of the issues: an issue can hold the received value.
function badVariables(issues: readonly { path: readonly PropertyKey[] }[]): Set<string> {
  return new Set(issues.map((issue) => String(issue.path[0])));
}

function otpValues(s: z.output<typeof otpSchema>): OtpConfig {
  return {
    otpTtlSeconds: s.OTP_TTL_SECONDS,
    otpMaxTries: s.OTP_MAX_TRIES,
    resendCooldownSeconds: s.OTP_RESEND_COOLDOWN_SECONDS,
    recipientLimit: s.OTP_RECIPIENT_LIMIT,
    recipientWindowSeconds: s.OTP_RECIPIENT_WINDOW_SECONDS,
    recipientDayLimit: s.OTP_RECIPIENT_DAY_LIMIT,
    ipLimit: s.OTP_IP_LIMIT,
    ipWindowSeconds: s.OTP_IP_WINDOW_SECONDS,
    verifyIpLimit: s.OTP_VERIFY_IP_LIMIT,
    verifyIpWindowSeconds: s.OTP_VERIFY_IP_WINDOW_SECONDS,
    verificationTtlSeconds: s.OTP_VERIFICATION_TTL_SECONDS,
    attempts: s.NOTIFY_ATTEMPTS,
    backoffMs: s.NOTIFY_BACKOFF_MS,
    otpHmacKey: s.OTP_HMAC_KEY,
    notifyJobKey: s.NOTIFY_JOB_KEY,
    ...(s.TEST_SERVER_OTP_CODE === undefined ? {} : { testServerCode: s.TEST_SERVER_OTP_CODE }),
  };
}

// The API: the 13 numeric settings that it uses and the 2 keys. It reads no adapter setting.
export function loadOtpConfig(env: NodeJS.ProcessEnv): OtpConfig {
  const result = otpSchema.safeParse(env);
  const bad = result.success ? new Set<string>() : badVariables(result.error.issues);
  addExampleKeys(env, bad);
  addTestServerCode(env, bad);
  if (!result.success || bad.size > 0) throw configError(Object.keys(otpSchema.shape), bad);
  return otpValues(result.data);
}

// The worker: all settings. A NODE_ENV that is not development or test refuses the fake SMS
// adapter and the memory email adapter: they never send a real message. NOTIFY_ALLOW_FAKE_SENDERS
// =true allows them (owner decision O7); the worker then writes a warn line at each start. The SMS
// adapter relay is not a fake adapter: with it and a real email adapter, the setting is not
// necessary.
export function loadNotifyConfig(env: NodeJS.ProcessEnv): NotifyConfig {
  const result = notifySchema.safeParse(env);
  const bad = result.success ? new Set<string>() : badVariables(result.error.issues);
  addExampleKeys(env, bad);
  const developmentOrTest = env.NODE_ENV === 'development' || env.NODE_ENV === 'test';
  const fakeAllowed = developmentOrTest || env.NOTIFY_ALLOW_FAKE_SENDERS === 'true';
  if (!fakeAllowed && env.SMS_ADAPTER === 'fake') bad.add('SMS_ADAPTER');
  if (!fakeAllowed && env.EMAIL_ADAPTER === 'memory') bad.add('EMAIL_ADAPTER');
  if (env.EMAIL_ADAPTER === 'smtp' && env.SMTP_URL === undefined) bad.add('SMTP_URL');
  const relay = relayValues(env, bad);
  if (env.SMS_ADAPTER !== 'relay' && env.SMS_DLT_ENTITY_ID === undefined) {
    bad.add('SMS_DLT_ENTITY_ID');
  }
  const zeptomail = zeptomailValues(env, bad);
  if (!result.success || bad.size > 0) throw configError(Object.keys(notifySchema.shape), bad);
  const s = result.data;
  return {
    ...otpValues(s),
    concurrency: s.NOTIFY_CONCURRENCY,
    smsAdapter: s.SMS_ADAPTER,
    ...relay,
    emailAdapter: s.EMAIL_ADAPTER,
    ...(s.EMAIL_ADAPTER === 'smtp' && s.SMTP_URL !== undefined ? { smtpUrl: s.SMTP_URL } : {}),
    ...zeptomail,
    emailFrom: s.EMAIL_FROM,
    smsDltEntityId: s.SMS_DLT_ENTITY_ID ?? '',
    allowFakeSenders: s.NOTIFY_ALLOW_FAKE_SENDERS,
    smtpRequireTls: !developmentOrTest,
  };
}
