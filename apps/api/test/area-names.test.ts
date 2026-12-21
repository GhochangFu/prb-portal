// R1-87: the drive list and the draft view show a rule on an area field with the master names of
// prb_central (planner decisions P8 and P9), never with the codes.
import type { DraftView } from '@prb/application';
import { describe, expect, it } from 'vitest';
import { eventsOf, records } from './account-world.js';
import { ADDR_PLAIN, EFR, areaCand, efrDrive, seedAreaMasters } from './area-world.js';
import { itemOf, list, ruleOf } from './drive-list-world.js';
import type { ProfileWorld } from './profile-world.js';
import { T1, setClock, start, useSubmitWorld } from './submit-world.js';

const world = useSubmitWorld();

const TEXT_EN =
  'If Permanent address is not in the subdivision Darjeeling or Kurseong Sub-Division or ' +
  'Kalimpong Sub-Division or Mirik, then Can read and write Bengali is Yes';
const NAMES_BN = 'দার্জিলিং বা Kurseong Sub-Division বা কালিম্পং বা Mirik';
const HILL_CODES = /\b(55|56|58|68)\b/;
/** The keys of the logger in each line (pino, the API group and the trace). */
const LOGGER_KEYS = [
  'level',
  'time',
  'pid',
  'hostname',
  'group',
  'msg',
  'trace_id',
  'span_id',
  'trace_flags',
];

async function setup(edit?: (config: Record<string, unknown>) => void): Promise<ProfileWorld> {
  const w = world();
  setClock(w, T1);
  await seedAreaMasters(w);
  await efrDrive(w, edit);
  return w;
}

describe('R1-87 the rule on an area field names the master places', () => {
  it('TC-R1-87-52 the drive list shows the subdivision names of prb_central, not the codes', async () => {
    const w = await setup();
    const c = await w.c();
    const plain = await areaCand(w, c, ADDR_PLAIN);
    const res = await list(c, plain.cookie);
    expect(res.status, res.text).toBe(200);
    const item = itemOf(res, EFR);
    const rule = ruleOf(item, 'bengali_required');
    expect(rule.outcome).toBe('unknown');
    expect(rule.reason).toBe('depends_on_form');
    expect(rule.text.en).toBe(TEXT_EN);
    expect(rule.text.bn).toContain(NAMES_BN);
    expect(rule.text.en).not.toMatch(HILL_CODES);
    expect(rule.text.bn).not.toMatch(HILL_CODES);
    expect(item.canStart).toBe(true);
    expect(eventsOf(c, 'drive_rule_text_missing')).toStrictEqual([]);
  });

  it('R1-87 P9 the draft view has the rule text with the names', async () => {
    const w = await setup();
    const c = await w.c();
    const plain = await areaCand(w, c, ADDR_PLAIN);
    const res = await start(c, plain.cookie, EFR);
    expect(res.status, res.text).toBe(201);
    const view = res.body as DraftView;
    const rule = view.eligibility.rules.find((entry) => entry.ruleId === 'bengali_required');
    expect(rule?.text.en).toBe(TEXT_EN);
    expect(rule?.text.bn).toContain(NAMES_BN);
    expect(eventsOf(c, 'drive_rule_text_missing')).toStrictEqual([]);
  });

  it('R1-87 P9 a master name that is missing gives the generic text', async () => {
    // seedVersion does not check the codes: the version has a code with no master row.
    const w = await setup((config) => {
      const rules = config.rules as { profileAreas: { subdivisions: string[] }[] };
      const [area] = rules.profileAreas;
      if (area === undefined) throw new Error('no area');
      area.subdivisions = ['55', '999'];
    });
    const c = await w.c();
    const plain = await areaCand(w, c, ADDR_PLAIN);
    const res = await list(c, plain.cookie);
    expect(res.status, res.text).toBe(200);
    const rule = ruleOf(itemOf(res, EFR), 'bengali_required');
    expect(rule.text).toStrictEqual({
      en: 'A rule of this advertisement',
      bn: 'এই বিজ্ঞপ্তির একটি শর্ত',
    });
    const missing = eventsOf(c, 'drive_rule_text_missing');
    expect(missing).toHaveLength(1);
    const line = missing[0] ?? {};
    expect(line).toMatchObject({
      driveCode: EFR,
      ruleId: 'bengali_required',
      requestId: res.headers['x-request-id'],
    });
    const own = ['event', 'driveCode', 'ruleId', 'requestId'];
    const standard = Object.keys(line).filter((key) => !own.includes(key));
    for (const key of standard) {
      expect(LOGGER_KEYS).toContain(key);
    }
    for (const record of records(c)) {
      const text = JSON.stringify(record);
      expect(text).not.toMatch(/"999"/);
      expect(text).not.toMatch(/"55"/);
    }
  });
});
