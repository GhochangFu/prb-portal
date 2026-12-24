// The texts of the home page that have a value (R1-97): the time left, the fee and the notices.
import type { PublicNotice, TimeLeft } from '@prb/eligibility';
import { daysLeft } from '@prb/ui';
import { describe, expect, it } from 'vitest';
import { feeText, noticeText, timeLeftText } from '../components/home/texts.js';
import { publicFacts } from './public-drives-fixtures.js';

describe('the texts of the home page', () => {
  it('TC-R1-97-17 the text of the time left', () => {
    const cases: [TimeLeft, string, string][] = [
      [{ unit: 'days', count: 19 }, '19 days', '১৯ দিন'],
      [{ unit: 'days', count: 1 }, '1 day', '১ দিন'],
      [{ unit: 'hours', count: 23 }, '23 hours', '২৩ ঘণ্টা'],
      [{ unit: 'hours', count: 1 }, '1 hour', '১ ঘণ্টা'],
      [{ unit: 'minutes', count: 59 }, '59 minutes', '৫৯ মিনিট'],
      [{ unit: 'minutes', count: 1 }, '1 minute', '১ মিনিট'],
      [{ unit: 'under_minute' }, 'less than 1 minute', '১ মিনিটের কম'],
    ];
    for (const [left, en, bn] of cases) {
      expect(timeLeftText('en', left)).toBe(en);
      expect(timeLeftText('bn', left)).toBe(bn);
      expect(timeLeftText('bn', left)).not.toMatch(/[A-Za-z0-9]/);
    }
    // daysLeft of @prb/ui is not changed: it rounds up, and it stops at 72 hours.
    const now = new Date('2024-04-06T06:30:00.000Z');
    const after = (hours: number): Date => new Date(now.getTime() + hours * 3_600_000);
    expect([0, 1, 24, 25, 72, 73].map((hours) => daysLeft(now, after(hours)))).toStrictEqual([
      null,
      1,
      1,
      2,
      3,
      null,
    ]);
  });

  it('TC-R1-97-29 (text) the fee text', () => {
    const free = { minPaise: 0, maxPaise: 0 };
    const one = { minPaise: 17_000, maxPaise: 17_000 };
    const range = publicFacts('kp_cons_2024').fee;
    if (range === null) throw new Error('kp_cons_2024 has no online fee');
    expect([free, one, range].map((fee) => feeText('en', fee))).toStrictEqual([
      'No fee',
      '₹170',
      '₹20 to ₹170, by category',
    ]);
    expect([free, one, range].map((fee) => feeText('bn', fee))).toStrictEqual([
      'ফি নেই',
      '₹১৭০',
      '₹২০ থেকে ₹১৭০, শ্রেণি অনুযায়ী',
    ]);
  });

  it('TC-R1-97-22 (text) the text of each notice', () => {
    const notice = (type: PublicNotice['type']): PublicNotice => ({
      id: `${type}-t`,
      type,
      driveCode: 't',
      // A name with a placeholder and a `$` pattern stays as it is.
      names: { en: 'Drive {date} $& 1', bn: 'ড্রাইভ' },
      atMs: 0,
      closesAt: '2024-03-29T23:59:59+05:30',
    });
    expect(noticeText('en', notice('open'))).toBe('Applications are open: Drive {date} $& 1');
    expect(noticeText('en', notice('near'))).toBe(
      'The last date is near: Drive {date} $& 1. Apply by 29 March 2024, 11:59 pm.',
    );
    expect(noticeText('en', notice('edit'))).toBe('The edit window is open: Drive {date} $& 1');
    expect(noticeText('en', notice('version'))).toBe(
      'A new version of the advertisement is published: Drive {date} $& 1',
    );
    for (const type of ['open', 'near', 'edit', 'version'] as const) {
      expect(noticeText('bn', notice(type))).toContain('ড্রাইভ');
      expect(noticeText('bn', notice(type))).not.toMatch(/[A-Za-z0-9{}]/);
    }
    expect(noticeText('bn', notice('near'))).toContain('২৯ মার্চ ২০২৪');
  });
});
