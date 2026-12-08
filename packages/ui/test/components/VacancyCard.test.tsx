// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { VacancyCard } from '../../src/content/index.js';
import { contentFixtures } from '../../src/fixtures/content.js';
import { S } from '../../src/fixtures/sample.js';
import { daysLeft } from '../../src/text/index.js';
import { fixtureQuery, markup, textOf } from '../support/content-dom.js';

const L = S.lastDate;
const SECOND = 1000;
const MINUTE = 60 * SECOND;
const HOUR = 60 * MINUTE;

const facts = [
  { label: 'Vacancies', value: '7,500' },
  { label: 'Qualification', value: 'Madhyamik' },
  { label: 'Age on 1 Jan 2027', value: '18 to 30 years' },
  { label: 'Fee', value: '₹170' },
];

function card(now: Date) {
  return markup(
    <VacancyCard
      title="Recruitment of Constables in West Bengal Police, 2026"
      meta="Advt. no. WBPRB/CON/2026/01, published 1 December 2026"
      facts={facts}
      lastDate={L}
      now={now}
    />,
  );
}

const clocks = [
  { name: '(a) L − 72 h − 1 s', now: new Date(L.getTime() - 72 * HOUR - SECOND), left: null },
  { name: '(b) L − 72 h', now: new Date('2027-01-12T18:29:00Z'), left: 3 },
  { name: '(c) L − 1 min', now: new Date(L.getTime() - MINUTE), left: 1 },
  { name: '(d) L', now: new Date(L.getTime()), left: null },
  { name: '(e) L + 1 s', now: new Date(L.getTime() + SECOND), left: null },
] as const;

describe('VacancyCard', () => {
  for (const clock of clocks) {
    it(`TC-R1-38-59 ${clock.name}: the card and the deadline strip`, () => {
      const host = card(clock.now);
      const h3 = host.querySelector('.rb-card h3');
      expect(textOf(h3)).toBe('Recruitment of Constables in West Bengal Police, 2026');
      expect(h3?.nextElementSibling?.getAttribute('class')).toBe('rb-card-meta');
      const pairs = [...host.querySelectorAll('dl.rb-facts > div')].map((d) => [
        textOf(d.querySelector('dt')),
        textOf(d.querySelector('dd')),
      ]);
      expect(pairs).toEqual(facts.map((f) => [f.label, f.value]));
      const strip = host.querySelector('p.rb-deadline');
      // The clock icon: a circle and a polyline.
      expect(strip?.querySelector('svg.rb-icon polyline')).not.toBeNull();
      expect(textOf(strip)).toContain('Last date: 15 January 2027, 11:59 pm');

      expect(daysLeft(clock.now, L)).toBe(clock.left);
      const text = textOf(strip);
      if (clock.left === null) expect(text).not.toMatch(/left/);
      else if (clock.left === 1) expect(text).toContain('1 day left');
      else expect(text).toContain(`${String(clock.left)} days left`);
    });
  }

  it('TC-R1-38-59 (more) Bengali deadline and the actions in the card foot', () => {
    const host = markup(
      <VacancyCard
        lang="bn"
        title="কনস্টেবল নিয়োগ, ২০২৬"
        meta="বিজ্ঞপ্তি নং WBPRB/CON/2026/01"
        facts={facts}
        lastDate={L}
        now={new Date('2027-01-13T18:29:00Z')}
        actions={<a href="/bn/apply">আবেদন করুন</a>}
      />,
    );
    const strip = textOf(host.querySelector('.rb-deadline'));
    expect(strip).toContain('শেষ তারিখ: ১৫ জানুয়ারি ২০২৭, রাত ১১:৫৯');
    expect(strip).toContain('আর ২ দিন বাকি');
    expect(host.querySelector('.rb-card-foot a')?.getAttribute('href')).toBe('/bn/apply');
  });

  it('TC-R1-38-59 (fixture) the vacancy-card fixture', () => {
    const host = markup(contentFixtures['vacancy-card']?.render(fixtureQuery()) ?? null);
    expect(host.querySelector('.rb-card h3 + .rb-card-meta')).not.toBeNull();
    expect(textOf(host.querySelector('.rb-deadline'))).toContain('Last date: ');
  });
});
