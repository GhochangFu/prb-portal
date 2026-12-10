// @vitest-environment jsdom
import { cleanup, render } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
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

  it('TC-R1-38-73 (d) the unknown state: the info icon and the words of eligible.unknown', () => {
    const unknownRow = {
      rule: 'Age on 1 January 2024: 18 to 27 years',
      result: 'unknown',
      value: 'You are 28 years 6 months 17 days',
    } as const;
    const host = markup(<EligibilityList rows={[unknownRow]} />);
    const group = host.querySelector('dl > div');
    const unknown = group?.querySelector('dd > span.rb-rule-unknown');
    expect(unknown).not.toBeNull();
    expect(unknown?.firstElementChild?.tagName.toLowerCase()).toBe('svg');
    expect(unknown?.querySelector('svg')?.getAttribute('aria-hidden')).toBe('true');
    expect(textOf(unknown)).toBe('Checked in the application form');
    expect(textOf(group?.querySelector('dd'))).toContain(unknownRow.value);
    expect(group?.querySelector('.rb-badge')).toBeNull();
    expect(group?.querySelector('.rb-rule-ok')).toBeNull();
    expect(group?.querySelector('.rb-rule-no')).toBeNull();

    const bn = markup(<EligibilityList rows={[unknownRow]} lang="bn" />);
    expect(textOf(bn.querySelector('.rb-rule-unknown'))).toBe('আবেদনপত্রে যাচাই করা হবে');
  });

  it('TC-R1-38-73 (e) 2 rules with the same text: no duplicate key (the id, else the index)', () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    try {
      const same = [
        { id: 'ews_wb', rule: 'A rule of this advertisement', result: 'meets', value: '' },
        { id: 'ews_ur', rule: 'A rule of this advertisement', result: 'unknown', value: '' },
      ] as const;
      // A browser render: React reports a duplicate key only there, not in renderToStaticMarkup.
      const withId = render(<EligibilityList rows={same} />);
      expect(withId.container.querySelectorAll('dl > div')).toHaveLength(2);
      cleanup();
      const noId = same.map(({ rule, result, value }) => ({ rule, result, value }));
      const plain = render(<EligibilityList rows={noId} />);
      expect(plain.container.querySelectorAll('dl > div')).toHaveLength(2);
      cleanup();
      const keyWarnings = spy.mock.calls.filter((call) =>
        call.some((part) => typeof part === 'string' && part.includes('same key')),
      );
      expect(keyWarnings).toStrictEqual([]);
    } finally {
      spy.mockRestore();
    }
  });

  it('TC-R1-38-73 (fixture) the eligibility-list fixture', () => {
    const host = markup(contentFixtures['eligibility-list']?.render(fixtureQuery()) ?? null);
    expect(host.querySelector('dl .rb-rule-ok')).not.toBeNull();
    expect(host.querySelector('dl .rb-rule-no')).not.toBeNull();
    expect(host.querySelector('.rb-badge')).toBeNull();
  });
});
