// The audit helpers of the account world give only the rows of the running test: the rows of an
// earlier test of the same file stay in the tables (the audit log is append-only), but the world
// does not return them.
import { describe, expect, it } from 'vitest';
import { useAccountWorld } from './account-world.js';

const world = useAccountWorld();

describe('the account world', () => {
  it('TC-R1-06-57 (world support) a first test writes audit rows', async () => {
    const w = world();
    const a1 = await w.seedA1();
    expect(a1.registrationNo).toBe('WBPRB26R0000001');
    expect(await w.auditCounts()).toEqual({ event: 1, change: 1 });
  });

  it('TC-R1-06-57 (world support) a later test does not get the rows of an earlier test', async () => {
    const w = world();
    expect(await w.auditCounts()).toEqual({ event: 0, change: 0 });
    expect(await w.auditEvents()).toEqual([]);
    expect(await w.auditEvents('test.seed')).toEqual([]);
    expect(await w.auditChanges()).toEqual([]);
    expect(await w.auditChanges('candidate_account')).toEqual([]);
    const a1 = await w.seedA1();
    expect(a1.registrationNo).toBe('WBPRB26R0000001');
    const events = await w.auditEvents('test.seed');
    expect(events).toHaveLength(1);
    const changes = await w.auditChanges('candidate_account');
    expect(changes).toHaveLength(1);
    expect(changes[0]?.row_key).toEqual({ id: a1.id });
    expect(await w.auditCounts()).toEqual({ event: 1, change: 1 });
  });
});
