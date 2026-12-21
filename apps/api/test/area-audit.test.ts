// R1-87 adds no table and no kind of data change: the draft start, the submit and the address
// move of a candidate with a hill subdivision write their audit rows of today, in the transaction
// of the change, and the hash chains stay whole.
import { checkAuditChain } from '@prb/audit';
import { driveDb } from '@prb/test-world';
import { describe, expect, it } from 'vitest';
import type { Row } from './account-world.js';
import {
  ADDR_HILL,
  ADDR_PLAIN,
  EFR,
  areaCand,
  efrBody,
  efrDrive,
  fillEfr,
  moveAddress,
  seedAreaMasters,
} from './area-world.js';
import { T1, driveChanges, driveEvents, setClock, submit, useSubmitWorld } from './submit-world.js';

const world = useSubmitWorld();

const TABLES = ['audit_event', 'audit_change'] as const;

/** The changes of the transaction of an event. */
function changesOf(event: Row, changes: readonly Row[]): Row[] {
  return changes.filter((change) => String(change.txid) === String(event.txid));
}

describe('R1-87 the audit of the area flows', () => {
  it('TC-R1-87-69 each change writes its audit row of today in its transaction', async () => {
    const w = world();
    setClock(w, T1);
    await seedAreaMasters(w);
    await efrDrive(w);
    const c = await w.c();
    const hill = await areaCand(w, c, ADDR_HILL);
    const { version } = await fillEfr(c, hill, false);
    const res = await submit(c, hill.cookie, EFR, await efrBody(c, hill.cookie, version));
    expect(res.status, res.text).toBe(200);
    const movesBefore = (await w.auditEvents('profile.address_update')).length;
    expect((await moveAddress(w, hill, ADDR_PLAIN)).status).toBe(200);

    const changes = await driveChanges(w, EFR);
    for (const [action, table, operation] of [
      ['application.draft_started', 'application_draft', 'INSERT'],
      ['application.submitted', 'application', 'INSERT'],
    ] as const) {
      const events = await driveEvents(w, EFR, action);
      expect(events, action).toHaveLength(1);
      const [event] = events;
      if (event === undefined) throw new Error(action);
      expect(event).toMatchObject({ actor_role: 'candidate', actor_id: hill.id });
      const own = changesOf(event, changes);
      expect(
        own.map((change) => [change.table_name, change.operation]),
        action,
      ).toContainEqual([table, operation]);
    }

    const moves = (await w.auditEvents('profile.address_update')).slice(movesBefore);
    expect(moves).toHaveLength(1);
    const [move] = moves;
    if (move === undefined) throw new Error('no address event');
    const own = changesOf(move, await w.auditChanges('candidate_profile'));
    expect(own.map((change) => change.operation)).toStrictEqual(['UPDATE']);

    await w.pg.link();
    await w.pg.link(driveDb(EFR));
    for (const database of ['prb_central', driveDb(EFR)]) {
      for (const table of TABLES) {
        const result = await checkAuditChain({ url: w.pg.appUrl, database, table });
        expect(result, `${database} ${table}`).toMatchObject({
          status: 'ok',
          firstBrokenSeq: null,
          reason: null,
        });
      }
    }
  }, 300_000);
});
