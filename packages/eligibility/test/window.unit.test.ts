import { describe, expect, it } from 'vitest';
import type { DriveListItem, DriveWindow, Overall } from '../src/types.js';
import { canStartOf, orderDrives, windowOf } from '../src/window.js';

describe('TC-R1-13-33 canStart', () => {
  it('TC-R1-13-33 canStart is true only for an open drive that is eligible or unknown', () => {
    const windows: DriveWindow[] = ['open', 'upcoming'];
    const overalls: Overall[] = ['eligible', 'unknown', 'not_eligible', 'profile_incomplete'];
    const allowed: string[] = [];
    for (const window of windows) {
      for (const overall of overalls) {
        if (canStartOf(window, overall)) allowed.push(`${window} ${overall}`);
      }
    }
    expect(allowed).toStrictEqual(['open eligible', 'open unknown']);
  });
});

describe('the window (support tests)', () => {
  const facts = {
    opensAtInstant: '2024-03-09T00:30:01.000Z',
    closesAtInstant: '2024-04-07T18:29:59.000Z',
  };

  it('gives upcoming, open and closed at the limits', () => {
    expect(windowOf(facts, new Date('2024-03-09T00:30:00.999Z'))).toBe('upcoming');
    expect(windowOf(facts, new Date('2024-03-09T00:30:01.000Z'))).toBe('open');
    expect(windowOf(facts, new Date('2024-04-07T18:29:59.999Z'))).toBe('open');
    expect(windowOf(facts, new Date('2024-04-07T18:30:00.000Z'))).toBe('closed');
  });

  it('orders the open drives first, then by closesAt, then by driveCode', () => {
    function item(driveCode: string, window: DriveWindow, closesAt: string): DriveListItem {
      return {
        driveCode,
        version: 1,
        names: { en: driveCode, bn: driveCode },
        advertisementNo: 'X',
        opensAt: '2024-03-01T00:00:01+05:30',
        closesAt,
        window,
        eligibility: { overall: 'eligible', missingSections: [], rules: [] },
        fee: null,
        canStart: window === 'open',
        categoryLabel: null,
      };
    }
    const items = [
      item('u_late', 'upcoming', '2024-05-01T23:59:59+05:30'),
      item('o_late', 'open', '2024-04-07T23:59:59+05:30'),
      item('u_early', 'upcoming', '2024-04-20T23:59:59+05:30'),
      item('o_b', 'open', '2024-04-05T23:59:59+05:30'),
      item('o_a', 'open', '2024-04-05T23:59:59+05:30'),
    ];
    const ordered = orderDrives(items);
    expect(ordered.map((entry) => entry.driveCode)).toStrictEqual([
      'o_a',
      'o_b',
      'o_late',
      'u_early',
      'u_late',
    ]);
    expect(items[0]?.driveCode).toBe('u_late');
  });
});
