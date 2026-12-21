// R1-87: a move of the permanent address and the final submit at the same time (delivery §3).
// The submit reads the profile 1 time: the area value of the stored row is the value of the
// stored snapshot. No answer is 500.
import { describe, expect, it } from 'vitest';
import type { Row } from './account-world.js';
import {
  ADDR_HILL,
  ADDR_PLAIN,
  EFR,
  areaCand,
  efrBody,
  efrDrive,
  fillEfr,
  moveAddress,
  seedAreaMasters,
} from './area-world.js';
import { T1, applicationOf, setClock, submit, useSubmitWorld } from './submit-world.js';

const world = useSubmitWorld();

const RUNS = 20;
const HILL_CODES = ['55', '56', '58', '68'];

describe('R1-87 an address move and the submit at the same time', () => {
  it('TC-R1-87-64 the area value of the row is the value of its snapshot', async () => {
    const w = world();
    setClock(w, T1);
    await seedAreaMasters(w);
    await efrDrive(w);
    const c = await w.c();
    const seen: string[] = [];
    for (let run = 0; run < RUNS; run += 1) {
      const hill = await areaCand(w, c, ADDR_HILL);
      const { version } = await fillEfr(c, hill, false);
      const sent = await efrBody(c, hill.cookie, version);
      const [moved, sub] = await Promise.all([
        moveAddress(w, hill, ADDR_PLAIN),
        submit(c, hill.cookie, EFR, sent),
      ]);
      expect(moved.status, moved.text).toBe(200);
      expect([200, 409], sub.text).toContain(sub.status);
      if (sub.status === 409) {
        const error = (sub.body as { error: string }).error;
        // section_incomplete: the move came before the digest of the submit (the section personal
        // has the old area value, R1-14).
        expect(['profile_changed', 'not_eligible', 'section_incomplete']).toContain(error);
        seen.push(error);
        continue;
      }
      seen.push('accepted');
      const row = await applicationOf(w, EFR, hill.id);
      const snapshot = row?.profile_snapshot as {
        address: { permanent: { subdivision: { code: string } | null } };
      };
      const code = snapshot.address.permanent.subdivision?.code ?? '';
      const extra = row?.extra_fields as Row;
      expect(extra.hill_area).toBe(HILL_CODES.includes(code));
    }
    expect(seen).toHaveLength(RUNS);
    // The snapshot check above ran: at least 1 submit was accepted.
    expect(seen.filter((entry) => entry === 'accepted').length, seen.join(',')).toBeGreaterThan(0);
  }, 600_000);
});
