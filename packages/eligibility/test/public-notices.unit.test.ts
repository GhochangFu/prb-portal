// The notices of the home page (R1-97 D-4): made from the public facts and 1 clock value.
import { describe, expect, it } from 'vitest';
import { publicDrivesAt } from '../src/public/drive.js';
import { NEAR_DAYS, noticesOf } from '../src/public/notices.js';
import type { PublicDriveFacts, PublicNotice } from '../src/public/types.js';
import { repoDrive } from './support/drives.js';
import { C0U, C3, CE, END, LAST, d4, factsOf, tEdit, testDrive } from './support/public.js';

/** The notices of the facts at a time. */
function at(facts: readonly PublicDriveFacts[], now: string): PublicNotice[] {
  const date = new Date(now);
  return noticesOf(publicDrivesAt(facts, date), date);
}

function short(notices: readonly PublicNotice[]): string[] {
  return notices.map(
    (notice) => `${notice.type} ${notice.driveCode} ${new Date(notice.atMs).toISOString()}`,
  );
}

function ofDrive(notices: readonly PublicNotice[], code: string): PublicNotice[] {
  return notices.filter((notice) => notice.driveCode === code);
}

describe('the notices', () => {
  it('TC-R1-97-18 the notices "applications are open", newest first', () => {
    const notices = at(d4(), C3);
    // 9, 7 and 1 March 2024, India time.
    expect(short(notices)).toStrictEqual([
      'open wbp_si_2024 2024-03-09T00:30:01.000Z',
      'open wbp_cons_2024 2024-03-06T18:30:01.000Z',
      'open kp_cons_2024 2024-02-29T18:30:01.000Z',
    ]);
    expect(notices[0]).toStrictEqual({
      id: 'open-wbp_si_2024',
      type: 'open',
      driveCode: 'wbp_si_2024',
      names: repoDrive('wbp_si_2024').facts.names,
      atMs: Date.parse('2024-03-09T00:30:01.000Z'),
      closesAt: '2024-04-07T23:59:59+05:30',
    });
    // An upcoming drive gives none.
    expect(at(d4(), C0U)).toStrictEqual([]);
  });

  it('TC-R1-97-19 the notice "the last date is near"', () => {
    expect(NEAR_DAYS).toBe(7);
    const near = (now: string) =>
      ofDrive(at(d4(), now), 'kp_cons_2024').filter((notice) => notice.type === 'near');
    expect(near('2024-03-22T18:29:59.999Z')).toStrictEqual([]);
    for (const now of ['2024-03-22T18:30:00.000Z', LAST]) {
      expect(near(now), now).toStrictEqual([
        {
          id: 'near-kp_cons_2024',
          type: 'near',
          driveCode: 'kp_cons_2024',
          names: repoDrive('kp_cons_2024').facts.names,
          // 23 March 2024, 00:00 India time.
          atMs: Date.parse('2024-03-22T18:30:00.000Z'),
          closesAt: '2024-03-29T23:59:59+05:30',
        },
      ]);
    }
    expect(ofDrive(at(d4(), END), 'kp_cons_2024')).toStrictEqual([]);
  });

  it('TC-R1-97-19 (clock) an old list of drives gives no notice for a drive that is closed now', () => {
    const drives = publicDrivesAt(d4(), new Date(LAST));
    expect(ofDrive(noticesOf(drives, new Date(LAST)), 'kp_cons_2024')).toHaveLength(1);
    expect(ofDrive(noticesOf(drives, new Date(END)), 'kp_cons_2024')).toStrictEqual([]);
  });

  it('TC-R1-97-20 the notice "the edit window is open"', () => {
    const facts = [...d4(), factsOf(tEdit())];
    // 8 April 2024, 00:00 India time.
    expect(short(at(facts, CE))).toStrictEqual(['edit t_edit 2024-04-07T18:30:00.000Z']);
    expect(at(facts, '2024-04-14T18:30:00.000Z')).toStrictEqual([]);
  });

  it('TC-R1-97-22 (order) the order of the notices is fixed', () => {
    const opens = '2024-03-06T18:30:01.000Z';
    // 2 drives that open at the same time; the first one also has a new version of that time.
    const a = factsOf(testDrive('t_a'), opens);
    const b = factsOf(testDrive('t_b'));
    const expected = [`version t_a ${opens}`, `open t_b ${opens}`];
    expect(short(at([b, a], C3))).toStrictEqual(expected);
    expect(at([a, b], C3)).toStrictEqual(at([b, a], C3));
    expect(at([], C3)).toStrictEqual([]);
  });

  it('TC-R1-132-01 each drive has only its newest notice (owner decision of 2026-12-29)', () => {
    const drive = factsOf(testDrive('t_new'), '2024-03-09T06:30:00.000Z');
    expect(short(at([drive], C3))).toStrictEqual(['version t_new 2024-03-09T06:30:00.000Z']);
    // 7 days before the last date, "the last date is near" is the newest one.
    const near = at([...d4(), drive], '2024-04-02T06:30:00.000Z');
    const codes = near.map(({ driveCode }) => driveCode);
    expect(new Set(codes).size).toBe(codes.length);
    expect(ofDrive(near, 't_new').map(({ type }) => type)).toStrictEqual(['near']);
  });

  it('TC-R1-97-98 no notice has a date after now', () => {
    const drive = testDrive('t_new');
    const after = at([factsOf(drive, '2024-03-10T06:30:00.001Z')], C3);
    expect(after.map((notice) => notice.type)).toStrictEqual(['open']);
    const equal = at([factsOf(drive, C3)], C3);
    expect(short(equal)).toStrictEqual([`version t_new ${C3}`]);
    // An upcoming drive can have a new version, but no other notice.
    expect(short(at([factsOf(drive, C0U)], C0U))).toStrictEqual([`version t_new ${C0U}`]);
    // A drive in its edit window has no notice for a new version.
    expect(at([factsOf(tEdit(), C3)], CE).map((notice) => notice.type)).toStrictEqual(['edit']);
  });
});
