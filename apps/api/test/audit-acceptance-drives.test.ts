// The audit acceptance test of the drive configuration (R1-36): the versions, the publish with 2
// persons, the re-check of a corrigendum (R1-29, R1-56) and the drafts (R1-106, R1-108).
import { CODE, recheckTestApplications } from '@prb/drive-config/test-support';
import { describe, expect, it } from 'vitest';
import { useAcceptance } from './audit-acceptance-world.js';
import {
  DRAFTS,
  cancelSend,
  checkOf,
  d1,
  d2,
  discard,
  ds1,
  editor,
  fullFee,
  getDraft,
  matrixInput,
  matrixOf,
  names,
  nextVersion,
  sent,
  started,
  useDraftWorld,
} from './drive-draft-world.js';
import { DRIVES, compareOf, versionOf, versionsOf, type PublishName } from './publish-world.js';
import { exportPath } from './recheck-export-world.js';

const world = useDraftWorld();
const log = useAcceptance('drives', () => world().pg);

const REASON = 'Order 12/2026';

describe('the functions of the drive configuration in the audit log', () => {
  const get = async (path: string, name: PublishName = 'PA1'): Promise<void> => {
    const res = await world().send(name, 'get', path);
    expect(res.status, `${path} ${res.text}`).toBe(200);
  };
  const post = async (name: PublishName, path: string, body: object): Promise<void> => {
    const res = await world().send(name, 'post', path, { body });
    expect(res.status, `${path} ${res.text}`).toBe(200);
  };

  it('TC-R1-36-08 (a) the versions are read, compared, refused, withdrawn, published and checked again', async () => {
    const w = world();
    await get(DRIVES);
    await get(versionsOf(CODE));
    await get(versionOf(CODE, 1));
    await get(compareOf(CODE, 'from=1&to=2'));
    await get(`${versionOf(CODE, 1)}/files/config`);

    // A version of another drive is refused, and a version is withdrawn.
    const si = versionOf('wbp_si_2024', 1);
    await w.prepareAs('SA1', 'wbp_si_2024', 1);
    await post('SA2', `${si}/refuse`, { reason: REASON });
    await w.prepareAs('SA1', 'wbp_cons_2024', 1);
    await w.approveAs('SA2', 'wbp_cons_2024', 1);
    const withdrawn = await w.withdrawAs('SA1', 1, REASON, 'wbp_cons_2024');
    expect(withdrawn.status, withdrawn.text).toBe(200);

    // The corrigendum of kp_cons_2024: the list is refused, then made again and approved.
    await w.P(CODE, 1);
    await w.P(CODE, 2);
    const second = versionOf(CODE, 2);
    await get(`${second}/recheck`);
    await get(exportPath('not_eligible'));
    await post('PA1', `${second}/recheck/refuse`, { reason: REASON });
    await w.P(CODE, 3);
    // An application that came after the list: the approval writes its entry and its mark (R1-92).
    const [first] = recheckTestApplications();
    if (first === undefined) throw new Error('no application');
    w.fake.set(CODE, [...recheckTestApplications(), { ...first, applicationId: 'A-0010' }]);
    await post('PA1', `${versionOf(CODE, 3)}/recheck/approve`, {
      reason: REASON,
      includeLate: true,
    });
  });

  it('TC-R1-36-08 (b) a draft is started, saved, checked, sent, cancelled, moved and discarded', async () => {
    const w = world();
    const draft = editor(w, await d1(w));
    await get(DRAFTS);
    await getDraft(w, draft.id);
    await draft.save(fullFee(draft.body, 16_000));
    await draft.accept(); // reads the results first
    await get(checkOf(draft.id));
    const { request } = await sent(w, draft.body);
    const cancelled = await cancelSend(w, draft.id, request.id);
    expect(cancelled.status, cancelled.text).toBe(200);

    const seats = editor(w, await ds1(w));
    await get(matrixOf(seats.id));
    await seats.saveMatrix(matrixInput());

    const old = editor(w, await d2(w));
    await old.save(names('KP Constable 2027'));
    await w.recordEdited(CODE, 4, (config) => {
      config.advertisementNo = 'KPC/OTHER-4';
    });
    const moved = await nextVersion(w, old.id, old.body.revision);
    expect(moved.status, moved.text).toBe(200);

    const last = await started(w, { driveCode: 'kp_cons_2028' });
    const gone = await discard(w, last.id, { revision: last.revision, reason: REASON });
    expect(gone.status, gone.text).toBeLessThan(300);
  });

  it('TC-R1-36-08 (c) each function of the drive configuration is proved', () => {
    log.expectAreaProved();
  });
});
