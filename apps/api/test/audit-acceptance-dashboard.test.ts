// The audit acceptance test of the dashboard (R1-24) (R1-36).
import { describe, expect, it } from 'vitest';
import { useAcceptance } from './audit-acceptance-world.js';
import { DRIVES, seedST, stats, useDashboardWorld } from './dashboard-world.js';

const world = useDashboardWorld();
const log = useAcceptance('dashboard', () => world().pg);

describe('the dashboard in the audit log', () => {
  it('TC-R1-36-09 (h) the drives and the statistics of a drive', async () => {
    const w = world();
    await seedST(w);
    const { m, cookie } = await w.signedIn('PA1');
    for (const path of [DRIVES, stats('kpsi26')]) {
      expect((await m.send('get', path, { cookie })).status, path).toBe(200);
    }
  });

  it('TC-R1-36-09 (i) each function of the dashboard is proved', () => {
    log.expectAreaProved();
  });
});
