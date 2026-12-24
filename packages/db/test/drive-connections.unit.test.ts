import { Kysely, PostgresDialect } from 'kysely';
import pg from 'pg';
import { describe, expect, it } from 'vitest';
import type { DriveDatabase } from '../src/index.js';
import { DriveConnections } from '../src/index.js';

describe('DriveConnections with a fake registry', () => {
  it('TC-R1-02-29 makes one instance for a drive when 2 requests come at the same time', async () => {
    let calls = 0;
    // A real instance that never connects: the test only compares the object.
    const instance = new Kysely<DriveDatabase>({
      dialect: new PostgresDialect({ pool: new pg.Pool() }),
    });
    const connections = new DriveConnections({
      lookup: (code) =>
        Promise.resolve(
          code === 'drive_a'
            ? {
                driveCode: 'drive_a',
                host: 'h',
                port: 5432,
                databaseName: 'prb_drive_drive_a',
                state: 'ready',
                schemaVersion: null,
              }
            : undefined,
        ),
      create: async () => {
        calls += 1;
        await new Promise((r) => setTimeout(r, 50));
        return instance;
      },
    });
    const [a, b] = await Promise.all([connections.get('drive_a'), connections.get('drive_a')]);
    const c = await connections.get('drive_a');
    expect(a).toBe(b);
    expect(b).toBe(c);
    expect(calls).toBe(1);
  });
});
