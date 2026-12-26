// The audit acceptance test of the recorder (R1-108) (R1-36): the process that records a sent
// draft with the login prb_recorder.
import { openRecorder } from '@prb/drive-config/recorder';
import { describe, expect, it } from 'vitest';
import { useAcceptance } from './audit-acceptance-world.js';
import { d2, editor, fullFee, names, sent, useDraftWorld } from './drive-draft-world.js';

const world = useDraftWorld();
const log = useAcceptance('recorder', () => world().pg);

describe('the recorder in the audit log', () => {
  it('TC-R1-36-11 (f) a sent draft is recorded, and the log names the person who sent it', async () => {
    const w = world();
    const draft = editor(w, await d2(w));
    await draft.save(names('KP Constable 2027'));
    await draft.save(fullFee(draft.body, 16_000));
    await draft.accept();
    const { request } = await sent(w, draft.body);
    const recorder = await openRecorder(
      { databaseUrl: w.pg.recorderUrl, reservedDriveCodes: new Set() },
      { log: () => undefined },
    );
    try {
      const rows = await log.process('job recorder', async () => {
        expect(await recorder.runOnce()).toMatchObject({ kind: 'done', state: 'recorded' });
      });
      const ended = rows.events.find((event) => event.action === 'drive_config_draft.recorded');
      expect(ended).toMatchObject({
        actorId: w.account('SA1').account.id,
        requestId: request.id,
        dbUser: 'prb_recorder',
      });
    } finally {
      await recorder.close();
    }
  });

  it('TC-R1-36-11 (g) the recorder is proved', () => {
    log.expectAreaProved();
  });
});
