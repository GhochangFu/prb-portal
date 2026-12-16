// The log lines and the spans of the zero-fee submit (R1-69, planner decision P8): no value of
// the candidate, and no fee, no payment state and no category (on a mixed drive the payment state
// tells the fee class of the category).
import { describe, expect, it } from 'vitest';
import { logTexts } from './files-world.js';
import { B0, T1, draftD4, setClock, submit, useSubmitWorld } from './submit-world.js';
import { PS, Z0, ZM, draftOn, feeDrive } from './zero-fee-world.js';

const world = useSubmitWorld();

const DBW = 'wbp_cons_2024';
const KEYS = ['category', 'caste', 'fee', 'paymentState', 'payment_state'];
const VALUES = ['SC', 'UR', 'C', 'G'];

// Each key and each string value of a JSON value, at any depth.
function walk(value: unknown, keys: string[], strings: string[]): void {
  if (Array.isArray(value)) {
    value.forEach((entry) => {
      walk(entry, keys, strings);
    });
  } else if (typeof value === 'object' && value !== null) {
    for (const [key, entry] of Object.entries(value)) {
      keys.push(key);
      walk(entry, keys, strings);
    }
  } else if (typeof value === 'string') {
    strings.push(value);
  }
}

describe('the logs of the zero-fee submit', () => {
  it('TC-R1-69-35 no candidate value in an API log', async () => {
    const w = world();
    setClock(w, T1);
    await feeDrive(w, Z0);
    await feeDrive(w, ZM);
    const [c, d] = [await w.c(), await w.c()];
    const mobiles: string[] = [];

    // TC-R1-69-07.
    const z = await draftOn(w, c, Z0);
    mobiles.push(z.mobile);
    expect((await submit(c, z.cookie, Z0, B0(z.version))).status).toBe(200);
    // TC-R1-69-09: P1 and PS on the mixed drive.
    const m1 = await draftOn(w, c, ZM);
    mobiles.push(m1.mobile);
    expect((await submit(c, m1.cookie, ZM, B0(m1.version))).status).toBe(200);
    const ms = await draftOn(w, c, ZM, PS, 'RINA SARDAR');
    mobiles.push(ms.mobile);
    expect((await submit(c, ms.cookie, ZM, B0(ms.version))).status).toBe(200);
    // 1 pair of TC-R1-69-19.
    const pair = await draftOn(w, c, Z0);
    mobiles.push(pair.mobile);
    const answers = await Promise.all([
      submit(c, pair.cookie, Z0, B0(pair.version)),
      submit(d, pair.cookie, Z0, B0(pair.version)),
    ]);
    for (const res of answers) expect(res.status, res.text).toBe(200);
    // The 3 refusals of TC-R1-69-21.
    const f = await draftD4(w, c);
    mobiles.push(f.mobile);
    const refusals = [
      await submit(c, f.cookie, DBW, { ...B0(f.version), paymentState: 'not_required' }),
      await submit(c, f.cookie, DBW, { ...B0(f.version), fee: 0 }),
      await submit(c, undefined, DBW, B0(f.version)),
    ];
    expect(refusals.map((res) => res.status)).toEqual([400, 400, 401]);

    const { lines, spans } = logTexts();
    const forbidden = ['ANANYA', 'RINA SARDAR', '1995-06-15', 'Kolkata', ...mobiles];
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
    const events: Record<string, unknown>[] = [];
    lines.forEach((line, index) => {
      const parsed = JSON.parse(line) as Record<string, unknown>;
      events.push(parsed);
      const keys: string[] = [];
      const strings: string[] = [];
      walk(parsed, keys, strings);
      for (const key of KEYS) expect(keys, `line ${String(index)}`).not.toContain(key);
      for (const value of VALUES) expect(strings, `line ${String(index)}`).not.toContain(value);
    });
    expect(events.some((line) => line.event === 'application_submitted')).toBe(true);
    expect(events.some((line) => line.event === 'application_submit_repeated')).toBe(true);
  });
});
