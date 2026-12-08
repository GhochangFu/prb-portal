// runAuditAnchor with a seam (vi.mock) of the databases, for a case that a real server does not
// make on demand: close() of the pools rejects after the reads (owner review of #35, repair F2).
// The store is an in-memory fake: this test is about the databases and the put.
import { startAuditWorld, type AuditWorld } from '@prb/test-world';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  readAnchorObject,
  runAuditAnchor,
  type AuditAnchorEntry,
  type AuditLogger,
  type AuditStore,
} from '../src/index.js';
import { CENTRAL, DRIVE_A, DRIVE_B } from './support/audit-reset.js';

const seam = vi.hoisted(() => ({ closeError: false }));

// With seam.closeError, close() closes the pools and then rejects with an Error without a code.
vi.mock('../src/databases.js', async (importOriginal) => {
  const original = await importOriginal<typeof import('../src/databases.js')>();
  return {
    ...original,
    openAuditDatabases: (url: string) => {
      const databases = original.openAuditDatabases(url);
      return {
        ...databases,
        close: async (): Promise<void> => {
          await databases.close();
          if (seam.closeError) throw new Error('test close error');
        },
      };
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

function recorder(): { logger: AuditLogger; lines: { level: string; fields: object }[] } {
  const lines: { level: string; fields: object }[] = [];
  return {
    lines,
    logger: {
      info(fields) {
        lines.push({ level: 'info', fields });
      },
      error(fields) {
        lines.push({ level: 'error', fields });
      },
    },
  };
}

// An in-memory store that records each put.
function memoryStore(puts: { key: string; body: Uint8Array }[]): AuditStore {
  return {
    assertWriteOnce: () => Promise.resolve(),
    put: (key, body) => {
      puts.push({ key, body });
      return Promise.resolve();
    },
    getOldest: () => Promise.resolve(undefined),
    getVersion: () => Promise.resolve(new Uint8Array()),
    list: () => Promise.resolve([]),
    listOldest: () => Promise.resolve([]),
  };
}

describe('runAuditAnchor (seams)', () => {
  it('TC-R1-41-52 an error of close() after the reads is logged, and the anchors are put', async () => {
    await world.stateA();
    const puts: { key: string; body: Uint8Array }[] = [];
    const log = recorder();
    seam.closeError = true;
    let entries: AuditAnchorEntry[];
    try {
      ({ entries } = await runAuditAnchor({
        centralDatabaseUrl: world.appUrl,
        logger: log.logger,
        store: memoryStore(puts),
        retentionDays: 3650,
        now: () => new Date('2026-12-07T10:05:00+05:30'),
      }));
    } finally {
      seam.closeError = false;
    }

    expect(entries.map((entry) => [entry.database, entry.table, entry.status])).toEqual(
      [CENTRAL, DRIVE_A, DRIVE_B].flatMap((database) => [
        [database, 'audit_event', 'anchored'],
        [database, 'audit_change', 'anchored'],
      ]),
    );
    expect(puts).toHaveLength(1);
    expect(puts[0]?.key.startsWith('audit-anchor/2026/12/07/10/0500000-')).toBe(true);
    expect(readAnchorObject(puts[0]?.body ?? new Uint8Array())).toHaveLength(6);
    // The name of the error only (it has no code): never its message.
    expect(log.lines).toEqual([
      { level: 'error', fields: { event: 'audit_close_failed', errorName: 'Error' } },
      {
        level: 'info',
        fields: {
          event: 'audit_anchor_run',
          anchored: 6,
          skipped: 0,
          unavailable: 0,
          failed: 0,
          failedTables: [],
        },
      },
    ]);
  });
});
