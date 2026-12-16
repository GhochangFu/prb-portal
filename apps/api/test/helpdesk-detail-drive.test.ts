// A drive database that does not answer (R1-25, design §17.1, planner decision P7): the detail
// gives "files": null for that drive and the files of the other drives, in less than 10 s, with no
// technical detail. The log of M has 1 line with the drive code and the request ID.
import { describe, expect, it } from 'vitest';
import { CLOSED_DRIVE, FILE_SEEDS, G, useHelpdeskWorld } from './helpdesk-world.js';

const world = useHelpdeskWorld();

describe('the helpdesk detail with a drive that does not answer', () => {
  it('TC-R1-25-41 the files of kpc26 are null, the other drive answers, the event has the 2 drives', async () => {
    const w = world();
    const ids = await w.hw();
    await w.files(ids);
    await w.closedDrive(ids);
    const { m, cookie } = await w.signedIn('SA1');
    const startedAt = Date.now();
    const res = await G(m, cookie, ids.H2);
    expect(Date.now() - startedAt).toBeLessThan(10_000);
    expect(res.status, res.text).toBe(200);
    const seed = FILE_SEEDS.FP2;
    expect((res.body as { applications: unknown }).applications).toStrictEqual([
      {
        driveCode: 'wbpc26',
        applicationNo: 'WC26000007',
        applicationState: 'submitted',
        paymentState: 'pending',
        changedAt: '2026-12-16T09:00:00.000Z',
        files: [
          {
            slot: 'photo',
            label: { en: 'Photograph', bn: 'ছবি' },
            contentType: 'image/jpeg',
            sizeBytes: seed.bytes().length,
            checkedAt: seed.checkedAt,
          },
        ],
      },
      {
        driveCode: CLOSED_DRIVE,
        applicationNo: 'KC26000001',
        applicationState: 'submitted',
        paymentState: 'pending',
        changedAt: '2026-12-16T08:00:00.000Z',
        files: null,
      },
    ]);
    for (const text of ['127.0.0.1', 'ECONNREFUSED', 'postgres', 'prb_drive_kpc26', 'port']) {
      expect(res.text.includes(text), text).toBe(false);
    }

    const requestId = res.headers['x-request-id'] as string;
    const lines = m.logs.lines.filter((line) => line.includes(CLOSED_DRIVE));
    expect(lines).toHaveLength(1);
    const line = JSON.parse(lines[0] ?? '{}') as Record<string, unknown>;
    expect(line).toMatchObject({
      event: 'helpdesk_drive_unavailable',
      driveCode: CLOSED_DRIVE,
      requestId,
    });
    const password = decodeURIComponent(new URL(w.pg.appUrl).password);
    for (const text of m.logs.lines) {
      expect(text.includes('postgres://'), 'a URL').toBe(false);
      expect(password.length > 0 && text.includes(password), 'a password').toBe(false);
    }

    const events = await w.helpdeskEvents();
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({
      action: 'helpdesk.candidate_read',
      object_id: ids.H2,
      new_value: { drives: ['wbpc26', CLOSED_DRIVE] },
    });
  });
});
