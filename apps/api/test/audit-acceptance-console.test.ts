// The audit acceptance test of the master data (R1-107) and of the held applications (R1-68) in the
// staff console (R1-36).
import { describe, expect, it } from 'vitest';
import { useAcceptance } from './audit-acceptance-world.js';
import { RD, Z0, hd, hg, hl, useHoldWorld } from './hold-world.js';
import { goodCalls, reader } from './master-data-world.js';

const world = useHoldWorld();
const log = useAcceptance('console', () => world().pg);

describe('the master data and the held applications in the audit log', () => {
  it('TC-R1-36-09 (a) the lists are read and exported, and each kind of change is made', async () => {
    const w = world();
    const staff = await reader(w, 'SA1');
    await staff.page('districts');
    await staff.detail('districts/TD2');
    const exported = await staff.get('export');
    expect(exported.status, exported.text).toBe(200);
    for (const { path, body, status } of await goodCalls(staff)) {
      const res = await staff.post(path, body);
      expect(res.status, `${path} ${res.text}`).toBe(status);
    }
  });

  it('TC-R1-36-09 (b) a held application is listed, read and decided', async () => {
    const w = world();
    const { h2 } = await w.given();
    const { m, cookie } = await w.staff('PA1');
    const answers = [
      await hl(m, Z0, { cookie }),
      await hg(m, Z0, h2, { cookie }),
      await hd(m, Z0, h2, { decision: 'release', reason: RD }, { cookie }),
    ];
    for (const res of answers) expect(res.status, res.text).toBe(200);
  });

  it('TC-R1-36-09 (c) each function of the master data and of the holds is proved', () => {
    log.expectAreaProved();
  });
});
