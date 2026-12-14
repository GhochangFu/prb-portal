// The seat matrix in the version answer of the admin group (R1-11, design §8.5, lead answer Q4):
// `GET /admin/v1/drives/:driveCode/versions/:version` gives the key `seatMatrix` (the full matrix
// and the totals, or null). No new route, no new audit action: the read still writes 1 audit event
// drive_config.version_read, the guard is the guard of R1-29, and a configuration with a seat
// matrix follows the 2-person publish of R1-29.
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { DEFAULT_DRIVES_ROOT } from '@prb/drive-config';
import {
  SM1_VIEW,
  postsOnlyEdit,
  seatMatrixEdit,
  type JsonObject,
} from '@prb/drive-config/test-support';
import { describe, expect, it } from 'vitest';
import { compareOf, usePublishWorld, versionOf, type PublishWorld } from './publish-world.js';
import { IPA, expectActor, expectError, type Row } from './staff-world.js';

const world = usePublishWorld();

const SEAT_DRIVE = 'kp_si_2023';

// H: G1, and kp_si_2023 version 2 = SM2 recorded (decision P9).
async function h(w: PublishWorld): Promise<void> {
  await w.g1();
  await w.recordEdited(SEAT_DRIVE, 2, seatMatrixEdit);
}

// The last audit event with the action.
async function lastEvent(w: PublishWorld, action: string): Promise<Row> {
  const events = await w.auditEvents(action);
  const event = events[events.length - 1];
  if (event === undefined) throw new Error(`no event ${action}`);
  return event;
}

describe('the seat matrix in the version answer', () => {
  it('TC-R1-11-36 the answer of a version with a seat matrix has the full matrix', async () => {
    const w = world();
    await h(w);
    const first = await w.send('SA1', 'get', versionOf(SEAT_DRIVE, 1));
    expect(first.status, first.text).toBe(200);
    const firstEvent = await lastEvent(w, 'drive_config.version_read');

    const before = await w.auditCounts();
    const res = await w.send('SA1', 'get', versionOf(SEAT_DRIVE, 2));
    expect(res.status, res.text).toBe(200);
    expect(res.headers['cache-control']).toBe('no-store');
    const body = res.body as Record<string, unknown>;
    expect(Object.keys(body).sort()).toStrictEqual(Object.keys(first.body as object).sort());
    expect(Object.keys(body)).toContain('seatMatrix');
    expect(body.seatMatrix).toStrictEqual(SM1_VIEW);
    // Review Focus line 4: UTF-8 in the answer, not an escaped form.
    expect(res.text).toContain('সাব-ইন্সপেক্টর');
    expect(res.text).not.toContain('\\u09');

    const after = await w.auditCounts();
    expect(after.event - before.event).toBe(1);
    expect(after.change - before.change).toBe(0);
    const event = await lastEvent(w, 'drive_config.version_read');
    expect(event).toMatchObject({ object_type: 'drive_config', object_id: 'kp_si_2023/2' });
    expectActor(event, w.account('SA1').account, IPA, res);
    expect(Object.keys(event)).toStrictEqual(Object.keys(firstEvent));
    const text = JSON.stringify(event);
    for (const word of ['seats', 'seatMatrix', 'Sub-Inspector']) {
      expect(text, word).not.toContain(word);
    }
  });

  it('TC-R1-11-37 a version without a seat matrix has the key seatMatrix with null', async () => {
    const w = world();
    await h(w);
    await w.recordEdited(SEAT_DRIVE, 3, postsOnlyEdit);
    for (const [code, version] of [
      [SEAT_DRIVE, 1],
      [SEAT_DRIVE, 3],
      ['kp_cons_2024', 1],
    ] as const) {
      const res = await w.send('SA1', 'get', versionOf(code, version));
      expect(res.status, `${code} ${String(version)} ${res.text}`).toBe(200);
      const body = res.body as Record<string, unknown>;
      expect(Object.hasOwn(body, 'seatMatrix'), `${code} ${String(version)}`).toBe(true);
      expect(body.seatMatrix, `${code} ${String(version)}`).toBeNull();
    }
  });

  it('TC-R1-11-38 a caller without config.read gets no seat data and writes no audit row', async () => {
    const w = world();
    await h(w);
    await w.cookie('PU1');
    await w.cookie('PA1');
    const before = await w.auditCounts();

    // (a) No cookie. (b) PU1 has no config.read.
    const refused: [Awaited<ReturnType<PublishWorld['send']>>, number, string][] = [
      [await w.send(null, 'get', versionOf(SEAT_DRIVE, 2)), 401, 'unauthorized'],
      [await w.send('PU1', 'get', versionOf(SEAT_DRIVE, 2)), 403, 'forbidden'],
    ];
    for (const [res, status, error] of refused) {
      expectError(res, status, error);
      for (const word of ['seatMatrix', 'Sub-Inspector', 'সাব']) {
        expect(res.text, word).not.toContain(word);
      }
    }
    expect(await w.auditCounts()).toStrictEqual(before);

    // (c) PA1 has config.read (built in).
    const res = await w.send('PA1', 'get', versionOf(SEAT_DRIVE, 2));
    expect(res.status, res.text).toBe(200);
    expect((res.body as { seatMatrix: unknown }).seatMatrix).toStrictEqual(SM1_VIEW);
    const after = await w.auditCounts();
    expect(after.event - before.event).toBe(1);
    const event = await lastEvent(w, 'drive_config.version_read');
    expect(event).toMatchObject({ object_type: 'drive_config', object_id: 'kp_si_2023/2' });
    expectActor(event, w.account('PA1').account, IPA, res);
  });

  it('TC-R1-11-39 a stored text that the loader refuses gives seatMatrix null and no detail', async () => {
    const w = world();
    await h(w);
    const config = JSON.parse(
      await readFile(join(DEFAULT_DRIVES_ROOT, SEAT_DRIVE, 'v1.json'), 'utf8'),
    ) as JsonObject;
    config.version = 4;
    (config.rules as JsonObject).version = 'kp_si_2023.v4';
    seatMatrixEdit(config);
    const posts = (config.seatMatrix as { posts: { vertical: Record<string, JsonObject> }[] })
      .posts;
    const ur = posts[0]?.vertical.UR;
    if (ur === undefined) throw new Error('no si cell UR');
    ur.seats = 41;
    await w.putVersion(SEAT_DRIVE, 4, config);

    await w.cookie('SA1');
    const before = await w.auditCounts();
    const res = await w.send('SA1', 'get', versionOf(SEAT_DRIVE, 4));
    expect(res.status, res.text).toBe(200);
    const body = res.body as { labels: unknown; seatMatrix: unknown };
    expect(body.labels).toStrictEqual({ fields: {}, documents: {} });
    expect(body.seatMatrix).toBeNull();
    for (const word of ['seat_total_mismatch', 'select ', 'Error', '   at']) {
      expect(res.text, word).not.toContain(word);
    }
    const after = await w.auditCounts();
    expect(after.event - before.event).toBe(1);
    const event = await lastEvent(w, 'drive_config.version_read');
    expect(event).toMatchObject({ object_type: 'drive_config', object_id: 'kp_si_2023/4' });
  });

  it('TC-R1-11-40 a version with a seat matrix follows the 2-person publish and the compare', async () => {
    const w = world();
    await h(w);
    const path = versionOf(SEAT_DRIVE, 2);

    const prepared = await w.send('SA1', 'post', `${path}/prepare`, { body: {} });
    expect(prepared.status, prepared.text).toBe(200);
    expect((prepared.body as { state: string }).state).toBe('prepared');

    const before = await w.snapshot();
    const contentHash = await w.hashOf(SEAT_DRIVE, 2);
    const own = await w.send('SA1', 'post', `${path}/approve`, { body: { contentHash } });
    expectError(own, 403, 'approver_is_preparer');
    await w.nothingChanged(before);

    const approved = await w.send('SA2', 'post', `${path}/approve`, { body: { contentHash } });
    expect(approved.status, approved.text).toBe(200);
    expect((approved.body as { state: string }).state).toBe('approved');

    const published = await w.send('SA1', 'post', `${path}/publish`, { body: {} });
    expect(published.status, published.text).toBe(200);
    expect((published.body as { state: string }).state).toBe('awaiting_recheck');

    for (const action of [
      'drive_config.prepared',
      'drive_config.approved',
      'drive_config.published',
    ]) {
      const events = (await w.auditEvents(action)).filter(
        (event) => event.object_id === 'kp_si_2023/2',
      );
      expect(events, action).toHaveLength(1);
    }

    const compareBefore = await w.auditEvents('drive_config.compared');
    const res = await w.send('SA1', 'get', compareOf(SEAT_DRIVE, 'from=1&to=2'));
    expect(res.status, res.text).toBe(200);
    const sections = (res.body as { sections: Record<string, Row[]> }).sections;
    expect(sections.other).toHaveLength(2);
    expect(sections.other).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ path: 'posts', item: 'posts', change: 'added' }),
        expect.objectContaining({ path: 'seatMatrix', item: 'seatMatrix', change: 'added' }),
      ]),
    );
    for (const name of ['dates', 'eligibility', 'form', 'fees']) {
      expect(sections[name], name).toStrictEqual([]);
    }
    expect(await w.auditEvents('drive_config.compared')).toHaveLength(compareBefore.length + 1);
  });
});
