// The log lines and the spans of the final submit (R1-16): no value of the candidate, no file key
// and no signed link; the events and the codes only.
import { F1 } from '@prb/files/test-support';
import { driveDb } from '@prb/test-world';
import { describe, expect, it } from 'vitest';
import { expectNoFileSecret, logTexts } from './files-world.js';
import {
  B0,
  D4_SECTIONS,
  P1,
  SIGNATURE,
  T1,
  cand,
  draftD4,
  fillDraft,
  removeAddress,
  setClock,
  submit,
  useSubmitWorld,
  withFailingAudit,
} from './submit-world.js';

const world = useSubmitWorld();

const DBW = 'wbp_cons_2024';

describe('the logs of the final submit', () => {
  it('TC-R1-16-61 no candidate value in an API log', async () => {
    const w = world();
    setClock(w, T1);
    const c = await w.c();
    const mobiles: string[] = [];

    // A normal submit.
    const a = await draftD4(w, c);
    mobiles.push(a.mobile);
    expect((await submit(c, a.cookie, DBW, B0(a.version))).status).toBe(200);
    // A refusal section_incomplete (education not saved).
    const made = await cand(w, c, P1);
    mobiles.push(made.mobile);
    const b = await fillDraft(
      c,
      made,
      DBW,
      D4_SECTIONS.filter(([id]) => id !== 'education'),
      [
        ['photo', F1],
        ['signature', SIGNATURE],
      ],
    );
    expect((await submit(c, b.cookie, DBW, B0(b.version))).status).toBe(409);
    // The place of 51 A.
    const d = await draftD4(w, c);
    mobiles.push(d.mobile);
    const long = await submit(c, d.cookie, DBW, { ...B0(d.version), place: 'A'.repeat(51) });
    expect(long.status).toBe(422);
    // The refusal profile_incomplete.
    const restore = await removeAddress(w, d.id);
    expect((await submit(c, d.cookie, DBW, B0(d.version))).status).toBe(409);
    await restore();
    // The first request of TC-R1-16-39.
    const failed = await withFailingAudit(w, DBW, () => submit(c, d.cookie, DBW, B0(d.version)));
    expect(failed.status).toBe(500);
    // TC-R1-16-47 (a).
    await w.pg.guardOff(driveDb(DBW), async (client) => {
      await client.query(
        'update public.application_draft set upload_declarations = $2::jsonb where candidate_id = $1',
        [
          d.id,
          JSON.stringify(
            ['photo', 'signature'].map((slot) => ({
              slot,
              textKey: `upload.declaration.${slot}`,
              textVersion: 1,
              language: 'en',
              tickedAt: '2024-03-10T06:20:00.000Z',
            })),
          ),
        ],
      );
    });
    expect((await submit(c, d.cookie, DBW, B0(d.version))).status).toBe(200);

    const { lines, spans } = logTexts();
    const forbidden = [
      'ANANYA',
      '1995-06-15',
      ...mobiles,
      'Kolkata',
      'A'.repeat(51),
      'SUBRATA MONDAL',
      'upload.declaration.photo',
      'criminal investigation',
      'X-Amz-Signature',
      'sig=',
    ];
    for (const [where, texts] of [
      ['log line', lines],
      ['span', spans],
    ] as const) {
      texts.forEach((text, index) => {
        for (const value of forbidden) {
          expect(text.includes(value), `${where} ${String(index)} has ${value}`).toBe(false);
        }
      });
    }
    expectNoFileSecret(lines, spans);
    const events = lines.map((line) => JSON.parse(line) as Record<string, unknown>);
    expect(events.some((line) => line.event === 'application_submitted')).toBe(true);
    const refused = events.filter((line) => line.event === 'application_submit_refused');
    expect(refused.map((line) => line.code)).toEqual(
      expect.arrayContaining(['section_incomplete', 'place_too_long', 'profile_incomplete']),
    );
    expect(events.some((line) => line.event === 'application_draft_failed')).toBe(true);
  });
});
