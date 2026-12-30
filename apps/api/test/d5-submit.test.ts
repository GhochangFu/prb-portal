// R1-61 rule D5 at the final submit (planner decision P9): the submit refuses with 409
// profile_incomplete while the profile has a pending section; the check comes after the start rule
// of the profile and before the checklist digest. The profile snapshot of the application has the
// new keys, and a stored snapshot without them reads with null.
import { describe, expect, it } from 'vitest';
import { parseSnapshot } from '../src/application/snapshot.js';
import type { ApiApp, Row } from './account-world.js';
import { logTexts } from './files-world.js';
import {
  DBW,
  completeDraft,
  completeProfile,
  legacyAccount,
  publishW2,
  refusedWith,
  type SubmitWorld,
} from './legacy-fields-world.js';
import {
  B0,
  NO_DIGEST,
  T1,
  applicationOf,
  countsOf,
  digestOf,
  draftRow,
  driveEvents,
  driveRows,
  readDraft,
  removeAddress,
  setClock,
  submit,
  useSubmitWorld,
} from './submit-world.js';

const world = useSubmitWorld();

async function setup(): Promise<{ w: SubmitWorld; c: ApiApp }> {
  const w = world();
  setClock(w, T1);
  return { w, c: await w.c() };
}

// The lines application_submit_refused of the apps of the test.
function refusedLines(): Record<string, unknown>[] {
  return logTexts()
    .lines.map((text) => JSON.parse(text) as Record<string, unknown>)
    .filter((line) => line.event === 'application_submit_refused');
}

describe('R1-61 D5 at the final submit', () => {
  it('TC-R1-61-55 the final submit refuses an incomplete profile', async () => {
    const { w, c } = await setup();
    const old = await completeDraft(await legacyAccount(w, c, 'old'));
    // The draft rows of summary_outbox (R1-04 draft summary) come before the submit.
    const before = await countsOf(w, DBW, old.id);
    const res = await submit(c, old.cookie, DBW, B0(old.version));
    expect(res.status, res.text).toBe(409);
    expect(res.body).toEqual({
      error: 'profile_incomplete',
      missingSections: ['personal'],
      requestId: expect.any(String) as string,
    });
    expect(await driveRows(w, DBW, 'application')).toHaveLength(0);
    // 0 application rows, 0 new summary_outbox rows, no audit row, the same draft version.
    expect(await countsOf(w, DBW, old.id)).toStrictEqual(before);
    expect(await driveEvents(w, DBW, 'application.submitted')).toHaveLength(0);
    expect((await draftRow(w, DBW, old.id))?.submitted_at).toBeNull();
    const lines = refusedLines();
    expect(lines).toHaveLength(1);
    expect(lines[0]?.code).toBe('profile_incomplete');
    const text = JSON.stringify(lines[0]);
    for (const value of ['SUBRATA', 'MONDAL', 'OBC']) expect(text).not.toContain(value);
  });

  it('TC-R1-61-56 the missing sections name each pending section', async () => {
    const { w, c } = await setup();
    const a = await completeDraft(
      await legacyAccount(w, c, { maritalStatus: null, husbandName: null }),
    );
    await refusedWith(
      w,
      a,
      () => submit(c, a.cookie, DBW, B0(a.version)),
      409,
      'profile_incomplete',
      { missingSections: ['personal'] },
    );
    const b = await completeDraft(await legacyAccount(w, c, { grade1: null }));
    // TC-R1-153-86: an examination without marks and grade does not stop the submit (R1-153).
    const digest = await digestOf(c, b.cookie, DBW);
    const sent = await submit(c, b.cookie, DBW, { ...B0(b.version), checklistDigest: digest });
    expect(sent.status, sent.text).toBe(200);
    const row = await applicationOf(w, DBW, b.id);
    const snapshot = row?.profile_snapshot as { education: Row[] };
    expect(snapshot.education.some((item) => item.marks === null && item.grade === null)).toBe(
      true,
    );
  });

  it('TC-R1-61-57 submit after the candidate completes the profile', async () => {
    const { w, c } = await setup();
    const old = await completeDraft(await legacyAccount(w, c, 'old'));
    const refused = await submit(c, old.cookie, DBW, B0(old.version));
    expect(refused.status, refused.text).toBe(409);
    await completeProfile(w, old.cookie);
    // The preview read and its digest.
    const preview = await readDraft(c, old.cookie, DBW);
    expect(preview.status, preview.text).toBe(200);
    const digest = await digestOf(c, old.cookie, DBW);
    const first = await submit(c, old.cookie, DBW, { ...B0(old.version), checklistDigest: digest });
    expect(first.status, first.text).toBe(200);
    expect((first.body as { applicationNo: string }).applicationNo).toBe('WC24000001');
    const row = await applicationOf(w, DBW, old.id);
    const snapshot = row?.profile_snapshot as { personal: Row; education: Row[] };
    expect(snapshot.personal).toMatchObject({
      maritalStatus: 'married',
      husbandName: 'RAHUL DAS',
      religion: 'hinduism',
      religionOther: null,
      community: null,
    });
    expect(snapshot.education.map((item) => [item.marks, item.grade])).toStrictEqual([
      [78.25, null],
      [null, 'A+'],
    ]);
    const counts = await countsOf(w, DBW, old.id);
    const second = await submit(c, old.cookie, DBW, {
      ...B0(old.version),
      checklistDigest: digest,
    });
    expect(second.status, second.text).toBe(200);
    expect(second.body).toStrictEqual(first.body);
    expect(await countsOf(w, DBW, old.id)).toStrictEqual(counts);
  });

  it('TC-R1-61-133 one submit refusal names the missing and the pending sections', async () => {
    const { w, c } = await setup();
    const a = await completeDraft(
      await legacyAccount(w, c, { maritalStatus: null, husbandName: null }),
    );
    // The address section removed after the start: the start rule refuses and personal is pending.
    await removeAddress(w, a.id);
    await refusedWith(
      w,
      a,
      () => submit(c, a.cookie, DBW, B0(a.version)),
      409,
      'profile_incomplete',
      { missingSections: ['personal', 'address'] },
    );
    expect(refusedLines()).toHaveLength(1);
  });

  it('TC-R1-61-58 optional values do not block the submit', async () => {
    const { w, c } = await setup();
    const a = await completeDraft(
      await legacyAccount(w, c, {
        husbandName: null,
        religion: null,
        community: null,
        marks0: null,
        grade0: 'B',
        marks1: null,
        grade1: 'A+',
      }),
    );
    const res = await submit(c, a.cookie, DBW, B0(a.version));
    expect(res.status, res.text).toBe(200);
  });

  it('TC-R1-61-59 order of the submit checks', async () => {
    const { w, c } = await setup();
    const old = await completeDraft(await legacyAccount(w, c, 'old'));
    // (a) an old checklist digest: the profile check comes first.
    await refusedWith(
      w,
      old,
      () => submit(c, old.cookie, DBW, { ...B0(old.version), checklistDigest: NO_DIGEST }),
      409,
      'profile_incomplete',
      { missingSections: ['personal', 'education'] },
    );
    // (c) an old draft version.
    await refusedWith(
      w,
      old,
      () => submit(c, old.cookie, DBW, B0(old.version - 1)),
      409,
      'draft_changed',
    );
    // (b) the clock 1 minute after closesAt.
    setClock(w, '2024-04-05T18:30:59.000Z');
    const cookie = await w.login(c, old.mobile, old.password);
    await refusedWith(
      w,
      old,
      () => submit(c, cookie, DBW, { ...B0(old.version), checklistDigest: NO_DIGEST }),
      409,
      'drive_not_open',
    );
  });

  it('TC-R1-61-61 D5 also applies to a draft on version 1', async () => {
    const { w, c } = await setup();
    const old = await completeDraft(await legacyAccount(w, c, 'old'));
    await publishW2(w);
    await refusedWith(
      w,
      old,
      () => submit(c, old.cookie, DBW, B0(old.version)),
      409,
      'profile_incomplete',
      { missingSections: ['personal', 'education'] },
    );
    await completeProfile(w, old.cookie);
    const res = await submit(c, old.cookie, DBW, B0(old.version));
    expect(res.status, res.text).toBe(200);
    expect((await applicationOf(w, DBW, old.id))?.config_version).toBe(1);
  });

  it('TC-R1-61-63 the snapshot is a copy', async () => {
    const { w, c } = await setup();
    const old = await completeDraft(await legacyAccount(w, c, 'old'));
    await completeProfile(w, old.cookie);
    const res = await submit(c, old.cookie, DBW, B0(old.version));
    expect(res.status, res.text).toBe(200);
    const profile = await w.getProfile(old.cookie);
    const version = (profile.body as { version: number }).version;
    const changed = await w.put('personal', old.cookie, {
      version,
      fatherName: 'Subrata Mondal',
      motherName: 'Mita Mondal',
      gender: 'female',
      category: 'OBC',
      maritalStatus: 'married',
      husbandName: 'Rahul Das',
      religion: 'islam',
      religionOther: null,
      community: null,
      obcCommunity: 'kurmi',
    });
    expect(changed.status, changed.text).toBe(200);
    const row = await applicationOf(w, DBW, old.id);
    expect((row?.profile_snapshot as { personal: Row }).personal.religion).toBe('hinduism');
  });

  it('R1-61 P9 an old stored snapshot reads with null', () => {
    const address = {
      state: { code: 'IN-WB', nameEn: 'West Bengal', nameBn: 'পশ্চিমবঙ্গ', active: true },
      line: '12/3 Station Road, Ushagram',
      district: null,
      districtName: 'Sample',
      subdivision: null,
      policeStation: null,
      policeStationName: 'Sample',
      postOffice: 'Ushagram',
      pinCode: '713303',
      railwayStation: 'Asansol Junction',
    };
    const stored = {
      profileVersion: 5,
      personal: {
        name: 'ANANYA MONDAL',
        dateOfBirth: '2003-08-14',
        fatherName: 'SUBRATA MONDAL',
        motherName: 'MITA MONDAL',
        gender: 'female',
        category: 'OBC',
      },
      contact: { mobile: '9876500001', email: 'a@example.test' },
      address: { permanent: address, communicationSameAsPermanent: true, communication: null },
      education: [{ level: 'madhyamik', board: 'WBBSE', year: 2019, rollNumber: null }],
      languages: [{ language: 'bengali', ability: 'read_write_speak' }],
    };
    const parsed = parseSnapshot(stored);
    expect(parsed?.personal).toStrictEqual({
      ...stored.personal,
      maritalStatus: null,
      husbandName: null,
      religion: null,
      religionOther: null,
      community: null,
      obcCommunity: null,
    });
    expect(parsed?.education).toStrictEqual([{ ...stored.education[0], marks: null, grade: null }]);
  });
});
