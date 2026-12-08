// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { RecruitmentStages } from '../../src/content/index.js';
import { contentFixtures } from '../../src/fixtures/content.js';
import { fixtureQuery, markup, textOf } from '../support/content-dom.js';

type State = 'done' | 'current' | 'upcoming' | 'failed';

/** The 7 Constable stages of the RecruitmentStages README. */
const TITLES = [
  'Application',
  'Preliminary written test',
  'Physical Measurement Test (PMT) and Physical Efficiency Test (PET)',
  'Final written test',
  'Interview',
  'Medical examination and verification',
  'Final merit list',
];

function stages(states: readonly State[]) {
  return TITLES.map((title, i) => ({ title, state: states[i] ?? 'upcoming' }));
}

describe('RecruitmentStages', () => {
  it('TC-R1-38-62 (a) 7 items: done, done, current, 4 upcoming; hidden Completed; aria-current', () => {
    const host = markup(<RecruitmentStages stages={stages(['done', 'done', 'current'])} />);
    const items = [...host.querySelectorAll('ol.rb-stages > li.rb-stage')];
    expect(items.map((li) => li.getAttribute('data-state'))).toEqual([
      'done',
      'done',
      'current',
      'upcoming',
      'upcoming',
      'upcoming',
      'upcoming',
    ]);
    for (const done of items.slice(0, 2)) {
      expect(done.querySelector('.rb-stage-title .rb-sr')?.outerHTML).toBe(
        '<span class="rb-sr">Completed: </span>',
      );
    }
    for (const other of items.slice(2)) expect(other.querySelector('.rb-sr')).toBeNull();
    expect(items[2]?.getAttribute('aria-current')).toBe('step');
    expect(host.querySelectorAll('[aria-current]')).toHaveLength(1);
    for (const dot of host.querySelectorAll('.rb-stage-dot')) {
      expect(dot.getAttribute('aria-hidden')).toBe('true');
    }
    // The first use of each acronym is expanded.
    expect(textOf(items[2]?.querySelector('.rb-stage-title'))).toBe(
      'Physical Measurement Test (PMT) and Physical Efficiency Test (PET)',
    );
  });

  it('TC-R1-38-62 (b) a failed stage 3: 3 items only, item 3 failed', () => {
    const host = markup(<RecruitmentStages stages={stages(['done', 'done', 'failed'])} />);
    const items = [...host.querySelectorAll('ol.rb-stages > li')];
    expect(items).toHaveLength(3);
    expect(items[2]?.getAttribute('data-state')).toBe('failed');
    expect(host.textContent).not.toContain('Final written test');
  });

  it('TC-R1-38-62 (more) meta lines, the badge and Bengali texts', () => {
    const host = markup(
      <RecruitmentStages
        lang="bn"
        stages={[
          {
            title: 'প্রাথমিক লিখিত পরীক্ষা',
            state: 'done',
            meta: ['৭ ডিসেম্বর ২০২৬', '৮৫-র মধ্যে ৪৭.৫'],
            badge: 'Qualified',
          },
        ]}
      />,
    );
    const item = host.querySelector('li.rb-stage');
    expect(item?.querySelector('.rb-sr')?.textContent).toBe('সম্পূর্ণ: ');
    expect([...(item?.querySelectorAll('p.rb-stage-meta') ?? [])].map((p) => textOf(p))).toEqual([
      '৭ ডিসেম্বর ২০২৬',
      '৮৫-র মধ্যে ৪৭.৫',
    ]);
    expect(item?.querySelector(':scope > .rb-badge')?.outerHTML).toBe(
      '<span class="rb-badge rb-badge-success">উত্তীর্ণ</span>',
    );
  });

  it('TC-R1-38-62 (fixture) the recruitment-stages fixture: a title, 2 meta lines, Qualified', () => {
    const host = markup(contentFixtures['recruitment-stages']?.render(fixtureQuery()) ?? null);
    const withBadge = [...host.querySelectorAll('li.rb-stage')].find(
      (li) => textOf(li.querySelector(':scope > .rb-badge')) === 'Qualified',
    );
    expect(textOf(withBadge?.querySelector('.rb-stage-title'))).not.toBe('');
    expect(withBadge?.querySelectorAll('.rb-stage-meta')).toHaveLength(2);
  });
});
