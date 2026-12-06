import { ConfigError } from '@prb/config';
import { describe, expect, it } from 'vitest';
import { loadMigrationConfig } from '../src/index.js';

const good = 'postgres://prb_migrator:mig-Test-Pw1@localhost:5432/prb_central';
const base = { NODE_ENV: 'test', LOG_LEVEL: 'info' };

describe('loadMigrationConfig', () => {
  it('TC-R1-02-03 reads MIGRATION_DATABASE_URL and names it, without a value, when it is bad', () => {
    expect(loadMigrationConfig({ ...base, MIGRATION_DATABASE_URL: good })).toEqual({
      migrationDatabaseUrl: good,
    });
    const bad: NodeJS.ProcessEnv[] = [
      { ...base },
      { ...base, MIGRATION_DATABASE_URL: '' },
      { ...base, MIGRATION_DATABASE_URL: 'mysql://u:mig-Test-Pw1@localhost/prb' },
      { ...base, MIGRATION_DATABASE_URL: 'not-a-url' },
    ];
    for (const env of bad) {
      let error: unknown;
      try {
        loadMigrationConfig(env);
      } catch (e) {
        error = e;
      }
      expect(error).toBeInstanceOf(ConfigError);
      const e = error as ConfigError;
      expect(e.variables).toEqual(['MIGRATION_DATABASE_URL']);
      for (const text of [e.message, String(e), JSON.stringify(e)]) {
        expect(text).not.toContain('mig-Test-Pw1');
      }
    }
  });
});
