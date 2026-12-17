// R1-61 TC-R1-61-121 (design §16, owner log rule): no log line, no span attribute and no span
// event holds a value of the profile; religion and community are plain only in audit_event and
// audit_change. The flows are the requests of TC-R1-61-37, -38, -40 (1, 3, 4), -41 (2), -42 (1),
// -44 (1), -55 and -57.
import { describe, expect, it } from 'vitest';
import { eventsOf } from '../account-world.js';
import { logTexts } from '../files-world.js';
import {
  DBW,
  OLD_ITEMS,
  PIN,
  X31,
  ADDRC,
  completeDraft,
  completeProfile,
  legacyAccount,
  profileView,
  type SubmitWorld,
} from '../legacy-fields-world.js';
import { B0, T1, digestOf, readDraft, setClock, submit, useSubmitWorld } from '../submit-world.js';
import { hit } from './hit.js';

const world = useSubmitWorld();

// The NFD form of the Bengali husband's name of TC-R1-61-41 (2) and the plain Bengali first name.
const HUSBAND_BN = 'রাহুল দাস'.normalize('NFD');
// The values that no log line and no span may hold (the strings of the test case).
const FORBIDDEN = [
  'married',
  'RAHUL DAS',
  'Rahul Das',
  'hinduism',
  'Sarna',
  'rajbansi',
  '78.25',
  'A+',
  'IN-JH',
  'রাহুল',
];
const AUDIT_ACTION = 'profile.personal_update';

async function put(
  w: SubmitWorld,
  cookie: string,
  section: 'personal' | 'address' | 'education',
  body: Record<string, unknown>,
  status: number,
): Promise<void> {
  const version = (await profileView(w, cookie)).version;
  const res = await w.put(section, cookie, { version, ...body });
  expect(res.status, `${section} ${res.text}`).toBe(status);
}

describe('R1-61 no profile value in a log line or a trace', () => {
  it('TC-R1-61-121 no profile value in a log line or a trace', async () => {
    const w = world();
    setClock(w, T1);
    const c = await w.c();

    // TC-R1-61-37, -38, -40, -41, -42, -44: the profile routes with an old profile.
    const profile = await legacyAccount(w, c, 'old');
    const { cookie } = profile;
    await put(
      w,
      cookie,
      'personal',
      { ...PIN, maritalStatus: 'married', husbandName: 'Rahul Das', religion: 'hinduism' },
      200,
    );
    await put(w, cookie, 'personal', { ...PIN, community: 'rajbansi' }, 422);
    const other = { ...PIN, maritalStatus: 'unmarried', religion: 'other' };
    await put(w, cookie, 'personal', { ...other, religionOther: 'Sarna' }, 200);
    await put(w, cookie, 'personal', { ...other, religionOther: X31 }, 422);
    await put(w, cookie, 'personal', { ...PIN, religion: 'hinduism', religionOther: 'Sarna' }, 422);
    await put(
      w,
      cookie,
      'personal',
      { ...PIN, maritalStatus: 'married', husbandName: HUSBAND_BN },
      200,
    );
    await put(w, cookie, 'address', { ...ADDRC('IN-JH') }, 422);
    await put(
      w,
      cookie,
      'education',
      {
        items: [
          { ...OLD_ITEMS[0], marks: 78.25 },
          { ...OLD_ITEMS[1], grade: 'A+' },
        ],
      },
      200,
    );

    // TC-R1-61-55 and -57: the final submit refuses an old profile, then accepts the complete one.
    const old = await completeDraft(await legacyAccount(w, c, 'old'));
    const refused = await submit(c, old.cookie, DBW, B0(old.version));
    expect(refused.status, refused.text).toBe(409);
    await completeProfile(w, old.cookie);
    expect((await readDraft(c, old.cookie, DBW)).status).toBe(200);
    const digest = await digestOf(c, old.cookie, DBW);
    const accepted = await submit(c, old.cookie, DBW, {
      ...B0(old.version),
      checklistDigest: digest,
    });
    expect(accepted.status, accepted.text).toBe(200);

    // No log line and no span holds a value of the profile.
    const { lines, spans } = logTexts();
    expect(lines.length).toBeGreaterThan(0);
    expect(spans.length).toBeGreaterThan(0);
    for (const [where, texts] of [
      ['log line', lines],
      ['span', spans],
    ] as const) {
      texts.forEach((text, index) => {
        for (const value of FORBIDDEN) {
          expect(hit(value, text), `${where} ${String(index)} has ${value}`).toBe(false);
        }
      });
    }

    // The keys of the lines of the profile and of the refused submit.
    const parsed = lines.map((text) => JSON.parse(text) as Record<string, unknown>);
    const login = parsed.find((line) => line.event === 'login_succeeded');
    if (login === undefined) throw new Error('no line login_succeeded');
    const own = new Set(['accountId', 'loginMasked', 'ip', 'requestId']);
    const base = Object.keys(login).filter((key) => !own.has(key));
    const keysOf = (line: Record<string, unknown>) => Object.keys(line).sort();
    const updated = parsed.filter((line) => line.event === 'profile_updated');
    expect(updated.length).toBeGreaterThanOrEqual(4);
    for (const line of updated) {
      expect(keysOf(line)).toStrictEqual(
        [...new Set([...base, 'event', 'accountId', 'section', 'result', 'requestId'])].sort(),
      );
    }
    const refusedLines = parsed.filter((line) => line.event === 'application_submit_refused');
    expect(refusedLines.map((line) => line.code)).toStrictEqual(['profile_incomplete']);
    for (const line of refusedLines) {
      expect(keysOf(line)).toStrictEqual(
        [...new Set([...base, 'event', 'accountId', 'driveCode', 'code', 'requestId'])].sort(),
      );
    }
    expect(eventsOf(c, 'profile_updated').length).toBe(updated.length);

    // The audit rows keep the plain values (owner answer Q8).
    const events = await w.auditEvents(AUDIT_ACTION);
    const text = JSON.stringify(events.map((event) => [event.old_value, event.new_value]));
    expect(text).toContain('married');
    expect(text).toContain('hinduism');
  });
});
