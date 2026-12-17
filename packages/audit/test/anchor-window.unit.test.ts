// R1-43: the window of the windowed chain check (decision D9 of the item plan). The anchor days
// are the IST day of the read time and the W days before it (W + 1 day prefixes); the start day
// is the day before the first anchor day (its daily summary gives the start point).
import { describe, expect, it } from 'vitest';
import { MAX_WINDOW_DAYS, anchorWindow } from '../src/index.js';

// The days from `from` to `to` (both included), as 'YYYY-MM-DD'.
function daysFrom(from: string, to: string): string[] {
  const days: string[] = [];
  for (let at = Date.parse(`${from}T00:00:00Z`); at <= Date.parse(`${to}T00:00:00Z`); ) {
    days.push(new Date(at).toISOString().slice(0, 10));
    at += 24 * 60 * 60 * 1000;
  }
  return days;
}

function prefixOf(day: string): string {
  return `audit-anchor/${day.replaceAll('-', '/')}/`;
}

describe('anchor window', () => {
  it('TC-R1-43-01 the window has W + 1 anchor day prefixes and 1 start day', () => {
    const cases: [string, string, number, string, string, string][] = [
      ['(a)', '2026-12-17T10:30:00+05:30', 7, '2026-12-10', '2026-12-17', '2026-12-09'],
      ['(b)', '2026-12-16T23:59:59.999+05:30', 7, '2026-12-09', '2026-12-16', '2026-12-08'],
      ['(c)', '2026-12-17T00:00:00.000+05:30', 7, '2026-12-10', '2026-12-17', '2026-12-09'],
      ['(d)', '2027-01-03T10:00:00+05:30', 7, '2026-12-27', '2027-01-03', '2026-12-26'],
      ['(e)', '2028-03-01T10:00:00+05:30', 366, '2027-03-01', '2028-03-01', '2027-02-28'],
      ['(f)', '2026-12-17T10:30:00+05:30', 1, '2026-12-16', '2026-12-17', '2026-12-15'],
    ];
    for (const [part, at, w, first, last, start] of cases) {
      const window = anchorWindow(new Date(at), w);
      const days = daysFrom(first, last);
      expect(days, part).toHaveLength(w + 1);
      expect(window.windowDays, part).toBe(w);
      expect(window.anchorDays, part).toEqual(days);
      expect(window.anchorPrefixes, part).toEqual(days.map(prefixOf));
      expect(window.startDay, part).toBe(start);
      expect(window.copyDays, part).toEqual([start, ...days]);
      expect(window.anchorPrefixes, part).not.toContain('audit-anchor/');
      for (const prefix of window.anchorPrefixes) {
        expect(prefix, part).toMatch(/^audit-anchor\/[0-9]{4}\/[0-9]{2}\/[0-9]{2}\/$/);
      }
    }
    expect(new Date('2026-12-17T00:00:00.000+05:30').toISOString()).toBe(
      '2026-12-16T18:30:00.000Z',
    );
    const leap = anchorWindow(new Date('2028-03-01T10:00:00+05:30'), 366);
    expect(leap.anchorPrefixes).toHaveLength(367);
    expect(leap.anchorPrefixes).toContain('audit-anchor/2028/02/29/');
    expect(leap.anchorPrefixes[0]).toBe('audit-anchor/2027/03/01/');
    expect(leap.anchorPrefixes.at(-1)).toBe('audit-anchor/2028/03/01/');
    expect(anchorWindow(new Date('2026-12-17T10:30:00+05:30'), 7).copyDays).toEqual(
      daysFrom('2026-12-09', '2026-12-17'),
    );

    expect(MAX_WINDOW_DAYS).toBe(366);
    const at = new Date('2026-12-17T10:30:00+05:30');
    for (const bad of [0, 367, 1.5, -1, Number.NaN]) {
      expect(() => anchorWindow(at, bad), String(bad)).toThrow(RangeError);
    }
  });
});
