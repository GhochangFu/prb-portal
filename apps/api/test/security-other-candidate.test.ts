// R1-35 (docs/discovery/00-summary.md §5, points 5 and 8): the code of the edit belongs to 1
// candidate. Another candidate with a session and an application of the same drive cannot use it,
// and cannot use up its tries. The same for the verification tokens of the 2 codes.
import { describe, expect, it } from 'vitest';
import {
  B1,
  DE,
  E1,
  E3,
  E6,
  E_MID,
  account,
  applicationOf,
  editDrive,
  eov,
  expectCode,
  expectPlainError,
  moveTo,
  requestCodes,
  rowsOf,
  save,
  submittedOn,
  tokenOf,
} from './edit-world.js';
import { useSubmitWorld } from './submit-world.js';

const world = useSubmitWorld();

const CHANNELS = ['sms', 'email'] as const;
// The tries of 1 code (TC-R1-22-31).
const TRIES = 5;

describe('the code of the edit of another candidate', () => {
  it('TC-R1-35-10 candidate B cannot use the code or the tokens of candidate A; they still work for A', async () => {
    const w = world();
    await editDrive(w, DE);
    const c = await w.c();
    const a = await submittedOn(w, c, DE, E1);
    const b = await submittedOn(w, c, DE, E3);
    await moveTo(w, c, a, E_MID);
    await moveTo(w, c, b, E_MID);
    const none = await account(w, c, E6);
    const rowA = await applicationOf(w, DE, a.id);
    const rowB = await applicationOf(w, DE, b.id);
    expect(rowA?.id).not.toBe(rowB?.id);
    const codes = await requestCodes(w, c, a, DE);

    // B asked for no code, so only the code of A is there. B sends it as many times as a code has
    // tries: the tries of A do not change.
    for (const channel of CHANNELS) {
      for (let n = 0; n < TRIES; n += 1) {
        const res = await eov(c, b.cookie, DE, codes[channel], { channel });
        expectCode(res, 422, 'otp_invalid');
        expectPlainError(res);
      }
      // A candidate with no application of the drive.
      const res = await eov(c, none.cookie, DE, codes[channel], { channel });
      expectCode(res, 404, 'application_not_found');
    }

    // The codes of A still work for A.
    const proof = {
      smsToken: tokenOf(await eov(c, a.cookie, DE, codes.sms, { channel: 'sms' })),
      emailToken: tokenOf(await eov(c, a.cookie, DE, codes.email, { channel: 'email' })),
    };

    // The tokens of A do not save an edit of B, and B does not consume them.
    const stolen = await save(c, b.cookie, DE, B1(proof));
    expectCode(stolen, 422, 'verification_invalid');
    expectPlainError(stolen);
    expect(await applicationOf(w, DE, a.id)).toStrictEqual(rowA);
    expect(await applicationOf(w, DE, b.id)).toStrictEqual(rowB);
    expect(await rowsOf(w, DE, 'application_edit')).toEqual([]);

    const saved = await save(c, a.cookie, DE, B1(proof));
    expect(saved.status, saved.text).toBe(200);
    const edits = await rowsOf(w, DE, 'application_edit');
    expect(edits.map((row) => String(row.application_id))).toEqual([a.applicationId]);
    expect(await applicationOf(w, DE, b.id)).toStrictEqual(rowB);
  });
});
