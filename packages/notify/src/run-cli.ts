// The commands of an operator (R1-110). They are not a public route, and @prb/notify does not export
// them. check-sms-templates shows the DLT registration of each SMS template before a deploy: it needs
// no setting, no database and no network, and it sends nothing.
// send-test-email and send-test-sms send 1 test message through the e-mail or the SMS adapter of the
// settings. A send command writes 1 audit row first: without the row, nothing is sent. Then it
// tries exactly 1 time. It writes no notification_log row. No line has the key, the full address or
// number, the answer of the provider or the value of an argument: every line goes through redact()
// before it reaches the output (design 16; a notify copy of redact() of @prb/staff). The SMS command
// is the staging check of the points that the company team did not confirm: the address of the
// relay and its error answers.
import { randomUUID } from 'node:crypto';
import { parseArgs } from 'node:util';
import { errorFields, openDatabase, parseConnectionUrl, withAudit } from '@prb/audit';
import type { AuditContext } from '@prb/audit';
import { ConfigError } from '@prb/config';
import { createAdapters } from './adapters/factory.js';
import type { EmailAdapter, SendResult, SmsAdapter } from './adapters/types.js';
import { loadNotifyConfig } from './config.js';
import type { NotifyConfig } from './config.js';
import { NotifyError, PermanentSendError, TransientSendError } from './errors.js';
import { maskRecipient, normalEmail, normalizeRecipient, smsAddress } from './recipient.js';
import {
  APPROVED_SMS_TEXTS,
  TEMPLATES,
  unregisteredSmsCodes,
  validateTemplates,
} from './templates.js';
import type { TemplateRegistry } from './templates.js';

export interface NotifyCliIo {
  out(line: string): void;
  err(line: string): void;
}

export interface NotifyCliDeps {
  // Tests: the adapter with the stub address. Default: the e-mail adapter of the settings.
  emailAdapter?: EmailAdapter;
  // Tests: the adapter with the stub address. Default: the SMS adapter of the settings.
  smsAdapter?: SmsAdapter;
  // Tests: a fake. Default: withAudit on prb_central.
  audit?: (context: AuditContext) => Promise<void>;
  newReference?: () => string; // default randomUUID
  // Tests: the registry of check-sms-templates. Default: TEMPLATES.
  templates?: TemplateRegistry;
}

const EMAIL_COMMAND = 'send-test-email';
const USAGE = 'usage: send-test-email --to <address> --reason <text>';
const SMS_COMMAND = 'send-test-sms';
const SMS_USAGE = 'usage: send-test-sms --to <10 digit mobile number> --reason <text>';
const CHECK_COMMAND = 'check-sms-templates';
const CHECK_USAGE = 'usage: check-sms-templates';
const OPTIONS: readonly string[] = ['to', 'reason'];
const ACTION = 'notification.test_email';
const SMS_ACTION = 'notification.test_sms';
const TEST_SUBJECT = 'WBPRB portal: test message';
const TEST_TEXT =
  'This is a test message from the WBPRB recruitment portal. It shows that the e-mail sender works. No action is necessary.';
// The value of each place of the text of the test SMS. Never a real code.
const TEST_SMS_VALUE = 'TEST';
const REASON_MAX = 1000;
const CONTROL = /\p{Cc}/u;
const MEMORY_LINE = 'the memory adapter sends nothing: set EMAIL_ADAPTER to zeptomail or smtp';
const FAKE_LINE = 'the fake adapter sends nothing: set SMS_ADAPTER to relay';

// A bad argument. The message is fixed text and never holds the value.
class UsageError extends Error {
  constructor(
    message: string,
    readonly usage: string,
  ) {
    super(message);
  }
}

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

type Command = typeof EMAIL_COMMAND | typeof SMS_COMMAND;

// The parsed command. `to` is the normal form: an address, or the 10 digits.
interface Parsed {
  command: Command;
  to: string;
  reason: string;
}

// The normal form of --to: an e-mail address, or the 10 digits of a mobile number. Else null.
function normalTo(command: Command, value: string): string | null {
  if (command === EMAIL_COMMAND) return normalEmail(value);
  try {
    return normalizeRecipient('sms', value);
  } catch (error) {
    if (error instanceof NotifyError) return null;
    throw error;
  }
}

function usageOf(command: string | undefined): string {
  return command === SMS_COMMAND ? SMS_USAGE : USAGE;
}

function parse(args: readonly string[]): Parsed {
  // Before a good parse, the first argument selects the usage line.
  const fallback = usageOf(args[0]);
  const unknown = unknownOption(args);
  if (unknown !== undefined) throw new UsageError(`unknown option --${unknown}`, fallback);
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
    throw new UsageError('the arguments are not valid', fallback);
  }
  const [command] = parsed.positionals;
  if (command !== EMAIL_COMMAND && command !== SMS_COMMAND) {
    throw new UsageError('unknown command', USAGE);
  }
  const usage = usageOf(command);
  // For example a --reason of 2 words with no quotes.
  if (parsed.positionals.length !== 1) throw new UsageError('the arguments are not valid', usage);
  if (parsed.values.to === undefined) throw new UsageError('option --to is missing', usage);
  const to = normalTo(command, parsed.values.to);
  if (to === null) throw new UsageError('option --to is not valid', usage);
  if (parsed.values.reason === undefined) throw new UsageError('option --reason is missing', usage);
  const reason = normalReason(parsed.values.reason);
  if (reason === null) throw new UsageError('option --reason is not valid', usage);
  return { command, to, reason };
}

// True when the text has the number, also with white space or hyphens between the digits: --to
// accepts these forms too.
function holdsNumber(text: string, number: string): boolean {
  return text.replace(/[\s-]/g, '').includes(number);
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

// 1 test message. `kind` gives the event names: test_email_* or test_sms_*.
interface TestSend {
  kind: 'test_email' | 'test_sms';
  action: string;
  provider: string;
  recipientMasked: string;
  reason: string;
  reference: string;
  send(): Promise<SendResult>;
}

type Audit = (context: AuditContext) => Promise<void>;

// The audit row, then 1 try. Each result is 1 JSON line.
async function auditAndSend(test: TestSend, audit: Audit, io: NotifyCliIo): Promise<number> {
  const { kind, action, provider, recipientMasked, reason, reference } = test;
  try {
    await audit({
      actorId: null,
      actorRole: 'system',
      ip: null,
      action,
      reason,
      requestId: reference,
      newValue: { provider, recipientMasked },
    });
  } catch (error) {
    const { errorName, errorCode } = errorFields(error);
    const cause = errorCode ?? errorName;
    io.err(JSON.stringify({ event: `${kind}_failed`, error: 'audit_log_error', cause }));
    return 1;
  }
  try {
    const { providerMessageId } = await test.send();
    io.out(
      JSON.stringify({
        event: `${kind}_accepted`,
        provider,
        recipient: recipientMasked,
        providerMessageId,
        reference,
      }),
    );
    return 0;
  } catch (error) {
    io.err(JSON.stringify({ event: `${kind}_failed`, error: sendErrorCode(error), reference }));
    return 1;
  }
}

function emailTest(
  email: EmailAdapter,
  config: NotifyConfig,
  { to, reason }: Parsed,
  reference: string,
): TestSend {
  return {
    kind: 'test_email',
    action: ACTION,
    provider: email.provider,
    recipientMasked: maskRecipient('email', to),
    reason,
    reference,
    send: () =>
      email.send({ to, from: config.emailFrom, subject: TEST_SUBJECT, text: TEST_TEXT, reference }),
  };
}

// The relay has no field for the reference: only the audit row and the line have it.
function smsTest(
  sms: SmsAdapter,
  config: NotifyConfig,
  { to, reason }: Parsed,
  reference: string,
): TestSend {
  const approved = APPROVED_SMS_TEXTS.otpValidate;
  return {
    kind: 'test_sms',
    action: SMS_ACTION,
    provider: sms.provider,
    recipientMasked: maskRecipient('sms', to),
    reason,
    reference,
    send: () =>
      sms.send({
        to: smsAddress(to),
        text: approved.text.split('{#var#}').join(TEST_SMS_VALUE),
        dltTemplateId: approved.dltTemplateId,
        header: approved.header,
        entityId: config.smsDltEntityId,
        unicode: false,
        registered: approved.registered,
      }),
  };
}

// 1 JSON line for each SMS template. Gives 1 when a template is not registered, else 0. The ID of a
// template that is not registered is a placeholder: the line has null.
function checkSmsTemplates(registry: TemplateRegistry, io: NotifyCliIo): number {
  validateTemplates(registry);
  for (const { code, approvedName, dltTemplateId, registered } of registry.sms) {
    io.out(
      JSON.stringify({
        code,
        approvedText: approvedName,
        dltTemplateId: registered ? dltTemplateId : null,
        registered,
      }),
    );
  }
  return unregisteredSmsCodes(registry).length === 0 ? 0 : 1;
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
    // pnpm can pass a first-level `--`.
    const args = argv[0] === '--' ? argv.slice(1) : argv;
    if (args[0] === CHECK_COMMAND) {
      if (args.length !== 1) throw new UsageError('the arguments are not valid', CHECK_USAGE);
      return checkSmsTemplates(deps.templates ?? TEMPLATES, safe);
    }
    const parsed = parse(args);
    const { command, to, reason } = parsed;
    secrets.push(to);
    // The audit row is INSERT-only: a secret, the full address or the number in the reason would
    // stay there.
    if (holdsSecret(reason, secrets) || (command === SMS_COMMAND && holdsNumber(reason, to))) {
      throw new UsageError('option --reason is not valid', usageOf(command));
    }
    const config = loadNotifyConfig(env);
    if (command === EMAIL_COMMAND && config.emailAdapter === 'memory') {
      safe.err(MEMORY_LINE);
      return 1;
    }
    if (command === SMS_COMMAND && config.smsAdapter === 'fake') {
      safe.err(FAKE_LINE);
      return 1;
    }
    const url = centralDatabaseUrl(env);
    const audit = deps.audit ?? ((context: AuditContext) => writeAudit(url, context));
    const reference = (deps.newReference ?? randomUUID)();
    const adapters = createAdapters(config);
    try {
      const test =
        command === EMAIL_COMMAND
          ? emailTest(deps.emailAdapter ?? adapters.email, config, parsed, reference)
          : smsTest(deps.smsAdapter ?? adapters.sms, config, parsed, reference);
      return await auditAndSend(test, audit, safe);
    } finally {
      adapters.close();
    }
  } catch (error) {
    if (error instanceof UsageError) safe.err(`${error.message}. ${error.usage}`);
    else if (error instanceof ConfigError) safe.err(error.message);
    else safe.err(`unexpected error: ${errorFields(error).errorName}`);
    return 1;
  }
}
