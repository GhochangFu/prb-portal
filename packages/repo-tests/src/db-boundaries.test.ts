import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { loadConfig } from '@prb/config';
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
    const config = loadConfig({
      ...base,
      MIGRATION_DATABASE_URL: 'postgres://prb_migrator:mig-Test-Pw1@localhost:5432/prb_central',
    });
    for (const value of Object.values(config)) expect(String(value)).not.toContain('mig-Test-Pw1');
    expect(JSON.stringify(config)).not.toContain('mig-Test-Pw1');

    const files = [...sourceFiles('apps/api/src'), ...sourceFiles('apps/worker/src')];
    expect(files.length).toBeGreaterThan(10);
    // @prb/audit holds the audit log code of the API and the worker: it has the same limits.
    const auditFiles = sourceFiles('packages/audit/src');
    expect(auditFiles.length).toBeGreaterThan(0);
    for (const file of [...files, ...auditFiles]) {
      const text = readFileSync(file, 'utf8');
      for (const word of FORBIDDEN_WORDS) {
        expect(text, `${file}: ${word}`).not.toContain(word);
      }
    }
  });
});
