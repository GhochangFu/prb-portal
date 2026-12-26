// The audit acceptance test of the duplicate queue (R1-08) and of the unlink (R1-50) (R1-36).
import { describe, expect, it } from 'vitest';
import { useAcceptance } from './audit-acceptance-world.js';
import { R1, dd, dg, dl, loggedIn, useDuplicateWorld, withE12 } from './duplicate-world.js';
import { UL1, ub } from './unlink-world.js';

const world = useDuplicateWorld();
const log = useAcceptance('duplicates', () => world().pg);

describe('the duplicate queue in the audit log', () => {
  it('TC-R1-36-09 (d) a pair is listed, read, linked and unlinked', async () => {
    const w = world();
    const { e12 } = await withE12(w);
    // The permission duplicate.check decides; only an admin unlinks.
    const { m, cookie } = await loggedIn(w, 'PU4');
    const admin = await loggedIn(w, 'PA1', m);
    const answers = [
      await dl(m, { cookie }),
      await dg(m, e12, { cookie }),
      await dd(m, e12, { decision: 'duplicate', reason: R1 }, { cookie }),
      await ub(m, e12, UL1, { cookie: admin.cookie }),
    ];
    for (const res of answers) expect(res.status, res.text).toBe(200);
  });

  it('TC-R1-36-09 (e) each function of the duplicate queue is proved', () => {
    log.expectAreaProved();
  });
});
