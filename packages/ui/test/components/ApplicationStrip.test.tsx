// @vitest-environment jsdom
// R1-58 Task 7: the application strip of layout A (revamp §6.2 item 2).
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { LA } from '../../src/fixtures/sample.js';
import { ApplicationStrip } from '../../src/layout/ApplicationStrip.js';
import { t } from '../../src/text/i18n.js';
import { markup, textOf } from '../support/content-dom.js';

const STRIP = {
  advtNo: LA.strip.advtNo,
  fee: LA.strip.fee,
  lastDate: LA.strip.lastDate,
};

describe('ApplicationStrip', () => {
  it('TC-R1-58-25 (a) application strip content and order', () => {
    const element = <ApplicationStrip lang="en" category="General" {...STRIP} />;
    const host = markup(element);
    const lists = host.querySelectorAll('dl');
    expect(lists).toHaveLength(1);
    const dl = lists[0];
    expect(dl?.className).toBe('rb-strip rb-compact');
    const pairs = [...(dl?.children ?? [])];
    expect(pairs.map((pair) => pair.tagName)).toEqual(['DIV', 'DIV', 'DIV', 'DIV']);
    expect(pairs.map((pair) => textOf(pair.querySelector('dt')))).toEqual([
      'Advt. no.',
      'Category',
      'Fee',
      'Last date',
    ]);
    expect([...host.querySelectorAll('.rb-strip-value')].map((node) => textOf(node))).toEqual([
      'WBPRB/RECT/01/2026',
      'General',
      '₹170',
      '15 January 2027, 11:59 pm',
    ]);
    expect(pairs[0]?.querySelector('.rb-strip-value > span.rb-id')?.textContent).toBe(
      'WBPRB/RECT/01/2026',
    );
    const seps = [...host.querySelectorAll('.rb-strip-sep')];
    expect(seps).toHaveLength(3);
    for (const sep of seps) {
      expect(sep.tagName).toBe('SPAN');
      expect(sep.textContent).toBe('|');
      expect(sep.getAttribute('aria-hidden')).toBe('true');
      expect(sep.parentElement?.tagName).toBe('DD');
      expect(sep.previousElementSibling?.classList.contains('rb-strip-value')).toBe(true);
    }
    expect(pairs[3]?.querySelector('.rb-strip-sep')).toBeNull();
    const warnings = host.querySelectorAll('.rb-strip-warning');
    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toBe(pairs[3]);
    expect(renderToStaticMarkup(element)).not.toContain(' style="');
  });

  it('TC-R1-58-25 (b) application strip content and order in Bengali', () => {
    const host = markup(<ApplicationStrip lang="bn" category={LA.strip.category.bn} {...STRIP} />);
    expect([...host.querySelectorAll('dt')].map((node) => textOf(node))).toEqual([
      t('bn', 'frame.advtNo'),
      t('bn', 'frame.category'),
      t('bn', 'frame.fee'),
      t('bn', 'strip.lastDate'),
    ]);
    const id = host.querySelector('.rb-id')?.textContent ?? '';
    expect(id).toBe('WBPRB/RECT/01/2026');
    expect(id).not.toMatch(/[০-৯]/);
    expect([...host.querySelectorAll('.rb-strip-value')].map((node) => textOf(node))).toEqual([
      'WBPRB/RECT/01/2026',
      'সাধারণ',
      '₹১৭০',
      '১৫ জানুয়ারি ২০২৭, রাত ১১:৫৯',
    ]);
  });

  it('TC-R1-58-25 (b) a last date that is not valid throws RangeError', () => {
    expect(() =>
      renderToStaticMarkup(
        <ApplicationStrip lang="en" category="General" {...STRIP} lastDate="not a date" />,
      ),
    ).toThrow(RangeError);
  });
});

describe('ApplicationStrip (R1-59)', () => {
  it('TC-R1-59-12 (gate) feePaise shows rupees and paise', () => {
    const host = markup(
      <ApplicationStrip lang="en" advtNo="A1" feePaise={17050} lastDate={LA.strip.lastDate} />,
    );
    expect([...host.querySelectorAll('.rb-strip-value')].map((node) => textOf(node))[1]).toBe(
      '₹170.50',
    );
  });

  it('TC-R1-59-12 (c) a pair with no value does not show', () => {
    const dts = (host: HTMLElement) => [...host.querySelectorAll('dt')].map((node) => textOf(node));
    const noFee = markup(
      <ApplicationStrip
        lang="en"
        advtNo={STRIP.advtNo}
        category="General"
        lastDate={STRIP.lastDate}
      />,
    );
    expect(dts(noFee)).toEqual(['Advt. no.', 'Category', 'Last date']);
    expect(noFee.querySelectorAll('.rb-strip-sep')).toHaveLength(2);
    const pairs = [...(noFee.querySelector('dl')?.children ?? [])];
    expect(pairs).toHaveLength(3);
    const warnings = noFee.querySelectorAll('.rb-strip-warning');
    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toBe(pairs[2]);
    expect(textOf(noFee)).not.toContain('NaN');

    const neither = markup(
      <ApplicationStrip lang="en" advtNo={STRIP.advtNo} lastDate={STRIP.lastDate} />,
    );
    expect(dts(neither)).toEqual(['Advt. no.', 'Last date']);
    expect(neither.querySelectorAll('.rb-strip-sep')).toHaveLength(1);

    const all = markup(<ApplicationStrip lang="en" category="General" {...STRIP} />);
    expect(dts(all)).toEqual(['Advt. no.', 'Category', 'Fee', 'Last date']);
    expect(all.querySelectorAll('.rb-strip-sep')).toHaveLength(3);
  });
});

describe('ApplicationStrip (R1-69)', () => {
  const BASE = { advtNo: 'PRB/01/2024', lastDate: '2024-04-05T23:59:59+05:30' };
  const terms = (host: HTMLElement): string[] =>
    [...host.querySelectorAll('dt')].map((node) => textOf(node));
  const values = (host: HTMLElement): string[] =>
    [...host.querySelectorAll('.rb-strip-value')].map((node) => textOf(node));

  it('TC-R1-69-25 (a) (b) fee 0 shows No fee, never ₹0', () => {
    for (const props of [{ feePaise: 0 }, { fee: 0 }]) {
      const host = markup(<ApplicationStrip lang="en" {...BASE} {...props} />);
      expect(terms(host)).toEqual(['Advt. no.', 'Fee', 'Last date']);
      expect(values(host)).toEqual(['PRB/01/2024', 'No fee', '5 April 2024, 11:59 pm']);
      expect(host.textContent).not.toMatch(/₹\s?0/);
      expect(host.textContent).not.toMatch(/₹০/);
      const bn = markup(<ApplicationStrip lang="bn" {...BASE} {...props} />);
      expect(terms(bn)).toContain('ফি');
      expect(values(bn)).toContain('ফি নেই');
      expect(bn.textContent).not.toContain('₹');
    }
    const host = markup(<ApplicationStrip lang="en" category="General" feePaise={0} {...BASE} />);
    expect(terms(host)).toEqual(['Advt. no.', 'Category', 'Fee', 'Last date']);
    expect(host.querySelectorAll('.rb-strip-sep')).toHaveLength(3);
    const warned = [...host.querySelectorAll('.rb-strip-item')].map((node) =>
      node.classList.contains('rb-strip-warning'),
    );
    expect(warned).toEqual([false, false, false, true]);
  });

  it('TC-R1-69-25 (c) to (f) a fee above 0 and no fee value', () => {
    const fee = (paise: number, lang: 'en' | 'bn' = 'en'): string | undefined =>
      values(markup(<ApplicationStrip lang={lang} {...BASE} feePaise={paise} />))[1];
    expect(fee(1)).toBe('₹0.01');
    expect(fee(2000)).toBe('₹20');
    expect(fee(17000)).toBe('₹170');
    expect(fee(17000, 'bn')).toBe('₹১৭০');
    expect(terms(markup(<ApplicationStrip lang="en" {...BASE} />))).toEqual([
      'Advt. no.',
      'Last date',
    ]);
  });
});

describe('ApplicationStrip (R1-97)', () => {
  it('TC-R1-97-77 (strip) the date and the time of the last date are 2 parts that do not break', () => {
    const parts = (lang: 'en' | 'bn'): (string | null)[] =>
      [
        ...markup(<ApplicationStrip lang={lang} category="General" {...STRIP} />).querySelectorAll(
          '.rb-strip-warning .rb-strip-value > .rb-keep',
        ),
      ].map((node) => node.textContent);
    expect(parts('en')).toEqual(['15 January 2027,', '11:59 pm']);
    expect(parts('bn')).toEqual(['১৫ জানুয়ারি ২০২৭,', 'রাত ১১:৫৯']);
  });
});
