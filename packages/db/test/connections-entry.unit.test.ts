// The entry `@prb/db/connections` (R1-14, planner decision P3): the drive connections of the API
// with no migration code. The API imports only this entry.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import * as all from '../src/index.js';
import * as entry from '../src/connections-entry.js';

describe('the entry @prb/db/connections', () => {
  it('TC-R1-02-04 (connections entry) has the drive connections and no migration function', () => {
    expect(Object.keys(entry).sort()).toEqual([
      'DriveConnections',
      'DriveNotFoundError',
      'DriveNotReadyError',
      'DriveUnavailableError',
      'createDriveConnections',
      // R1-152: the read of the drive registry (the lock of the name and the date of birth).
      'listDrives',
      'loadDriveConnectionsConfig',
    ]);
    // The same objects as the main entry.
    expect(entry.DriveConnections).toBe(all.DriveConnections);
    expect(entry.createDriveConnections).toBe(all.createDriveConnections);
    expect(entry.DriveNotFoundError).toBe(all.DriveNotFoundError);
    for (const name of [
      'migrateCentral',
      'migrateAllDrives',
      'bootstrapRoles',
      'createDriveDatabase',
      'addDriveColumn',
      'refreshFlatViews',
      'runCli',
      'loadMigrationConfig',
    ]) {
      expect(Object.keys(entry), name).not.toContain(name);
    }
  });

  it('TC-R1-02-04 (connections entry) the package exports the entry from its build', () => {
    const manifest = JSON.parse(
      readFileSync(new URL('../package.json', import.meta.url), 'utf8'),
    ) as { exports: Record<string, { types: string; default: string }> };
    expect(manifest.exports['./connections']).toStrictEqual({
      types: './dist/connections-entry.d.ts',
      default: './dist/connections-entry.js',
    });
  });
});
