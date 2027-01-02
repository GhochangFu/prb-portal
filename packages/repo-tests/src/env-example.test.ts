import { execFileSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { parseEnv } from 'node:util';
import { loadAuditJobsConfig } from '@prb/audit';
import { loadConfig } from '@prb/config';
import { loadNotifyConfig } from '@prb/notify';
import { loadSummaryJobsConfig } from '@prb/summary';
import { loadTelemetryConfig } from '@prb/telemetry';
import { describe, expect, it } from 'vitest';
import { repoRoot } from './paths.js';

// The 2 loaders of R1-06. The files are in the apps (no package exports them): the test loads
// them from the source files.
interface ConfigLoaders {
  api: (env: NodeJS.ProcessEnv) => {
    candidate: { portalOrigin: string } | null;
    staff?: {
      consoleOrigin: string;
      portalOrigin: string;
      sessionHmacKey: string;
      totpKey: Buffer;
    };
  };
  otp: (env: NodeJS.ProcessEnv) => { directoryDatabaseUrl: string };
}

async function loaders(): Promise<ConfigLoaders> {
  const api = (await import(/* @vite-ignore */ `${repoRoot}apps/api/src/config.ts`)) as {
    loadApiConfig: ConfigLoaders['api'];
  };
  const otp = (await import(/* @vite-ignore */ `${repoRoot}apps/otp/src/config.ts`)) as {
    loadOtpAppConfig: ConfigLoaders['otp'];
  };
  return { api: api.loadApiConfig, otp: otp.loadOtpAppConfig };
}

// The numeric settings of R1-06: [name, lowest, highest, default].
const NEW_NUMERIC = [
  ['SESSION_IDLE_SECONDS', 300, 7200, 1800],
  ['SESSION_ABSOLUTE_SECONDS', 3600, 86400, 28800],
  ['LOGIN_MAX_FAILURES', 3, 10, 5],
  ['LOGIN_LOCK_SECONDS', 60, 3600, 900],
  ['LOGIN_FAILURE_WINDOW_SECONDS', 60, 86400, 900],
  ['REGISTRATION_DRAFT_TTL_SECONDS', 600, 3600, 1800],
  ['ARGON2_MEMORY_KIB', 19456, 1048576, 19456],
  ['ARGON2_TIME_COST', 2, 10, 2],
  ['ARGON2_PARALLELISM', 1, 8, 1],
  ['BOT_CHECK_DIFFICULTY_BITS', 8, 28, 18],
  ['BOT_CHECK_CHALLENGE_TTL_SECONDS', 60, 900, 300],
  ['BOT_CHECK_IP_FREE', 1, 10000, 10],
  ['BOT_CHECK_DEVICE_FREE', 1, 10000, 5],
  ['BOT_CHECK_WINDOW_SECONDS', 60, 86400, 600],
] as const;
const NEW_OTHER = [
  'SESSION_HMAC_KEY',
  'BOT_CHECK_ADAPTER',
  'BOT_CHECK_HMAC_KEY',
  'PORTAL_ORIGIN',
  'OTP_DIRECTORY_DATABASE_URL',
  'PRB_OTP_DIR_PASSWORD',
] as const;
// The settings of R1-07: [name, default].
const STAFF_NUMERIC = [
  ['STAFF_SESSION_IDLE_SECONDS', 900],
  ['STAFF_SESSION_ABSOLUTE_SECONDS', 28800],
  ['STAFF_PENDING_SECONDS', 300],
  ['STAFF_LOGIN_MAX_FAILURES', 5],
  ['STAFF_LOGIN_FAILURE_WINDOW_SECONDS', 900],
  ['STAFF_LOGIN_LOCK_SECONDS', 900],
  ['STAFF_LOGIN_IP_LIMIT', 20],
  ['STAFF_LOGIN_IP_WINDOW_SECONDS', 600],
  ['STAFF_FIRST_PASSWORD_TTL_SECONDS', 259200],
] as const;
const STAFF_OTHER = ['CONSOLE_ORIGIN', 'STAFF_SESSION_HMAC_KEY', 'STAFF_TOTP_KEY'] as const;
// The ranges of the numeric settings of R1-07: [name, lowest, highest].
const STAFF_RANGES = [
  ['STAFF_SESSION_IDLE_SECONDS', 300, 3600],
  ['STAFF_SESSION_ABSOLUTE_SECONDS', 3600, 43200],
  ['STAFF_PENDING_SECONDS', 60, 600],
  ['STAFF_LOGIN_MAX_FAILURES', 3, 10],
  ['STAFF_LOGIN_FAILURE_WINDOW_SECONDS', 60, 86400],
  ['STAFF_LOGIN_LOCK_SECONDS', 60, 3600],
  ['STAFF_LOGIN_IP_LIMIT', 5, 1000],
  ['STAFF_LOGIN_IP_WINDOW_SECONDS', 60, 3600],
  ['STAFF_FIRST_PASSWORD_TTL_SECONDS', 3600, 604800],
] as const;
// The error codes of the staff accounts (R1-07): [code, status].
const STAFF_ERRORS = [
  ['second_factor_invalid', 401],
  ['password_change_required', 403],
  ['staff_not_found', 404],
  ['grant_not_found', 404],
  ['enrolment_required', 409],
  ['enrolment_started', 409],
  ['already_enrolled', 409],
  ['staff_email_taken', 409],
  ['no_change', 409],
  ['self_change_refused', 409],
  ['last_super_admin', 409],
  ['grants_exist', 409],
  ['grant_exists', 409],
  ['invalid_role', 422],
  ['reason_required', 422],
  ['unknown_permission', 422],
  ['scope_not_allowed', 422],
  ['permission_not_allowed', 422],
  ['role_takes_no_grants', 422],
  ['unknown_drive', 422],
] as const;

// The value of the comment line with the URL of the admin group (R1-117).
function adminUrlOf(text: string): string {
  const start = '# CENTRAL_DATABASE_URL=';
  const line = text.split('\n').find((l) => l.startsWith(start));
  return line?.slice(start.length) ?? '';
}

describe('.env.example', () => {
  it('TC-R1-117-23 .env.example and the README tell the login of the admin group and the deploy order', () => {
    const text = readFileSync(`${repoRoot}.env.example`, 'utf8');
    const parsed = parseEnv(text);
    const url = new URL(adminUrlOf(text));
    expect(url.username).toBe('prb_admin');
    expect(url.password).toBe(parsed.PRB_ADMIN_PASSWORD);
    expect(url.password).toMatch(/_dev_only$/);
    expect(url.password).not.toBe(parsed.PRB_APP_PASSWORD);
    const app = new URL(parsed.CENTRAL_DATABASE_URL ?? '');
    expect([app.username, app.host, app.pathname]).toEqual(['prb_app', url.host, url.pathname]);

    const readme = readFileSync(`${repoRoot}README.md`, 'utf8').replace(/\s+/g, ' ');
    const start = readme.indexOf('**The deployment of R1-117.**');
    expect(start).toBeGreaterThan(0);
    const steps = readme.slice(start);
    const order = ['cli bootstrap', '@prb/db migrate', 'CENTRAL_DATABASE_URL'].map((t) =>
      steps.indexOf(t),
    );
    expect(Math.min(...order)).toBeGreaterThan(0);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
  });

  it('TC-R1-01-10 is a valid environment with fake values, and no .env file is in git', () => {
    const parsed = parseEnv(readFileSync(`${repoRoot}.env.example`, 'utf8'));
    expect(loadConfig(parsed).apiGroup).toBe('candidate');
    expect(Object.keys(parsed)).toEqual(
      expect.arrayContaining([
        'NODE_ENV',
        'API_GROUP',
        'PORT',
        'CENTRAL_DATABASE_URL',
        'REDIS_URL',
        'LOG_LEVEL',
      ]),
    );
    const files = execFileSync('git', ['ls-files'], { cwd: repoRoot, encoding: 'utf8' }).split(
      '\n',
    );
    const envFiles = files.filter((f) => /(^|\/)\.env(\..+)?$/.test(f));
    expect(envFiles).toEqual(['.env.example']);
  });

  it('TC-R1-03-80 .env.example has the audit settings with fake values', () => {
    const parsed = parseEnv(readFileSync(`${repoRoot}.env.example`, 'utf8'));
    expect(Object.keys(parsed)).toEqual(
      expect.arrayContaining([
        'AUDIT_S3_BUCKET',
        'AUDIT_S3_ENDPOINT',
        'AUDIT_S3_ACCESS_KEY_ID',
        'AUDIT_S3_SECRET_ACCESS_KEY',
        'AUDIT_RETENTION_DAYS',
        'TRUST_PROXY_HOPS',
      ]),
    );
    expect(typeof loadAuditJobsConfig(parsed).retentionDays).toBe('number');
    expect(loadConfig(parsed).trustProxyHops).toBe(0);
  });

  it('TC-R1-03-80 (dev retention) the dev copies are kept 1 day; the comment names the production period', () => {
    const text = readFileSync(`${repoRoot}.env.example`, 'utf8');
    expect(parseEnv(text).AUDIT_RETENTION_DAYS).toBe('1');
    // The comment before the setting names the decided period and the item of the design.
    const lines = text.split('\n');
    const at = lines.findIndex((line) => line.startsWith('AUDIT_RETENTION_DAYS='));
    expect(lines[at - 1]).toMatch(/item 3 of design §19/);
    expect(lines[at - 2]).toMatch(/In production: 10 years/);
  });

  it('TC-R1-04-65 .env.example has the summary settings', () => {
    const text = readFileSync(`${repoRoot}.env.example`, 'utf8');
    const lines = text.split('\n');
    expect(lines).toContain('# SUMMARY_COPY_INTERVAL_SECONDS=5');
    expect(lines).toContain('# SUMMARY_BATCH_SIZE=1000');
    expect(loadSummaryJobsConfig(parseEnv(text))).toEqual({
      copyIntervalSeconds: 5,
      batchSize: 1000,
    });
  });

  it('TC-R1-05-03 (.env.example) has the notify settings with fake values that no other file has', () => {
    const text = readFileSync(`${repoRoot}.env.example`, 'utf8');
    const parsed = parseEnv(text);
    const config = loadNotifyConfig(parsed);
    expect(config.smsAdapter).toBe('fake');
    expect(config.emailAdapter).toBe('smtp');
    // The 14 numeric settings are comment lines with their defaults.
    const lines = text.split('\n');
    for (const line of [
      '# OTP_TTL_SECONDS=600',
      '# OTP_MAX_TRIES=5',
      '# OTP_RESEND_COOLDOWN_SECONDS=60',
      '# OTP_RECIPIENT_LIMIT=5',
      '# OTP_RECIPIENT_WINDOW_SECONDS=3600',
      '# OTP_RECIPIENT_DAY_LIMIT=15',
      '# OTP_IP_LIMIT=120',
      '# OTP_IP_WINDOW_SECONDS=600',
      '# OTP_VERIFY_IP_LIMIT=240',
      '# OTP_VERIFY_IP_WINDOW_SECONDS=600',
      '# OTP_VERIFICATION_TTL_SECONDS=600',
      '# NOTIFY_ATTEMPTS=4',
      '# NOTIFY_BACKOFF_MS=2000',
      '# NOTIFY_CONCURRENCY=20',
    ]) {
      expect(lines).toContain(line);
    }
    // The 2 keys are fake, and only .env.example has them.
    for (const name of ['OTP_HMAC_KEY', 'NOTIFY_JOB_KEY'] as const) {
      const value = parsed[name] ?? '';
      expect(value.length, name).toBeGreaterThanOrEqual(32);
      const files = execFileSync('git', ['grep', '-l', '-F', '-e', value], {
        cwd: repoRoot,
        encoding: 'utf8',
      });
      expect(
        files.split('\n').filter((file) => file !== ''),
        name,
      ).toEqual(['.env.example']);
    }
    expect(parsed.OTP_HMAC_KEY?.startsWith('fake-dev-')).toBe(true);
    expect(Buffer.from(parsed.NOTIFY_JOB_KEY ?? '', 'base64').toString('ascii')).toMatch(
      /^fake-dev-/,
    );
  });

  it('TC-R1-05-78 .env.example has OTP_PORT and NOTIFY_ALLOW_FAKE_SENDERS, and no other new value', () => {
    const parsed = parseEnv(readFileSync(`${repoRoot}.env.example`, 'utf8'));
    // Lead change L10: the OTP service has its own port, so that 1 .env file serves both.
    expect(parsed.OTP_PORT).toBe('3100');
    expect(parsed.OTP_PORT).not.toBe(parsed.PORT);
    expect(parsed.NOTIFY_ALLOW_FAKE_SENDERS).toBe('false');
    // parseEnv does not keep the order of the file: compare the sorted names.
    expect(Object.keys(parsed).sort()).toEqual(
      [
        'NODE_ENV',
        'API_GROUP',
        'PORT',
        'OTP_PORT',
        'LOG_LEVEL',
        'CENTRAL_DATABASE_URL',
        'REDIS_URL',
        'DRIVE_POOL_MAX',
        'MIGRATION_DATABASE_URL',
        'BOOTSTRAP_DATABASE_URL',
        'PRB_MIGRATOR_PASSWORD',
        'PRB_APP_PASSWORD',
        'PRB_ADMIN_PASSWORD', // R1-117
        'PRB_RECORDER_PASSWORD', // R1-108
        'AUDIT_S3_BUCKET',
        'AUDIT_S3_ENDPOINT',
        'AUDIT_S3_REGION',
        'AUDIT_S3_ACCESS_KEY_ID',
        'AUDIT_S3_SECRET_ACCESS_KEY',
        'AUDIT_RETENTION_DAYS',
        'TRUST_PROXY_HOPS',
        'OTP_HMAC_KEY',
        'NOTIFY_JOB_KEY',
        'SMS_ADAPTER',
        'EMAIL_ADAPTER',
        'SMTP_URL',
        'EMAIL_FROM',
        'SMS_DLT_ENTITY_ID',
        'NOTIFY_ALLOW_FAKE_SENDERS',
        // R1-15: the file store of the dev stack.
        'FILES_S3_BUCKET',
        'FILES_S3_ENDPOINT',
        'FILES_S3_PUBLIC_ENDPOINT',
        'FILES_S3_REGION',
        'FILES_S3_ACCESS_KEY_ID',
        'FILES_S3_SECRET_ACCESS_KEY',
        ...NEW_OTHER,
        ...STAFF_OTHER,
      ].sort(),
    );
  });

  it('TC-R1-06-04 (.env.example and README) each new setting is there with a fake value or its default', async () => {
    const text = readFileSync(`${repoRoot}.env.example`, 'utf8');
    const parsed = parseEnv(text);
    const load = await loaders();
    // R1-12: the 2 key settings are only in comment lines (TC-R1-12-01). The test adds them, made
    // at run time.
    const keys = {
      AADHAAR_ENC_KEYS: `k1:${randomBytes(32).toString('base64')}`,
      AADHAAR_ENC_ACTIVE_KEY_ID: 'k1',
    };
    expect(load.api({ ...parsed, ...keys }).candidate?.portalOrigin).toBe(parsed.PORTAL_ORIGIN);
    expect(load.otp(parsed).directoryDatabaseUrl).toBe(parsed.OTP_DIRECTORY_DATABASE_URL);
    for (const name of NEW_OTHER) expect(parsed[name], name).toBeDefined();
    expect(parsed.BOT_CHECK_ADAPTER).toBe('pow');
    // The 2 keys are fake, and only .env.example has them.
    for (const name of ['SESSION_HMAC_KEY', 'BOT_CHECK_HMAC_KEY'] as const) {
      const value = parsed[name] ?? '';
      expect(value.startsWith('fake-dev-'), name).toBe(true);
      expect(value.length, name).toBeGreaterThanOrEqual(32);
      const files = execFileSync('git', ['grep', '-l', '-F', '-e', value], {
        cwd: repoRoot,
        encoding: 'utf8',
      });
      expect(
        files.split('\n').filter((file) => file !== ''),
        name,
      ).toEqual(['.env.example']);
    }
    // The 14 numeric settings are comment lines with their defaults.
    const lines = text.split('\n');
    for (const [name, , , fallback] of NEW_NUMERIC) {
      expect(lines, name).toContain(`# ${name}=${String(fallback)}`);
    }
    // The comment of the OTP settings: the candidate group reads them (owner answer Q1).
    expect(text).not.toContain('The API uses none');

    // README: each of the 20 new settings, with its range and its default.
    const readme = readFileSync(`${repoRoot}README.md`, 'utf8').split('\n');
    const rowOf = (name: string): string => {
      const row = readme.find((line) => line.startsWith(`| \`${name}\``));
      expect(row, name).toBeDefined();
      return row ?? '';
    };
    for (const [name, min, max, fallback] of NEW_NUMERIC) {
      const row = rowOf(name);
      expect(row, name).toContain(`${String(min)} to ${String(max)}`);
      expect(row, name).toContain(`Default ${String(fallback)}`);
    }
    for (const name of NEW_OTHER) rowOf(name);
    expect(rowOf('OTP_TTL_SECONDS')).toContain('Default 600');
    // TC-R1-122-11
    expect(rowOf('OTP_RECIPIENT_DAY_LIMIT')).toContain('1 to 100. Default 15.');
    // The 3 roles of cli bootstrap (R1-06): the README no longer says 2.
    expect(readme.join('\n')).not.toContain('Passwords for the 2 roles');
  });

  it('TC-R1-07-05 (.env.example) each staff setting is there with a fake value or its default', async () => {
    const text = readFileSync(`${repoRoot}.env.example`, 'utf8');
    const parsed = parseEnv(text);
    const load = await loaders();
    // R1-25: the admin group reads the key ring too; the keys are made at run time.
    const keys = {
      AADHAAR_ENC_KEYS: `k1:${randomBytes(32).toString('base64')}`,
      AADHAAR_ENC_ACTIVE_KEY_ID: 'k1',
    };
    // R1-117: the admin group has its own database login (a comment line of the file).
    const url = adminUrlOf(text);
    const staff = load.api({
      ...parsed,
      ...keys,
      API_GROUP: 'admin',
      CENTRAL_DATABASE_URL: url,
    }).staff;
    expect(staff?.consoleOrigin).toBe(parsed.CONSOLE_ORIGIN);
    // R1-105: the portal address of the e-mail to the candidate.
    expect(staff?.portalOrigin).toBe(parsed.PORTAL_ORIGIN);
    expect(staff?.sessionHmacKey).toBe(parsed.STAFF_SESSION_HMAC_KEY);
    expect(staff?.totpKey).toHaveLength(32);
    for (const name of STAFF_OTHER) expect(parsed[name], name).toBeDefined();
    // The 2 keys are fake, and only .env.example has them.
    expect(parsed.STAFF_SESSION_HMAC_KEY?.startsWith('fake-dev-')).toBe(true);
    expect(Buffer.from(parsed.STAFF_TOTP_KEY ?? '', 'base64').toString('ascii')).toMatch(
      /^fake-dev-/,
    );
    for (const name of ['STAFF_SESSION_HMAC_KEY', 'STAFF_TOTP_KEY'] as const) {
      const files = execFileSync('git', ['grep', '-l', '-F', '-e', parsed[name] ?? ''], {
        cwd: repoRoot,
        encoding: 'utf8',
      });
      expect(
        files.split('\n').filter((file) => file !== ''),
        name,
      ).toEqual(['.env.example']);
    }
    // The 9 numeric settings are comment lines with their defaults.
    const lines = text.split('\n');
    for (const [name, fallback] of STAFF_NUMERIC) {
      expect(lines, name).toContain(`# ${name}=${String(fallback)}`);
    }
  });

  it('TC-R1-07-05 (README) each staff setting has its range and default, and the command is there', () => {
    const text = readFileSync(`${repoRoot}README.md`, 'utf8');
    // The rows of the section "Staff accounts" only: other sections can have the same code names.
    const section = text.slice(text.indexOf('\n## Staff accounts'));
    const readme = section.slice(0, section.indexOf('\n## ', 1)).split('\n');
    const rowOf = (name: string): string => {
      const row = readme.find((line) => line.startsWith(`| \`${name}\``));
      expect(row, name).toBeDefined();
      return row ?? '';
    };
    // The 12 settings: the 9 numeric ones with the range and the default.
    for (const name of STAFF_OTHER) rowOf(name);
    for (const [name, min, max] of STAFF_RANGES) {
      const fallback = STAFF_NUMERIC.find(([numeric]) => numeric === name)?.[1];
      const row = rowOf(name);
      expect(row, name).toContain(`${String(min)} to ${String(max)}`);
      expect(row, name).toContain(`Default ${String(fallback)}`);
    }
    expect(STAFF_RANGES).toHaveLength(STAFF_NUMERIC.length);
    expect(text).toContain('pnpm --filter @prb/staff cli create-super-admin');
    // The error codes of the staff accounts, each with its status.
    for (const [code, status] of STAFF_ERRORS) {
      expect(rowOf(code), code).toContain(`| ${String(status)} `);
    }
    // R1-07 has no staff password reset (plan Q3), so no code and no route of it.
    expect(readme.find((line) => line.startsWith('| `staff_not_active`'))).toBeUndefined();
    expect(text).not.toContain('/admin/v1/staff/:id/password-reset');
    // The runbook points 11 to 14 of R1-07.
    const runbook = text.slice(text.indexOf('## Database operations (runbook)'));
    const pointOf = (n: number): string => {
      const start = runbook.indexOf(`\n${String(n)}. `);
      expect(start, `runbook ${String(n)}`).toBeGreaterThan(0);
      const end = runbook.indexOf(`\n${String(n + 1)}. `, start);
      return runbook.slice(start, end === -1 ? runbook.indexOf('\n## ', start) : end);
    };
    expect(pointOf(12)).toContain('create-super-admin');
    expect(pointOf(13)).toContain('maxmemory-policy noeviction');
    expect(pointOf(13)).toContain('staff:sess:gen:<h>');
    expect(pointOf(14)).toContain('STAFF_TOTP_KEY');
    const order = pointOf(15);
    const steps = ['migrate', 'STAFF_TOTP_KEY', 'create-super-admin'].map((word) =>
      order.indexOf(word),
    );
    expect(steps.every((at) => at >= 0)).toBe(true);
    expect([...steps].sort((a, b) => a - b)).toEqual(steps);
  });

  it('TC-R1-12-01 .env.example has the key names only in comment lines', () => {
    const lines = readFileSync(`${repoRoot}.env.example`, 'utf8').split('\n');
    const keys = lines.filter((line) => line.startsWith('# AADHAAR_ENC_KEYS='));
    expect(keys).toHaveLength(1);
    expect(lines.filter((line) => line.startsWith('# AADHAAR_ENC_ACTIVE_KEY_ID='))).toHaveLength(1);
    expect(lines.filter((line) => line.startsWith('AADHAAR_'))).toEqual([]);
    // No part after a colon is a canonical base64 text of 32 bytes: the value is not a key.
    const value = (keys[0] ?? '').slice('# AADHAAR_ENC_KEYS='.length);
    for (const part of value.split(',').flatMap((item) => item.split(':').slice(1))) {
      const bytes = Buffer.from(part, 'base64');
      const key = bytes.length === 32 && bytes.toString('base64') === part;
      expect(key, part).toBe(false);
    }
  });
});

describe('the setting REDIS_QUEUE_URL (R1-39)', () => {
  const sectionOf = (text: string, heading: string): string => {
    const start = text.indexOf(`\n${heading}\n`);
    expect(start, heading).toBeGreaterThanOrEqual(0);
    const end = text.indexOf('\n## ', start + 1);
    return text.slice(start, end === -1 ? text.length : end);
  };

  it('TC-R1-39-40 the README names REDIS_QUEUE_URL, the same value for the 3 services and the policy of the queue Redis', () => {
    const text = readFileSync(`${repoRoot}README.md`, 'utf8');
    // The settings table: a row with the 2 URL forms and the default.
    const row = sectionOf(text, '## Settings')
      .split('\n')
      .find((line) => line.startsWith('| `REDIS_QUEUE_URL`'));
    expect(row).toBeDefined();
    for (const word of ['redis://', 'rediss://', 'REDIS_URL']) expect(row, word).toContain(word);
    // The OTP section: 1 sentence names the 3 services and the setting.
    const sentences = sectionOf(text, '## OTP and notifications')
      .replace(/\s+/g, ' ')
      .split(/(?<=\.) /);
    const same = sentences.find((sentence) =>
      ['REDIS_QUEUE_URL', 'OTP service', 'candidate group', 'worker'].every((word) =>
        sentence.includes(word),
      ),
    );
    expect(same).toBeDefined();
    // The runbook point 16: the queue Redis and its policy.
    const runbook = sectionOf(text, '## Database operations (runbook)');
    const start = runbook.indexOf('\n16. ');
    expect(start, 'runbook 16').toBeGreaterThan(0);
    const end = runbook.indexOf('\n17. ', start);
    const point = runbook.slice(start, end === -1 ? runbook.length : end);
    expect(point).toContain('REDIS_QUEUE_URL');
    expect(point.replace(/\s+/g, ' ')).toContain('maxmemory-policy noeviction');
  });

  it('TC-R1-39-41 .env.example has REDIS_QUEUE_URL as a comment line', () => {
    const text = readFileSync(`${repoRoot}.env.example`, 'utf8');
    const lines = text.split('\n').filter((line) => line.startsWith('# REDIS_QUEUE_URL='));
    expect(lines).toHaveLength(1);
    // A comment line: the list of the settings of TC-R1-05-78 does not change.
    const parsed = parseEnv(text);
    expect(parsed.REDIS_QUEUE_URL).toBeUndefined();
    expect(loadConfig(parsed).redisQueueUrl).toBe(parsed.REDIS_URL);
  });
});

describe('the setting CANDIDATE_API_URL of the portal', () => {
  it('TC-R1-12-72 (setting) .env.example and the steps of "Run locally" name it', () => {
    const text = readFileSync(`${repoRoot}.env.example`, 'utf8');
    // A comment line: the API and the worker do not read it, and the list of the settings does not
    // change.
    expect(parseEnv(text).CANDIDATE_API_URL).toBeUndefined();
    const lines = text.split('\n').filter((line) => line.startsWith('# CANDIDATE_API_URL='));
    expect(lines).toHaveLength(1);
    const url = new URL((lines[0] ?? '').slice('# CANDIDATE_API_URL='.length));
    expect(url.origin).toBe(`http://localhost:${parseEnv(text).PORT ?? ''}`);
    // The steps tell where the portal server reads the setting (not from the root .env).
    const readme = readFileSync(`${repoRoot}README.md`, 'utf8');
    const start = readme.indexOf('## Run locally');
    const steps = readme.slice(start, readme.indexOf('\n## ', start + 1));
    expect(steps).toContain('CANDIDATE_API_URL');
    expect(steps).toContain('apps/portal/.env.local');
  });
});

describe('the setting FILES_SCAN (R1-173)', () => {
  it('TC-R1-173-24 .env.example names it in a comment with the 2 values; the README has it', () => {
    const env = readFileSync(`${repoRoot}.env.example`, 'utf8');
    const lines = env.split('\n').filter((line) => line.includes('FILES_SCAN'));
    expect(lines.filter((line) => line === '# FILES_SCAN=off')).toHaveLength(1);
    expect(lines.every((line) => line.startsWith('#'))).toBe(true);
    expect(lines.join('\n')).toContain('off or required');
    expect(parseEnv(env).FILES_SCAN).toBeUndefined();
    const readme = readFileSync(`${repoRoot}README.md`, 'utf8');
    for (const text of ['`FILES_SCAN`', '`off`', '`required`', 's3:GetObjectTagging']) {
      expect(readme, text).toContain(text);
    }
  });
});

describe('the telemetry settings (R1-40)', () => {
  it('TC-R1-40-90 the README and .env.example name the telemetry settings', () => {
    const readme = readFileSync(`${repoRoot}README.md`, 'utf8');
    const start = readme.indexOf('\n## Telemetry\n');
    expect(start).toBeGreaterThan(-1);
    const section = readme.slice(start + 1, readme.indexOf('\n## ', start + 1));
    const lines = section.split('\n');
    const rowOf = (name: string): string => {
      const rows = lines.filter((line) => line.startsWith(`| \`${name}\``));
      expect(rows, name).toHaveLength(1);
      return rows[0] ?? '';
    };
    const endpoint = rowOf('OTEL_EXPORTER_OTLP_ENDPOINT');
    for (const text of ['http://', 'https://', '/v1/traces', '/v1/metrics']) {
      expect(endpoint).toContain(text);
    }
    const exporter = rowOf('TELEMETRY_EXPORTER');
    for (const text of ['otlp', 'console', 'none']) expect(exporter).toContain(text);
    const interval = rowOf('OTEL_METRIC_EXPORT_INTERVAL');
    expect(interval).toContain('1000 to 300000');
    expect(interval).toContain('Default 60000');
    for (const text of [
      'prb-api-candidate',
      'prb-api-admin',
      'prb-otp',
      'prb-worker',
      'trace_id',
      'span_id',
      'http.server.request.duration',
      'prb.worker.job.duration',
    ]) {
      expect(section).toContain(text);
    }

    const env = readFileSync(`${repoRoot}.env.example`, 'utf8');
    for (const prefix of [
      '# OTEL_EXPORTER_OTLP_ENDPOINT=',
      '# TELEMETRY_EXPORTER=',
      '# OTEL_METRIC_EXPORT_INTERVAL=60000',
    ]) {
      expect(
        env.split('\n').filter((line) => line.startsWith(prefix)),
        prefix,
      ).toHaveLength(1);
    }
    const parsed = parseEnv(env);
    for (const key of [
      'OTEL_EXPORTER_OTLP_ENDPOINT',
      'TELEMETRY_EXPORTER',
      'OTEL_METRIC_EXPORT_INTERVAL',
    ]) {
      expect(parsed[key], key).toBeUndefined();
    }
    expect(loadTelemetryConfig(parsed).exporter).toBe('none');
  });
});
