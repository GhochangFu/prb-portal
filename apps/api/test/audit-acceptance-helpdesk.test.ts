// The audit acceptance test of the helpdesk (R1-25) (R1-36): each search, each read of a candidate
// and each link of a file shows.
import { describe, expect, it } from 'vitest';
import { useAcceptance } from './audit-acceptance-world.js';
import { FLOW_SEARCHES, G, L, S, useHelpdeskWorld } from './helpdesk-world.js';

const world = useHelpdeskWorld();
const log = useAcceptance('helpdesk', () => world().pg);

describe('the helpdesk in the audit log', () => {
  it('TC-R1-36-09 (f) each kind of search, the page of a candidate and a file link', async () => {
    const w = world();
    const ids = await w.hw();
    await w.profiles(ids);
    await w.files(ids);
    const { m, cookie } = await w.signedIn('SA1');
    const answers = [];
    for (const search of FLOW_SEARCHES) answers.push(await S(m, cookie, search));
    answers.push(await G(m, cookie, ids.H1), await L(m, cookie, ids.H1, 'kpsi26', 'photo'));
    for (const res of answers) expect(res.status, res.text).toBe(200);
  });

  it('TC-R1-173-11 (audit) a file with no clean virus scan', async () => {
    const w = world();
    const ids = await w.hw();
    await w.files(ids);
    const { m, cookie } = await w.signedIn('SA1', await w.admin({ FILES_SCAN: 'required' }));
    const res = await L(m, cookie, ids.H1, 'kpsi26', 'photo');
    expect(res.status, res.text).toBe(409);
  });

  it('TC-R1-36-09 (g) each function of the helpdesk is proved', () => {
    log.expectAreaProved();
  });
});
