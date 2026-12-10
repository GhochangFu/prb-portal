import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { loadConfig } from '@prb/config';
import { testPassword } from '@prb/testing';
import { describe, expect, it } from 'vitest';
import { repoRoot } from './paths.js';

// Each .ts file under a folder of the repository.
function sourceFiles(dir: string): string[] {
  const root = join(repoRoot, dir);
  return readdirSync(root, { recursive: true, encoding: 'utf8' })
    .filter((name) => name.endsWith('.ts'))
    .map((name) => join(root, name));
}

const FORBIDDEN_WORDS = [
  'MIGRATION_DATABASE_URL',
  'loadMigrationConfig',
  'migrateCentral',
  'migrateAllDrives',
  'bootstrapRoles',
  'createDriveDatabase',
  'addDriveColumn',
  'refreshFlatViews',
  'runCli',
  '@prb/db',
];

// R1-14 (planner decision P3): the entry of the drive connections has no migration code. Its
// import specifier is allowed in 1 file of the API; each forbidden word stays forbidden.
const CONNECTIONS_ENTRY = "'@prb/db/connections'";
const CONNECTIONS_FILE = 'apps/api/src/application/drive-connections.provider.ts';

describe('database boundaries', () => {
  it('TC-R1-02-04 the API and the worker do not get the migration login', () => {
    const base = {
      NODE_ENV: 'test',
      API_GROUP: 'candidate',
      PORT: '3000',
      CENTRAL_DATABASE_URL: 'postgres://u:p@localhost:5432/prb_central',
      REDIS_URL: 'redis://localhost:6379',
      LOG_LEVEL: 'info',
    };
    const secret = testPassword('mig');
    const config = loadConfig({
      ...base,
      MIGRATION_DATABASE_URL: `postgres://prb_migrator:${secret}@localhost:5432/prb_central`,
    });
    for (const value of Object.values(config)) expect(String(value)).not.toContain(secret);
    expect(JSON.stringify(config)).not.toContain(secret);

    // The OTP service (owner decision O1) has the same limits.
    const files = [
      ...sourceFiles('apps/api/src'),
      ...sourceFiles('apps/otp/src'),
      ...sourceFiles('apps/worker/src'),
    ];
    expect(files.length).toBeGreaterThan(10);
    // @prb/audit holds the audit log code of the API and the worker: it has the same limits.
    const auditFiles = sourceFiles('packages/audit/src');
    expect(auditFiles.length).toBeGreaterThan(0);
    // @prb/summary copies the outbox to the summary: it has the same limits.
    const summaryFiles = sourceFiles('packages/summary/src');
    expect(summaryFiles.length).toBeGreaterThan(0);
    // @prb/notify holds the OTP and notification code of the API and the worker (R1-05).
    const notifyFiles = sourceFiles('packages/notify/src');
    expect(notifyFiles.length).toBeGreaterThan(0);
    // @prb/bot-check holds the bot check of the OTP service and the API (R1-06).
    const botCheckFiles = sourceFiles('packages/bot-check/src');
    expect(botCheckFiles.length).toBeGreaterThan(0);
    // @prb/accounts holds the account rules, the password hash and the account store (R1-06).
    const accountFiles = sourceFiles('packages/accounts/src');
    expect(accountFiles.length).toBeGreaterThan(0);
    for (const file of [
      ...files,
      ...auditFiles,
      ...summaryFiles,
      ...notifyFiles,
      ...botCheckFiles,
      ...accountFiles,
    ]) {
      const text = readFileSync(file, 'utf8').split(CONNECTIONS_ENTRY).join('');
      for (const word of FORBIDDEN_WORDS) {
        expect(text, `${file}: ${word}`).not.toContain(word);
      }
    }
    // Only the provider of the drive connections imports the entry.
    const importers = [...files, ...auditFiles, ...summaryFiles, ...notifyFiles]
      .filter((file) => readFileSync(file, 'utf8').includes(CONNECTIONS_ENTRY))
      .map((file) =>
        file
          .slice(repoRoot.length + 1)
          .split('\\')
          .join('/'),
      );
    expect(importers).toEqual([CONNECTIONS_FILE]);
  });
});
