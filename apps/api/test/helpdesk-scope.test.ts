// The drive scope of the helpdesk (R1-25, design §10, owner Q4, planner decision P2): a prb_user
// sees only the candidates and the applications of the drives of its grants helpdesk.search. A
// candidate of another drive has the answer of no candidate, and a link of another drive is 403.
import { describe, expect, it } from 'vitest';
import { G, L, S, useHelpdeskWorld } from './helpdesk-world.js';
import { expectError } from './staff-world.js';

const world = useHelpdeskWorld();

const EMPTY = (kind: string) => ({ kind, items: [], more: false });

describe('the drive scope of the helpdesk', () => {
  it('TC-R1-25-20 PU1 (kpsi26) does not find, read or open the data of wbpc26', async () => {
    const w = world();
    const ids = await w.hw();
    await w.files(ids);
    const { m, cookie } = await w.signedIn('PU1');

    const a = await S(m, cookie, { kind: 'mobile', value: '9830000002' });
    expect(a.status, a.text).toBe(200);
    expect(a.body).toStrictEqual(EMPTY('mobile'));
    const b = await S(m, cookie, { kind: 'application_no', value: 'WC26000007' });
    expect(b.status, b.text).toBe(200);
    expect(b.body).toStrictEqual(EMPTY('application_no'));

    const c = await G(m, cookie, ids.H2);
    expectError(c, 404, 'candidate_not_found');
    const random = await G(m, cookie, '11111111-1111-4111-8111-111111111111');
    expectError(random, 404, 'candidate_not_found');
    const withoutId = (body: unknown) => ({ ...(body as object), requestId: null });
    expect(withoutId(c.body)).toStrictEqual(withoutId(random.body));

    const d = await G(m, cookie, ids.H1);
    expect(d.status, d.text).toBe(200);
    const applications = (d.body as { applications: { driveCode: string }[] }).applications;
    expect(applications.map((item) => item.driveCode)).toEqual(['kpsi26']);
    expect(d.text).not.toContain('wbpc26');

    const e = await S(m, cookie, { kind: 'mobile', value: '9876500014' });
    expect(e.status, e.text).toBe(200);
    expect(e.body).toStrictEqual(EMPTY('mobile'));

    expectError(await L(m, cookie, ids.H1, 'wbpc26', 'photo'), 403, 'forbidden');

    const g = await S(m, cookie, { kind: 'mobile', value: '9876543210' });
    expect(g.status, g.text).toBe(200);
    const items = (g.body as { items: Record<string, unknown>[] }).items;
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({
      candidateId: ids.H1,
      applications: 1,
      lastActivityAt: '2026-12-15T10:00:00.000Z',
    });
  });

  it('TC-R1-25-21 PU6 (wbpc26) sees only the draft of H1 in wbpc26 and no file of kpsi26', async () => {
    const w = world();
    const ids = await w.hw();
    await w.files(ids);
    const { m, cookie } = await w.signedIn('PU6');

    const a = await S(m, cookie, { kind: 'mobile', value: '9876543210' });
    expect(a.status, a.text).toBe(200);
    const items = (a.body as { items: Record<string, unknown>[] }).items;
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({
      candidateId: ids.H1,
      applications: 1,
      lastActivityAt: '2026-12-16T08:00:00.000Z',
    });

    const b = await G(m, cookie, ids.H1);
    expect(b.status, b.text).toBe(200);
    expect((b.body as { applications: unknown }).applications).toStrictEqual([
      {
        driveCode: 'wbpc26',
        applicationNo: null,
        applicationState: 'draft',
        paymentState: null,
        changedAt: '2026-12-16T08:00:00.000Z',
        files: [],
      },
    ]);

    expectError(await L(m, cookie, ids.H1, 'kpsi26', 'photo'), 403, 'forbidden');
    expectError(await L(m, cookie, ids.H1, 'wbpc26', 'photo'), 404, 'file_not_found');
    expect((await w.helpdeskEvents()).map((row) => row.action)).toEqual([
      'helpdesk.search',
      'helpdesk.candidate_read',
    ]);
  });
});
