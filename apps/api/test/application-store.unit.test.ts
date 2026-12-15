// R1-16 (TC-R1-16-64): the read of a submitted application with no row. A Kysely instance with the
// dummy driver of Kysely gives 0 rows for each query.
import type { DriveDatabase } from '@prb/db';
import {
  DummyDriver,
  Kysely,
  PostgresAdapter,
  PostgresIntrospector,
  PostgresQueryCompiler,
} from 'kysely';
import { describe, expect, it } from 'vitest';
import { readApplication } from '../src/application/application.store.js';

const empty = new Kysely<DriveDatabase>({
  dialect: {
    createAdapter: () => new PostgresAdapter(),
    createDriver: () => new DummyDriver(),
    createIntrospector: (db) => new PostgresIntrospector(db),
    createQueryCompiler: () => new PostgresQueryCompiler(),
  },
});

describe('readApplication', () => {
  it('TC-R1-16-64 no submitted row gives undefined', async () => {
    expect(await readApplication(empty, 'cand-none')).toBeUndefined();
  });
});
