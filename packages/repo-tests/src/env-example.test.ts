import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { parseEnv } from 'node:util';
import { loadAuditJobsConfig } from '@prb/audit';
import { loadConfig } from '@prb/config';
import { loadNotifyConfig } from '@prb/notify';
import { loadSummaryJobsConfig } from '@prb/summary';
import { describe, expect, it } from 'vitest';
import { repoRoot } from './paths.js';

describe('.env.example', () => {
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

  it('TC-R1-03-80 (dev retention) the dev copies are kept 1 day; the production value is open', () => {
    const text = readFileSync(`${repoRoot}.env.example`, 'utf8');
    expect(parseEnv(text).AUDIT_RETENTION_DAYS).toBe('1');
    // The comment before the setting names the open item of the design.
    const lines = text.split('\n');
    const at = lines.findIndex((line) => line.startsWith('AUDIT_RETENTION_DAYS='));
    expect(lines[at - 1]).toMatch(/open item 3 of design §19/);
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
    // The 13 numeric settings are comment lines with their defaults.
    const lines = text.split('\n');
    for (const line of [
      '# OTP_TTL_SECONDS=300',
      '# OTP_MAX_TRIES=5',
      '# OTP_RESEND_COOLDOWN_SECONDS=60',
      '# OTP_RECIPIENT_LIMIT=5',
      '# OTP_RECIPIENT_WINDOW_SECONDS=3600',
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
      ].sort(),
    );
  });
});
