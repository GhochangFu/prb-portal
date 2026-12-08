// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { EligibilityList } from '../../src/content/index.js';
import { contentFixtures } from '../../src/fixtures/content.js';
import { fixtureQuery, markup, textOf } from '../support/content-dom.js';

const rows = [
  {
    rule: 'Age on 1 January 2027: 18 to 30 years',
    result: 'meets',
    value: 'You are 23 years 4 months 18 days',
  },
  {
    rule: 'Qualification: a graduate degree on 1 January 2027',
    result: 'fails',
    value: 'Your profile shows Higher Secondary, 2021',
  },
] as const;

describe('EligibilityList', () => {
  it('TC-R1-38-73 (a) a dl: the rule, the result word with an icon, the own value; no badge', () => {
    const host = markup(<EligibilityList rows={rows} />);
    const list = host.querySelector('dl');
    expect(list).not.toBeNull();
    const groups = [...(list?.querySelectorAll(':scope > div') ?? [])];
    expect(groups).toHaveLength(2);

    const [meets, fails] = groups;
    expect(textOf(meets?.querySelector('dt'))).toBe(rows[0].rule);
    const ok = meets?.querySelector('dd > span.rb-rule-ok');
    expect(ok?.querySelector('svg')?.getAttribute('aria-hidden')).toBe('true');
    // The check icon (one path) before the word.
    expect(ok?.querySelector('svg path')?.getAttribute('d')).toBe('M20 6 9 17l-5-5');
    expect(ok?.firstElementChild?.tagName.toLowerCase()).toBe('svg');
    expect(textOf(ok)).toBe('Meets the rule');
    expect(textOf(meets?.querySelector('dd'))).toContain(rows[0].value);

    expect(textOf(fails?.querySelector('dt'))).toBe(rows[1].rule);
    const no = fails?.querySelector('dd > span.rb-rule-no');
    expect(no?.querySelector('svg')?.getAttribute('aria-hidden')).toBe('true');
    // The alert icon: a circle and 2 lines.
    expect(no?.querySelectorAll('svg circle')).toHaveLength(1);
    expect(no?.querySelectorAll('svg line')).toHaveLength(2);
    expect(textOf(no)).toBe('Does not meet the rule');
    expect(textOf(fails?.querySelector('dd'))).toContain(rows[1].value);

    expect(host.querySelector('.rb-badge')).toBeNull();
  });

  it('TC-R1-38-73 (b) no rows: nothing renders', () => {
    expect(EligibilityList({ rows: [] })).toBeNull();
    expect(markup(<EligibilityList rows={[]} />).innerHTML).toBe('');
  });

  it('TC-R1-38-73 (c) Bengali: the 2 result words of bn.json', () => {
    const host = markup(<EligibilityList rows={rows} lang="bn" />);
    expect(textOf(host.querySelector('.rb-rule-ok'))).toBe('শর্ত পূরণ হয়েছে');
    expect(textOf(host.querySelector('.rb-rule-no'))).toBe('শর্ত পূরণ হয়নি');
  });

  it('TC-R1-38-73 (fixture) the eligibility-list fixture', () => {
    const host = markup(contentFixtures['eligibility-list']?.render(fixtureQuery()) ?? null);
    expect(host.querySelector('dl .rb-rule-ok')).not.toBeNull();
    expect(host.querySelector('dl .rb-rule-no')).not.toBeNull();
    expect(host.querySelector('.rb-badge')).toBeNull();
  });
});
