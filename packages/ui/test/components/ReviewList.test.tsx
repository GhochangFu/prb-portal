// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { ReviewList } from '../../src/content/index.js';
import { contentFixtures } from '../../src/fixtures/content.js';
import { fixtureQuery, markup, textOf } from '../support/content-dom.js';

const rows = [
  { label: 'Name', value: 'ANANYA MONDAL' },
  { label: 'Date of birth', value: '14 August 2003' },
];

describe('ReviewList', () => {
  it('TC-R1-38-56 (a) the h2, a Change link named with the section, the rows in order', () => {
    const host = markup(<ReviewList title="Personal details" changeHref="/apply/s1" rows={rows} />);
    const section = host.querySelector('section.rb-review');
    expect(section).not.toBeNull();
    expect(textOf(section?.querySelector('.rb-review-head h2'))).toBe('Personal details');
    const links = host.querySelectorAll('a');
    expect(links).toHaveLength(1);
    const change = links[0];
    expect(change?.getAttribute('href')).toBe('/apply/s1');
    expect(change?.getAttribute('class')).toBe('rb-btn rb-btn-tertiary rb-btn-sm');
    expect(change?.getAttribute('aria-label')).toBe('Change personal details');
    expect(textOf(change)).toBe('Change');
    const pairs = [...host.querySelectorAll('dl > .rb-review-row')].map((row) => [
      textOf(row.querySelector('dt')),
      textOf(row.querySelector('dd')),
    ]);
    expect(pairs).toEqual([
      ['Name', 'ANANYA MONDAL'],
      ['Date of birth', '14 August 2003'],
    ]);
  });

  it('TC-R1-38-56 (b) locked: no Change link and no link to a step; the rows stay', () => {
    const host = markup(
      <ReviewList title="Personal details" changeHref="/apply/s1" rows={rows} locked />,
    );
    expect(host.querySelector('a')).toBeNull();
    expect(host.textContent).not.toContain('Change');
    expect(host.querySelectorAll('.rb-review-row')).toHaveLength(2);
    expect(host.textContent).not.toMatch(/withdraw/i);
  });

  it('TC-R1-38-56 (more) no changeHref: no link; Bengali keeps the title as it is', () => {
    expect(
      markup(<ReviewList title="Personal details" rows={rows} />).querySelector('a'),
    ).toBeNull();
    const bn = markup(
      <ReviewList title="ব্যক্তিগত তথ্য" changeHref="/bn/apply/s1" rows={rows} lang="bn" />,
    );
    const change = bn.querySelector('a');
    expect(change?.getAttribute('aria-label')).toBe('ব্যক্তিগত তথ্য বদলান');
    expect(textOf(change)).toBe('বদলান');
  });

  it('TC-R1-38-56 (fixture) the review-list fixture', () => {
    const host = markup(contentFixtures['review-list']?.render(fixtureQuery()) ?? null);
    expect(host.querySelector('section.rb-review h2')).not.toBeNull();
    expect(host.querySelector('a[aria-label^="Change "]')).not.toBeNull();
    expect(host.textContent).not.toMatch(/withdraw/i);
  });
});
