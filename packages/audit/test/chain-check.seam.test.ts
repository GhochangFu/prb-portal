// checkAuditChain with 2 seams (vi.mock), for errors that no stored row and no real server can
// make: an error of the parse or the hash of a row that is not a TypeError (the parser and
// canonicalJson have no recursion, so a deep value cannot overflow the stack any more), and an
// error of close() after an error of the check.
import { CTX1, driveDb, rejection, startAuditWorld, type AuditWorld } from '@prb/test-world';
import { sql } from 'kysely';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { checkAuditChain, withAudit } from '../src/index.js';

const DRIVE = driveDb('drive_a');

const seam = vi.hoisted(() => ({ closeError: false }));

// A row with the reason 'test-range-error' makes auditHash throw a RangeError; a line with the
// text 'test-syntax-error' makes parseAuditLine throw a SyntaxError.
vi.mock('../src/hash.js', async (importOriginal) => {
  const original = await importOriginal<typeof import('../src/hash.js')>();
  return {
    ...original,
    auditHash: (row: Record<string, unknown>): string => {
      if (row.reason === 'test-range-error') throw new RangeError('test range error');
      return original.auditHash(row);
    },
    parseAuditLine: (line: string): Record<string, unknown> => {
      if (line.includes('test-syntax-error')) throw new SyntaxError('test syntax error');
      return original.parseAuditLine(line);
    },
  };
});

// With seam.closeError, close() closes the pools and then rejects.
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

describe('checkAuditChain (seams)', () => {
  it('TC-R1-03-91 (step 2) any error of the parse or the hash of a row is a hash_mismatch at its seq', async () => {
    await world.stateA();
    const drive = world.appDb(DRIVE);
    for (let i = 1; i <= 3; i += 1) {
      await withAudit(drive, CTX1, async (trx) => {
        await sql`insert into application (application_no, name) values (${`A-000${String(i)}`}, ${'Rahim Sk'})`.execute(
          trx,
        );
      });
    }
    await world.link(DRIVE);
    const check = () =>
      checkAuditChain({ url: world.appUrl, database: DRIVE, table: 'audit_change' });
    expect((await check()).status).toBe('ok');

    for (const reason of ['test-range-error', 'test-syntax-error']) {
      await world.guardOff(DRIVE, (admin) =>
        admin.query('update audit_change set reason = $1 where seq = 3', [reason]),
      );
      expect(await check(), reason).toMatchObject({
        status: 'broken',
        reason: 'hash_mismatch',
        firstBrokenSeq: 3,
      });
    }
  });

  it('TC-R1-03-91 (lookup) an error of close does not hide the error of the check', async () => {
    await world.stateA();
    seam.closeError = true;
    try {
      const error = await rejection(
        checkAuditChain({
          url: world.appUrl,
          database: driveDb('drive_zz'),
          table: 'audit_change',
        }),
      );
      expect((error as Error).message).toBe('unknown_audit_database');
      // Without an error of the check, the error of close is the result.
      const closed = await rejection(
        checkAuditChain({ url: world.appUrl, database: DRIVE, table: 'audit_change' }),
      );
      expect((closed as Error).message).toBe('test close error');
    } finally {
      seam.closeError = false;
    }
  });
});
