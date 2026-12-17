// R1-65 with a seam (vi.mock) of anchors.js: anchorBytes refuses the body of the run before the put
// (anchor_too_large). That is not a storage error: the tables that were read get not_put with the
// code anchor_invalid (decision D2 of the item plan), and the run throws the AuditJobError.
import { startAuditWorld, type AuditWorld } from '@prb/test-world';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  AuditJobError,
  recordAnchorRun,
  runAuditAnchor,
  type AuditLogger,
  type AuditStore,
} from '../src/index.js';
import { CENTRAL, DRIVE_A, DRIVE_B } from './support/audit-reset.js';
import { R1, runRows, stateL0 } from './support/run-world.js';

const seam = vi.hoisted(() => ({ refuse: false }));

vi.mock('../src/anchors.js', async (importOriginal) => {
  const original = await importOriginal<typeof import('../src/anchors.js')>();
  const { AuditJobError: JobError } =
    await vi.importActual<typeof import('../src/errors.js')>('../src/errors.js');
  return {
    ...original,
    anchorBytes: (...args: Parameters<typeof original.anchorBytes>) => {
      if (seam.refuse) throw new JobError('anchor_too_large');
      return original.anchorBytes(...args);
    },
  };
});

let world: AuditWorld;

beforeAll(async () => {
  world = await startAuditWorld();
});

afterAll(async () => {
  await world.stop();
});

const silent: AuditLogger = { info: () => undefined, error: () => undefined };

function memoryStore(puts: string[]): AuditStore {
  return {
    assertWriteOnce: () => Promise.resolve(),
    put: (key) => {
      puts.push(key);
      return Promise.resolve();
    },
    getOldest: () => Promise.resolve(undefined),
    getVersion: () => Promise.resolve(new Uint8Array()),
    list: () => Promise.resolve([]),
    listOldest: () => Promise.resolve([]),
  };
}

describe('runAuditAnchor: run rows (seams)', () => {
  it('TC-R1-65-08 (invalid) a body that anchorBytes refuses records anchor_invalid', async () => {
    expect(typeof recordAnchorRun).toBe('function');
    await stateL0(world);
    const puts: string[] = [];
    seam.refuse = true;
    let error: unknown;
    try {
      await runAuditAnchor({
        centralDatabaseUrl: world.appUrl,
        logger: silent,
        store: memoryStore(puts),
        retentionDays: 3650,
        now: () => new Date(R1),
      });
    } catch (e) {
      error = e;
    } finally {
      seam.refuse = false;
    }

    expect(error).toBeInstanceOf(AuditJobError);
    expect(error).toMatchObject({ code: 'anchor_too_large' });
    expect(puts).toEqual([]);
    const rows = await runRows(world);
    expect(
      rows.map((row) => [
        row.database_name,
        row.table_name,
        row.status,
        row.last_seq,
        row.error_code,
      ]),
    ).toEqual(
      [CENTRAL, DRIVE_A, DRIVE_B].flatMap((database) =>
        ['audit_event', 'audit_change'].map((table) => [
          database,
          table,
          'not_put',
          null,
          'anchor_invalid',
        ]),
      ),
    );
  });
});
