import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { parseEnv } from 'node:util';
import { loadAuditJobsConfig } from '@prb/audit';
import { loadConfig } from '@prb/config';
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
});
