// The single OBC form of the seat matrix in the answers of the admin group (R1-89, design §8.5,
// owner decision Q3 of 2026-12-10): `GET /admin/v1/drives/:driveCode/versions/:version` gives the
// cells `UR, SC, ST, OBC, EWS`. No file of `apps/api/src` changes: the DTO uses the type
// `SeatMatrixView` of `@prb/drive-config/publish`. No new route, no new audit action: the read
// still writes 1 audit event drive_config.version_read, the guard is the guard of R1-29, and a
// single-form version follows the 2-person publish and the compare of R1-29.
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { DEFAULT_DRIVES_ROOT } from '@prb/drive-config';
import {
  SO1_VIEW,
  categoryPickListEdit,
  seatMatrixEdit,
  seatMixedObcEdit,
  seatSingleObcEdit,
  type JsonObject,
} from '@prb/drive-config/test-support';
import { describe, expect, it } from 'vitest';
import { compareOf, usePublishWorld, versionOf, type PublishWorld } from './publish-world.js';
import { IPA, expectActor, expectError, type Row } from './staff-world.js';

const world = usePublishWorld();

const SEAT_DRIVE = 'kp_si_2023';

// HO: G1, and kp_si_2023 version 2 = SO2 recorded.
async function ho(w: PublishWorld): Promise<void> {
  await w.g1();
  await w.recordEdited(SEAT_DRIVE, 2, seatSingleObcEdit);
}

// HS: H of R1-11 (version 2 = SM2), and version 3 = SO3 recorded.
async function hs(w: PublishWorld): Promise<void> {
  await w.g1();
  await w.recordEdited(SEAT_DRIVE, 2, seatMatrixEdit);
  await w.recordEdited(SEAT_DRIVE, 3, seatSingleObcEdit);
}

// The last audit event with the action.
async function lastEvent(w: PublishWorld, action: string): Promise<Row> {
  const events = await w.auditEvents(action);
  const event = events[events.length - 1];
  if (event === undefined) throw new Error(`no event ${action}`);
  return event;
}

// The committed kp_si_2023 v1 as version `version`, with the changes.
async function committedAs(
  version: number,
  ...edits: readonly ((config: JsonObject) => void)[]
): Promise<JsonObject> {
  const config = JSON.parse(
    await readFile(join(DEFAULT_DRIVES_ROOT, SEAT_DRIVE, 'v1.json'), 'utf8'),
  ) as JsonObject;
  config.version = version;
  (config.rules as JsonObject).version = `kp_si_2023.v${String(version)}`;
  for (const edit of edits) {
    edit(config);
  }
  return config;
}

describe('the single OBC form in the answers of the admin group', () => {
  it('TC-R1-89-27 the answer of a single-form version has the cells UR, SC, ST, OBC, EWS (Review Focus line 4)', async () => {
    const w = world();
    await ho(w);
    const first = await w.send('SA1', 'get', versionOf(SEAT_DRIVE, 1));
    expect(first.status, first.text).toBe(200);
    const firstEvent = await lastEvent(w, 'drive_config.version_read');

    const before = await w.auditCounts();
    const res = await w.send('SA1', 'get', versionOf(SEAT_DRIVE, 2));
    expect(res.status, res.text).toBe(200);
    expect(res.headers['cache-control']).toBe('no-store');
    const body = res.body as Record<string, unknown>;
    expect(Object.keys(body).sort()).toStrictEqual(Object.keys(first.body as object).sort());
    expect(body.seatMatrix).toStrictEqual(SO1_VIEW);
    // The key order UR, SC, ST, OBC, EWS in `cells`, `vertical` and `totals.vertical`.
    expect(JSON.stringify(body.seatMatrix)).toBe(JSON.stringify(SO1_VIEW));
    // Review Focus line 4: UTF-8 in the answer, not an escaped form.
    expect(res.text).toContain('সাব-ইন্সপেক্টর');
    expect(res.text).not.toContain('\\u09');
    expect(JSON.stringify(body.seatMatrix)).not.toContain('OBC-A');

    const after = await w.auditCounts();
    expect(after.event - before.event).toBe(1);
    expect(after.change - before.change).toBe(0);
    const event = await lastEvent(w, 'drive_config.version_read');
    expect(event).toMatchObject({ object_type: 'drive_config', object_id: 'kp_si_2023/2' });
    expectActor(event, w.account('SA1').account, IPA, res);
    expect(Object.keys(event)).toStrictEqual(Object.keys(firstEvent));
    const text = JSON.stringify(event);
    for (const word of ['seats', 'seatMatrix', 'OBC', 'Sub-Inspector']) {
      expect(text, word).not.toContain(word);
    }
  });

  it('TC-R1-89-28 a caller without config.read gets no seat data and writes no audit row', async () => {
    const w = world();
    await ho(w);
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
      for (const word of ['seatMatrix', 'OBC', 'Sub-Inspector', 'সাব']) {
        expect(res.text, word).not.toContain(word);
      }
    }
    expect(await w.auditCounts()).toStrictEqual(before);

    // (c) PA1 has config.read (built in).
    const res = await w.send('PA1', 'get', versionOf(SEAT_DRIVE, 2));
    expect(res.status, res.text).toBe(200);
    expect((res.body as { seatMatrix: unknown }).seatMatrix).toStrictEqual(SO1_VIEW);
    const after = await w.auditCounts();
    expect(after.event - before.event).toBe(1);
    const event = await lastEvent(w, 'drive_config.version_read');
    expect(event).toMatchObject({ object_type: 'drive_config', object_id: 'kp_si_2023/2' });
    expectActor(event, w.account('PA1').account, IPA, res);
  });

  it('TC-R1-89-29 a stored text that the loader refuses now gives seatMatrix null and no detail', async () => {
    const w = world();
    await ho(w);
    // Version 3: the mixed si entry of TC-R1-89-03 (a). Version 4: SO2 with the pick-list PL-AB.
    await w.putVersion(SEAT_DRIVE, 3, await committedAs(3, seatMixedObcEdit));
    await w.putVersion(
      SEAT_DRIVE,
      4,
      await committedAs(4, seatSingleObcEdit, categoryPickListEdit(['G', 'A', 'B', 'C', 'T'])),
    );

    await w.cookie('SA1');
    for (const version of [3, 4]) {
      const before = await w.auditCounts();
      const res = await w.send('SA1', 'get', versionOf(SEAT_DRIVE, version));
      expect(res.status, res.text).toBe(200);
      const body = res.body as { labels: unknown; seatMatrix: unknown };
      expect(body.labels, String(version)).toStrictEqual({ fields: {}, documents: {} });
      expect(body.seatMatrix, String(version)).toBeNull();
      for (const word of [
        'seat_obc_form_mixed',
        'seat_obc_form_mismatch',
        'select ',
        'Error',
        '   at',
      ]) {
        expect(res.text, `${String(version)} ${word}`).not.toContain(word);
      }
      const after = await w.auditCounts();
      expect(after.event - before.event, String(version)).toBe(1);
      const event = await lastEvent(w, 'drive_config.version_read');
      expect(event).toMatchObject({
        object_type: 'drive_config',
        object_id: `kp_si_2023/${String(version)}`,
      });
    }
  });

  it('TC-R1-89-30 a single-form version follows the 2-person publish', async () => {
    const w = world();
    await ho(w);
    const path = versionOf(SEAT_DRIVE, 2);
    const actions = ['drive_config.prepared', 'drive_config.approved', 'drive_config.published'];
    // The events of G1 (kp_si_2023/1 and the other drives) come before this test.
    const earlier = new Map<string, number>();
    for (const action of actions) {
      earlier.set(action, (await w.auditEvents(action)).length);
    }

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

    // Each state change writes its R1-29 audit row, and no other row of these actions.
    for (const action of actions) {
      const events = (await w.auditEvents(action)).slice(earlier.get(action) ?? 0);
      expect(
        events.map((event) => event.object_id),
        action,
      ).toStrictEqual(['kp_si_2023/2']);
    }
  });

  it('TC-R1-89-31 the compare of a split-form version and a single-form version shows the 6 changes', async () => {
    const w = world();
    await hs(w);
    const compareBefore = await w.auditEvents('drive_config.compared');
    const res = await w.send('SA1', 'get', compareOf(SEAT_DRIVE, 'from=2&to=3'));
    expect(res.status, res.text).toBe(200);
    const sections = (res.body as { sections: Record<string, Row[]> }).sections;
    expect(sections.other).toHaveLength(6);
    const si = 'seatMatrix.posts[0].vertical';
    const lsi = 'seatMatrix.posts[1].vertical';
    expect(sections.other).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ path: `${si}.OBC-A`, item: 'seat post si', change: 'removed' }),
        expect.objectContaining({ path: `${si}.OBC-B`, item: 'seat post si', change: 'removed' }),
        expect.objectContaining({ path: `${si}.OBC`, item: 'seat post si', change: 'added' }),
        expect.objectContaining({ path: `${lsi}.OBC-A`, item: 'seat post lsi', change: 'removed' }),
        expect.objectContaining({ path: `${lsi}.OBC-B`, item: 'seat post lsi', change: 'removed' }),
        expect.objectContaining({ path: `${lsi}.OBC`, item: 'seat post lsi', change: 'added' }),
      ]),
    );
    // Owner answer Q4 of #118: the single form has the pick-list G, O, C, T. So the other sections
    // show only the change of the category options and of the rules that read them.
    expect(sections.dates).toStrictEqual([]);
    const items = (name: string) => (sections[name] ?? []).map((row) => row.item);
    expect(items('eligibility')).toStrictEqual(Array<string>(3).fill('age band abo'));
    expect(items('form')).toStrictEqual(Array<string>(11).fill('field category'));
    expect(items('fees')).toStrictEqual(Array<string>(3).fill('fee row fee_full'));
    expect(await w.auditEvents('drive_config.compared')).toHaveLength(compareBefore.length + 1);
  });
});
