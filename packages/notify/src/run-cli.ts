// The command send-test-email (R1-110): an operator sends 1 test message through the e-mail
// adapter of the settings. It is not a public route, and @prb/notify does not export it. It writes
// 1 audit row first: without the row, nothing is sent. Then it tries exactly 1 time. It writes no
// notification_log row. No line has the key, the full address, the answer of the provider or the
// value of an argument: every line goes through redact() before it reaches the output (design 16;
// a notify copy of redact() of @prb/staff).
import { randomUUID } from 'node:crypto';
import { parseArgs } from 'node:util';
import { errorFields, openDatabase, parseConnectionUrl, withAudit } from '@prb/audit';
import type { AuditContext } from '@prb/audit';
import { ConfigError } from '@prb/config';
import { createAdapters } from './adapters/factory.js';
import type { EmailAdapter } from './adapters/types.js';
import { loadNotifyConfig } from './config.js';
import { PermanentSendError, TransientSendError } from './errors.js';
import { maskRecipient, normalEmail } from './recipient.js';

export interface NotifyCliIo {
  out(line: string): void;
  err(line: string): void;
}

export interface NotifyCliDeps {
  // Tests: the adapter with the stub address. Default: the e-mail adapter of the settings.
  emailAdapter?: EmailAdapter;
  // Tests: a fake. Default: withAudit on prb_central.
  audit?: (context: AuditContext) => Promise<void>;
  newReference?: () => string; // default randomUUID
}

const COMMAND = 'send-test-email';
const USAGE = 'usage: send-test-email --to <address> --reason <text>';
const OPTIONS: readonly string[] = ['to', 'reason'];
const ACTION = 'notification.test_email';
const TEST_SUBJECT = 'WBPRB portal: test message';
const TEST_TEXT =
  'This is a test message from the WBPRB recruitment portal. It shows that the e-mail sender works. No action is necessary.';
const REASON_MAX = 1000;
const CONTROL = /\p{Cc}/u;
const MEMORY_LINE = 'the memory adapter sends nothing: set EMAIL_ADAPTER to zeptomail or smtp';

// A bad argument. The message is fixed text and never holds the value.
class UsageError extends Error {}

function urlPassword(value: string | undefined): string[] {
  if (value === undefined || !URL.canParse(value)) return [];
  const { password } = new URL(value);
  if (password === '') return [];
  try {
    return [password, decodeURIComponent(password)];
  } catch {
    // A bare % is not an escape: keep the raw password.
    return [password];
  }
}

function redact(text: string, secrets: readonly string[]): string {
  let result = text;
  for (const secret of secrets) result = result.split(secret).join('***');
  return result
    .replace(/postgres(ql)?:\/\/\S+/g, 'postgres://***')
    .replace(/smtps?:\/\/\S+/g, 'smtp://***');
}

function holdsSecret(text: string, secrets: readonly string[]): boolean {
  const lower = text.toLowerCase();
  return secrets.some((secret) => lower.includes(secret.toLowerCase()));
}

// The first argument that starts with -- and is not an option of the command. Its name only, with
// no value (--key=x gives 'key').
function unknownOption(args: readonly string[]): string | undefined {
  for (const arg of args) {
    if (!arg.startsWith('--')) continue;
    const name = arg.slice(2).split('=')[0] ?? '';
    if (!OPTIONS.includes(name)) return name;
  }
  return undefined;
}

// The trimmed reason: 1 to 1,000 code points and no control character. Else null.
function normalReason(value: string): string | null {
  const trimmed = value.trim();
  const length = Array.from(trimmed).length;
  return length < 1 || length > REASON_MAX || CONTROL.test(trimmed) ? null : trimmed;
}

function parse(argv: readonly string[]): { to: string; reason: string } {
  // pnpm can pass a first-level `--`.
  const args = argv[0] === '--' ? argv.slice(1) : argv;
  const unknown = unknownOption(args);
  if (unknown !== undefined) throw new UsageError(`unknown option --${unknown}`);
  let parsed;
  try {
    parsed = parseArgs({
      args: [...args],
      allowPositionals: true,
      strict: true,
      options: { to: { type: 'string' }, reason: { type: 'string' } },
    });
  } catch {
    // The text of a parseArgs error can hold a value.
    throw new UsageError('the arguments are not valid');
  }
  if (parsed.positionals.length !== 1 || parsed.positionals[0] !== COMMAND) {
    throw new UsageError('unknown command');
  }
  if (parsed.values.to === undefined) throw new UsageError('option --to is missing');
  const to = normalEmail(parsed.values.to);
  if (to === null) throw new UsageError('option --to is not valid');
  if (parsed.values.reason === undefined) throw new UsageError('option --reason is missing');
  const reason = normalReason(parsed.values.reason);
  if (reason === null) throw new UsageError('option --reason is not valid');
  return { to, reason };
}

function centralDatabaseUrl(env: NodeJS.ProcessEnv): string {
  const url = env.CENTRAL_DATABASE_URL;
  if (
    url === undefined ||
    !URL.canParse(url) ||
    !['postgres:', 'postgresql:'].includes(new URL(url).protocol)
  ) {
    throw new ConfigError(['CENTRAL_DATABASE_URL']);
  }
  return url;
}

// 1 audit_event row in prb_central. withAudit commits before it returns.
async function writeAudit(url: string, context: AuditContext): Promise<void> {
  const db = openDatabase<unknown>(parseConnectionUrl(url), 1);
  try {
    await withAudit(db, context, () => Promise.resolve());
  } finally {
    await db.destroy();
  }
}

function sendErrorCode(error: unknown): string {
  return error instanceof TransientSendError || error instanceof PermanentSendError
    ? error.code
    : 'send_error';
}

interface TestEmail {
  to: string;
  from: string;
  reason: string;
  reference: string;
}

// The audit row, then 1 try. Each result is 1 JSON line.
async function auditAndSend(
  email: EmailAdapter,
  message: TestEmail,
  audit: (context: AuditContext) => Promise<void>,
  io: NotifyCliIo,
): Promise<number> {
  const { to, from, reason, reference } = message;
  const recipient = maskRecipient('email', to);
  try {
    await audit({
      actorId: null,
      actorRole: 'system',
      ip: null,
      action: ACTION,
      reason,
      requestId: reference,
      newValue: { provider: email.provider, recipientMasked: recipient },
    });
  } catch (error) {
    const { errorName, errorCode } = errorFields(error);
    const cause = errorCode ?? errorName;
    io.err(JSON.stringify({ event: 'test_email_failed', error: 'audit_log_error', cause }));
    return 1;
  }
  try {
    const { providerMessageId } = await email.send({
      to,
      from,
      subject: TEST_SUBJECT,
      text: TEST_TEXT,
      reference,
    });
    io.out(
      JSON.stringify({
        event: 'test_email_accepted',
        provider: email.provider,
        recipient,
        providerMessageId,
        reference,
      }),
    );
    return 0;
  } catch (error) {
    io.err(JSON.stringify({ event: 'test_email_failed', error: sendErrorCode(error), reference }));
    return 1;
  }
}

// Gives the exit code 0 or 1. It never throws.
export async function runNotifyCli(
  argv: readonly string[],
  env: NodeJS.ProcessEnv,
  io: NotifyCliIo,
  deps: NotifyCliDeps = {},
): Promise<number> {
  const secrets = [
    env.ZEPTOMAIL_API_KEY ?? '',
    ...urlPassword(env.CENTRAL_DATABASE_URL),
    ...urlPassword(env.SMTP_URL),
  ].filter((secret) => secret !== '');
  const safe: NotifyCliIo = {
    out: (line) => {
      io.out(redact(line, secrets));
    },
    err: (line) => {
      io.err(redact(line, secrets));
    },
  };
  try {
    const { to, reason } = parse(argv);
    secrets.push(to);
    // The audit row is INSERT-only: a secret or the full address in the reason would stay there.
    if (holdsSecret(reason, secrets)) throw new UsageError('option --reason is not valid');
    const config = loadNotifyConfig(env);
    if (config.emailAdapter === 'memory') {
      safe.err(MEMORY_LINE);
      return 1;
    }
    const url = centralDatabaseUrl(env);
    const audit = deps.audit ?? ((context: AuditContext) => writeAudit(url, context));
    const reference = (deps.newReference ?? randomUUID)();
    const message = { to, from: config.emailFrom, reason, reference };
    if (deps.emailAdapter !== undefined) {
      return await auditAndSend(deps.emailAdapter, message, audit, safe);
    }
    const adapters = createAdapters(config);
    try {
      return await auditAndSend(adapters.email, message, audit, safe);
    } finally {
      adapters.close();
    }
  } catch (error) {
    if (error instanceof UsageError) safe.err(`${error.message}. ${USAGE}`);
    else if (error instanceof ConfigError) safe.err(error.message);
    else safe.err(`unexpected error: ${errorFields(error).errorName}`);
    return 1;
  }
}
