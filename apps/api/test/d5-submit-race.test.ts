// R1-61 rule D5: a profile save and the final submit at the same time (delivery §3). The submit
// reads the profile 1 time: it sees the profile before the save (409 profile_incomplete) or after
// it (accepted, with the new marital status in the snapshot). No answer is 500.
import { describe, expect, it } from 'vitest';
import type { Row } from './account-world.js';
import { DBW, PIN, completeDraft, legacyAccount } from './legacy-fields-world.js';
import {
  B0,
  T1,
  applicationOf,
  digestOf,
  setClock,
  submit,
  useSubmitWorld,
} from './submit-world.js';

const world = useSubmitWorld();

const RUNS = 20;

describe('R1-61 D5: profile save and submit at the same time', () => {
  it('TC-R1-61-62 profile save and submit at the same time', async () => {
    const w = world();
    setClock(w, T1);
    const c = await w.c();
    const seen: string[] = [];
    for (let run = 0; run < RUNS; run += 1) {
      // A new account for each run (the reset): FULL with no marital status (version 5).
      const a = await completeDraft(
        await legacyAccount(w, c, { maritalStatus: null, husbandName: null }),
      );
      // The digest of the checklist values after the save: the save changes no value of a box.
      const digest = await digestOf(c, a.cookie, DBW);
      const [saved, sub] = await Promise.all([
        w.put('personal', a.cookie, { version: 5, ...PIN, maritalStatus: 'married' }),
        submit(c, a.cookie, DBW, { ...B0(a.version), checklistDigest: digest }),
      ]);
      expect(saved.status, saved.text).toBe(200);
      expect([200, 409], sub.text).toContain(sub.status);
      if (sub.status === 409) {
        expect(['profile_incomplete', 'profile_changed']).toContain(
          (sub.body as { error: string }).error,
        );
        seen.push((sub.body as { error: string }).error);
      } else {
        seen.push('accepted');
        const row = await applicationOf(w, DBW, a.id);
        const snapshot = row?.profile_snapshot as { personal: Row };
        expect(snapshot.personal.maritalStatus).toBe('married');
      }
    }
    expect(seen).toHaveLength(RUNS);
  }, 600_000);
});
