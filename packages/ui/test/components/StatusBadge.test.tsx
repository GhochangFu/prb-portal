// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { STATUSES, StatusBadge, type Status } from '../../src/content/index.js';
import { contentFixtures } from '../../src/fixtures/content.js';
import { fixtureQuery, markup } from '../support/content-dom.js';

const TONES: readonly [Status, string, string][] = [
  ['Draft', 'neutral', 'খসড়া'],
  ['Payment pending', 'warning', 'ফি জমা বাকি'],
  ['Submitted', 'info', 'জমা দেওয়া হয়েছে'],
  ['Under scrutiny', 'info', 'যাচাই চলছে'],
  ['Admit card issued', 'brand', 'অ্যাডমিট কার্ড দেওয়া হয়েছে'],
  ['Qualified', 'success', 'উত্তীর্ণ'],
  ['Not qualified', 'danger', 'অনুত্তীর্ণ'],
  ['Absent', 'neutral', 'অনুপস্থিত'],
  ['Selected', 'success', 'নির্বাচিত'],
  ['Rejected', 'danger', 'বাতিল হয়েছে'],
];

describe('StatusBadge', () => {
  it('TC-R1-38-61 (a) the 10 statuses, their tones, the word as the only content', () => {
    expect(STATUSES).toEqual(TONES.map(([status]) => status));
    for (const [status, tone, bn] of TONES) {
      expect(markup(<StatusBadge status={status} />).innerHTML).toBe(
        `<span class="rb-badge rb-badge-${tone}">${status}</span>`,
      );
      expect(markup(<StatusBadge status={status} lang="bn" />).innerHTML).toBe(
        `<span class="rb-badge rb-badge-${tone}">${bn}</span>`,
      );
    }
  });

  it('TC-R1-38-61 (b) Withdrawn is not a status: it throws', () => {
    expect(() => markup(<StatusBadge status={'Withdrawn' as Status} />)).toThrow(
      new Error('Unknown status: Withdrawn'),
    );
    expect(STATUSES).not.toContain('Withdrawn');
  });

  it('TC-R1-38-61 (c) the empty text throws', () => {
    expect(() => markup(<StatusBadge status={'' as Status} />)).toThrow(
      new Error('Unknown status: '),
    );
  });

  it('TC-R1-38-61 (fixture) the status-badge fixture shows the 10 badges', () => {
    const host = markup(contentFixtures['status-badge']?.render(fixtureQuery()) ?? null);
    expect(host.querySelectorAll('span.rb-badge')).toHaveLength(10);
    expect(host.textContent).not.toMatch(/withdraw/i);
  });
});
