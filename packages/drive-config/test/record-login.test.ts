// Only the migration login records a version (design §16). The application login prb_app gets
// not_migration_login and cannot make a database.
import { DRIVE_CODE_PATTERN as DB_DRIVE_CODE_PATTERN } from '@prb/db';
import { DRIVE_CODE_PATTERN } from '@prb/drives';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { expectSafeOutput, record, removeTrees, tree } from './support/record.js';
import { ADMIN_PASSWORD, APP_PASSWORD, startConfigWorld, withClient } from './support/world.js';
import type { ConfigWorld } from './support/world.js';

let world: ConfigWorld;

beforeAll(async () => {
  world = await startConfigWorld();
  await world.stateC();
}, 180_000);

afterAll(async () => {
  await removeTrees();
  await world.stop();
});

/** The SQLSTATE of a rejected promise. */
async function sqlState(promise: Promise<unknown>): Promise<unknown> {
  try {
    await promise;
  } catch (error) {
    return typeof error === 'object' && error !== null && 'code' in error ? error.code : undefined;
  }
  return 'resolved';
}

describe('drive-config record (login)', () => {
  it('TC-R1-10-46 only the migration login records a version', async () => {
    // (a) MIGRATION_DATABASE_URL with the user prb_app.
    const before = await world.counts();
    const run = await record(world.appUrl, await tree());
    expect(run.code).toBe(1);
    expect(run.out).toEqual([]);
    expect(run.err).toEqual(['not_migration_login']);
    expectSafeOutput(run, [APP_PASSWORD]);
    expect(await world.counts()).toEqual(before);

    // (c) prb_app cannot make a database.
    const state = await withClient(
      world.as('prb_app', APP_PASSWORD, 'prb_central'),
      async (client) => sqlState(client.query('create database x')),
    );
    expect(state).toBe('42501');
  });

  it('TC-R1-117-06 (record) the login of the admin group cannot record a version', async () => {
    const before = await world.counts();
    const run = await record(
      world.urlFor('prb_admin', ADMIN_PASSWORD, 'prb_central'),
      await tree(),
    );
    expect(run.code).toBe(1);
    expect(run.out).toEqual([]);
    expect(run.err).toEqual(['not_migration_login']);
    expectSafeOutput(run, [ADMIN_PASSWORD]);
    expect(await world.counts()).toEqual(before);
  });

  it('TC-R1-10-07 (pattern) DRIVE_CODE_PATTERN of @prb/drives is the pattern of @prb/db', () => {
    expect(DRIVE_CODE_PATTERN.source).toBe(DB_DRIVE_CODE_PATTERN.source);
    expect(DRIVE_CODE_PATTERN.flags).toBe(DB_DRIVE_CODE_PATTERN.flags);
  });
});
