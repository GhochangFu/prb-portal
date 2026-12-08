// @vitest-environment jsdom
// The form-step frame (Task 5 of R1-38): TC-R1-38-33 to TC-R1-38-39. The markup comes from
// renderToStaticMarkup; the jsdom environment only parses it for the queries.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { frameFixtures } from '../src/fixtures/frame.js';
import { ADDR, S, STEPS, TEST_SETTINGS } from '../src/fixtures/sample.js';
import { FORM_STEP_KEYS, FormStepFrame } from '../src/frame/index.js';
import type { FormStepFrameProps } from '../src/frame/index.js';
import type { SiteSettings } from '../src/text/index.js';

const bn = JSON.parse(
  readFileSync(join(import.meta.dirname, '..', 'i18n', 'bn.json'), 'utf8'),
) as Record<string, string>;

const SETTINGS: SiteSettings = {
  address: ADDR,
  addressBn: 'আরক্ষা ভবন',
  helpline: TEST_SETTINGS.helpline,
  hours: '',
  email: TEST_SETTINGS.email,
};

const HREFS = ['/apply/s1', '/apply/s2', '/apply/s3', '/apply/s4', '/apply/s5'];

const CHECK_SHAPE = '<path d="M20 6 9 17l-5-5"></path>';
const LOCK_SHAPE =
  '<rect width="18" height="11" x="3" y="11" rx="2" ry="2"></rect><path d="M7 11V7a5 5 0 0 1 10 0v4"></path>';
const CLOCK_SHAPE =
  '<circle cx="12" cy="12" r="10"></circle><polyline points="12 6 12 12 16 14"></polyline>';

function props(over: Partial<FormStepFrameProps> = {}): FormStepFrameProps {
  return {
    lang: 'en',
    current: 2,
    locked: false,
    stepHrefs: HREFS,
    title: 'Apply for Lady Constable, 2026',
    breadcrumb: [
      { label: 'Dashboard', href: '/dashboard' },
      { label: 'Constable 2026', href: '/advertisements/wbp-con-26' },
      { label: 'Application' },
    ],
    applicationNo: S.applicationNumber,
    summary: {
      post: S.post,
      advtNo: S.advertisement,
      category: S.category,
      fee: S.fee,
      lastDate: S.lastDate,
    },
    help: 'Check each answer before you submit.',
    settings: SETTINGS,
    ...over,
  };
}

interface Rendered {
  html: string;
  root: HTMLElement;
}

function parse(html: string): Rendered {
  const doc = new DOMParser().parseFromString(`<body>${html}</body>`, 'text/html');
  return { html, root: doc.body };
}

function render(p: FormStepFrameProps): Rendered {
  return parse(renderToStaticMarkup(<FormStepFrame {...p} />));
}

function text(el: Element | null | undefined): string {
  return (el?.textContent ?? '').replace(/\s+/g, ' ').trim();
}

function stepsNav(root: HTMLElement): HTMLElement {
  const nav = root.querySelector<HTMLElement>('nav.rb-vsteps-wrap');
  if (nav === null) throw new Error('no steps nav');
  return nav;
}

function stepItems(root: HTMLElement): HTMLLIElement[] {
  return [...stepsNav(root).querySelectorAll<HTMLLIElement>('ol.rb-vsteps > li')];
}

/** The name of a step: the text of `rb-vstep-text` without the state text. */
function stepName(li: Element): string {
  const textEl = li.querySelector('.rb-vstep-text');
  const state = text(li.querySelector('.rb-vstep-state'));
  const all = text(textEl);
  return all.endsWith(state) ? all.slice(0, all.length - state.length).trim() : all;
}

function stepState(li: Element): string {
  return text(li.querySelector('.rb-vstep-state'));
}

function expectNoStyle({ html, root }: Rendered): void {
  expect(html).not.toContain(' style="');
  expect(root.querySelectorAll('[style]')).toHaveLength(0);
}

function expectRangeError(fn: () => unknown, message: string): void {
  let caught: unknown;
  try {
    fn();
  } catch (error) {
    caught = error;
  }
  expect(caught).toBeInstanceOf(RangeError);
  expect((caught as RangeError).message).toBe(message);
}

describe('FormStepFrame', () => {
  it('TC-R1-38-33 shows the 5 steps with the done, current and upcoming states', () => {
    const r = render(props({ current: 2 }));
    const navs = r.root.querySelectorAll('nav[aria-label="Application steps"]');
    expect(navs).toHaveLength(1);
    expect(stepsNav(r.root).querySelectorAll('ol')).toHaveLength(1);
    const items = stepItems(r.root);
    expect(items).toHaveLength(5);
    expect(items.map(stepName)).toEqual([...STEPS]);
    expect(FORM_STEP_KEYS).toEqual([
      'frame.step1',
      'frame.step2',
      'frame.step3',
      'frame.step4',
      'frame.step5',
    ]);

    const [li1, li2, li3, li4, li5] = items;
    expect(li1?.getAttribute('data-state')).toBe('done');
    const links1 = li1?.querySelectorAll('a') ?? [];
    expect(links1).toHaveLength(1);
    expect(links1[0]?.getAttribute('href')).toBe('/apply/s1');
    expect(text(links1[0])).toBe('Personal and educational details');
    expect(stepState(li1 as Element)).toBe('Completed');
    const check = li1?.querySelector('svg');
    expect(check?.getAttribute('aria-hidden')).toBe('true');
    expect(check?.innerHTML).toBe(CHECK_SHAPE);
    expect(li1?.querySelector('.rb-vstep-mark')?.getAttribute('aria-hidden')).toBe('true');

    expect(li2?.getAttribute('data-state')).toBe('current');
    expect(li2?.getAttribute('aria-current')).toBe('step');
    expect(li2?.querySelectorAll('a')).toHaveLength(0);
    expect(stepState(li2 as Element)).toBe('In progress');

    for (const li of [li3, li4, li5]) {
      expect(li?.getAttribute('data-state')).toBe('upcoming');
      expect(li?.querySelectorAll('a')).toHaveLength(0);
      expect(stepState(li as Element)).toBe('Not started');
    }
    expect(r.root.querySelectorAll('[aria-current="step"]')).toHaveLength(1);
    expectNoStyle(r);
  });

  it('TC-R1-38-34 (a) the progress line on step 2 names the step and the next step', () => {
    const r = render(props({ current: 2 }));
    const mstep = r.root.querySelector('.rb-mstep');
    expect(text(mstep?.querySelector('p strong'))).toBe(
      'Step 2 of 5: Communication and other details',
    );
    expect(text(mstep?.querySelector('p span'))).toBe('Next: Upload photo and signature');
    const progress = mstep?.querySelector('progress');
    expect(progress?.getAttribute('max')).toBe('5');
    expect(progress?.getAttribute('value')).toBe('2');
    expect(progress?.getAttribute('aria-label')).toBe('Step 2 of 5');
    expect(progress?.hasAttribute('style')).toBe(false);
    expect(r.html).toContain('<progress max="5" value="2" aria-label="Step 2 of 5">');
    expectNoStyle(r);
  });

  it('TC-R1-38-34 (b) on step 1 no step is done', () => {
    const r = render(props({ current: 1 }));
    const items = stepItems(r.root);
    expect(items.filter((li) => li.getAttribute('data-state') === 'done')).toHaveLength(0);
    expect(items[0]?.getAttribute('data-state')).toBe('current');
    expect(text(r.root.querySelector('.rb-mstep p span'))).toBe(
      'Next: Communication and other details',
    );
    expect(r.root.querySelector('progress')?.getAttribute('value')).toBe('1');
    expectNoStyle(r);
  });

  it('TC-R1-38-34 (c) on step 5 steps 1 to 4 are done with links and it is the last step', () => {
    const r = render(props({ current: 5 }));
    const items = stepItems(r.root);
    items.slice(0, 4).forEach((li, i) => {
      expect(li.getAttribute('data-state')).toBe('done');
      expect(li.querySelector('a')?.getAttribute('href')).toBe(HREFS[i]);
    });
    expect(items[4]?.getAttribute('data-state')).toBe('current');
    expect(text(r.root.querySelector('.rb-mstep p span'))).toBe('Last step');
    expect(r.root.querySelector('progress')?.getAttribute('value')).toBe('5');
    expectNoStyle(r);
  });

  it('TC-R1-38-35 a step outside 1 to 5, or a lock before step 5, throws a RangeError', () => {
    for (const current of [0, 6, 2.5, Number.NaN]) {
      expectRangeError(
        () => renderToStaticMarkup(<FormStepFrame {...props({ current })} />),
        'current step must be 1 to 5',
      );
    }
    expectRangeError(
      () => renderToStaticMarkup(<FormStepFrame {...props({ current: 3, locked: true })} />),
      'a locked application is on step 5',
    );
  });

  it('TC-R1-38-36 a locked application shows a lock and "Submitted", with no link and no withdraw', () => {
    const r = render(props({ current: 5, locked: true }));
    const items = stepItems(r.root);
    items.slice(0, 4).forEach((li, i) => {
      expect(li.getAttribute('data-state')).toBe('done');
      const svg = li.querySelector('svg');
      expect(svg?.getAttribute('aria-hidden')).toBe('true');
      expect(svg?.innerHTML).toBe(LOCK_SHAPE);
      expect(svg?.innerHTML).not.toBe(CHECK_SHAPE);
      expect(stepState(li)).toBe('Submitted');
      expect(stepName(li)).toBe(STEPS[i]);
      expect(li.querySelectorAll('a')).toHaveLength(0);
    });
    expect(stepsNav(r.root).querySelectorAll('a')).toHaveLength(0);
    expect(items[4]?.getAttribute('data-state')).toBe('current');
    expect(stepState(items[4] as Element)).toBe('In progress');
    const forbidden = /withdraw|delete|প্রত্যাহার/i;
    expect(r.root.textContent).not.toMatch(forbidden);
    expect(r.html).not.toMatch(forbidden);
    for (const el of r.root.querySelectorAll('a, button')) {
      expect(text(el)).not.toMatch(forbidden);
      expect(el.getAttribute('aria-label') ?? '').not.toMatch(forbidden);
    }
    expectNoStyle(r);
  });

  it('TC-R1-38-37 the state of the current step comes from currentState', () => {
    const cases: [string | undefined, string][] = [
      ['Payment not confirmed', 'Payment not confirmed'],
      ['Payment failed', 'Payment failed'],
      ['', 'In progress'],
      [undefined, 'In progress'],
    ];
    for (const [currentState, expected] of cases) {
      const p = props({ current: 5, locked: true });
      const r = render(currentState === undefined ? p : { ...p, currentState });
      const items = stepItems(r.root);
      expect(stepState(items[4] as Element)).toBe(expected);
      for (const li of items.slice(0, 4)) expect(stepState(li)).toBe('Submitted');
      expectNoStyle(r);
    }
  });

  it('TC-R1-38-38 shows the breadcrumb, the title, the application number, the summary and help', () => {
    const r = render(props({ current: 2 }));
    const crumbs = r.root.querySelector('nav[aria-label="Breadcrumb"] > ol.rb-breadcrumb');
    expect(crumbs).not.toBeNull();
    const crumbItems = [...(crumbs?.querySelectorAll('li') ?? [])];
    expect(crumbItems.map(text)).toEqual(['Dashboard', 'Constable 2026', 'Application']);
    expect(crumbItems[0]?.querySelector('a')?.getAttribute('href')).toBe('/dashboard');
    expect(crumbItems[1]?.querySelector('a')?.getAttribute('href')).toBe(
      '/advertisements/wbp-con-26',
    );
    expect(crumbItems[2]?.getAttribute('aria-current')).toBe('page');
    expect(crumbItems[2]?.querySelector('a')).toBeNull();

    const h1s = r.root.querySelectorAll('h1');
    expect(h1s).toHaveLength(1);
    expect(text(h1s[0])).toBe('Apply for Lady Constable, 2026');
    expect(text(r.root.querySelector('.rb-pagehead-meta'))).toBe(
      'Application no. WBPRB/CON/26/0041273',
    );
    expect(r.html).toContain('<span class="rb-id">WBPRB/CON/26/0041273</span>');

    const aside = r.root.querySelector('aside[aria-label="Your application"]');
    expect(aside).not.toBeNull();
    const h2s = [...(aside?.querySelectorAll('h2') ?? [])].map(text);
    expect(h2s).toEqual(['Your application', 'Need help?']);
    const pairs = [...(aside?.querySelectorAll('dl > div') ?? [])].map((d) => [
      text(d.querySelector('dt')),
      text(d.querySelector('dd')),
    ]);
    expect(pairs).toEqual([
      ['Post', 'Lady Constable'],
      ['Advt. no.', 'WBPRB/CON/2026/01'],
      ['Category', 'OBC-A'],
      ['Fee', '₹170'],
    ]);
    const deadline = aside?.querySelector('p.rb-deadline');
    expect(deadline?.querySelector('svg')?.innerHTML).toBe(CLOCK_SHAPE);
    expect(deadline?.querySelector('svg')?.getAttribute('aria-hidden')).toBe('true');
    expect(text(deadline)).toBe('Last date: 15 January 2027, 11:59 pm');

    const asideText = text(aside);
    expect(asideText).toContain('Check each answer before you submit.');
    expect(asideText).toContain('Call the helpline TEST-HELPLINE-1.');
    const help = [...(aside?.querySelectorAll('a') ?? [])].filter(
      (a) => text(a) === 'Help and contact',
    );
    expect(help).toHaveLength(1);
    expect(help[0]?.getAttribute('href')).toBe('/help');
    expectNoStyle(r);
  });

  it('TC-R1-38-38 (no helpline) the helpline sentence shows only when the setting is not empty', () => {
    const r = render(props({ settings: { ...SETTINGS, helpline: '' } }));
    const aside = r.root.querySelector('aside');
    expect(text(aside)).not.toContain('Call the helpline');
    expect(text(aside)).toContain('Check each answer before you submit.');
    expectNoStyle(r);
  });

  it('TC-R1-38-39 the Bengali frame has Bengali texts and digits, and Latin identifiers', () => {
    const p = props({
      lang: 'bn',
      current: 2,
      summary: { ...props().summary, post: 'মহিলা কনস্টেবল' },
    });
    const r = render(p);
    const bengali = /[ঀ-৿]/;
    const items = stepItems(r.root);
    const names = items.map(stepName);
    expect(names).toEqual(FORM_STEP_KEYS.map((k) => bn[k]));
    expect(items.map(stepState)).toEqual([
      bn['frame.completed'],
      bn['frame.inProgress'],
      bn['frame.notStarted'],
      bn['frame.notStarted'],
      bn['frame.notStarted'],
    ]);
    const next = text(r.root.querySelector('.rb-mstep p span'));
    expect(next).toBe((bn['frame.next'] ?? '').replace('{step}', bn['frame.step3'] ?? ''));
    const aside = r.root.querySelector('aside');
    expect(aside?.getAttribute('aria-label')).toBe(bn['frame.summaryTitle']);
    const titles = [...(aside?.querySelectorAll('h2') ?? [])].map(text);
    expect(titles).toEqual([bn['frame.summaryTitle'], bn['frame.helpTitle']]);
    for (const value of [...names, ...items.map(stepState), next, ...titles]) {
      expect(value).toMatch(bengali);
    }

    const line = text(r.root.querySelector('.rb-mstep'));
    expect(line).toContain('২');
    expect(line).toContain('৫');
    expect(line).not.toMatch(/[0-9]/);
    const progress = r.root.querySelector('progress');
    expect(progress?.getAttribute('max')).toBe('5');
    expect(progress?.getAttribute('value')).toBe('2');
    expect(progress?.getAttribute('aria-label') ?? '').not.toMatch(/[0-9]/);

    const dds = [...(aside?.querySelectorAll('dd') ?? [])].map(text);
    expect(dds[0]).toBe('মহিলা কনস্টেবল');
    expect(dds[3]).toBe('₹১৭০');
    const deadline = text(aside?.querySelector('.rb-deadline'));
    expect(deadline).toMatch(bengali);
    expect(deadline).not.toMatch(/[0-9]/);
    expect(r.html).toContain('<span class="rb-id">WBPRB/CON/26/0041273</span>');
    expect([...(aside?.querySelectorAll('a') ?? [])].map((a) => a.getAttribute('href'))).toContain(
      '/bn/help',
    );
    expectNoStyle(r);
  });
});

describe('the steps on a phone (owner answer Q2)', () => {
  // Owner, 2026-12-08: "On a phone (< 60rem), the step list is visually hidden, as in the mockup,
  // but a screen reader still reads it. Use a visually-hidden class, not display:none. It must not
  // use an inline style (CSP)." The CSS check is in styles.test.ts; the browser check is TC-R1-38-40 (320 px)
  // in the gallery e2e.
  it('TC-R1-38-40 (Q2) the steps nav has the class rb-sr-narrow and no style attribute', () => {
    const { html, root } = render(props({ current: 2 }));
    expect(stepsNav(root).classList.contains('rb-sr-narrow')).toBe(true);
    expect(html).not.toContain(' style="');
  });
});

describe('frameFixtures', () => {
  function fixture(params: Record<string, string | undefined>): Rendered {
    const entry = frameFixtures['form-step-frame'];
    if (entry === undefined) throw new Error('no fixture form-step-frame');
    return parse(renderToStaticMarkup(entry.render({ lang: 'en', params })));
  }

  it('TC-R1-38-40 (fixture) step 2 by default, with a panel, a back link and one primary button', () => {
    const r = fixture({});
    expect(r.root.querySelector('progress')?.getAttribute('value')).toBe('2');
    const panel = r.root.querySelector('.rb-app-main .rb-panel');
    expect(panel?.querySelector('.rb-panel-body')).not.toBeNull();
    const foot = panel?.querySelector('.rb-panel-foot');
    expect(foot?.querySelector('a.rb-btn.rb-btn-tertiary.rb-back')).not.toBeNull();
    const primary = foot?.querySelectorAll('button.rb-btn.rb-btn-primary') ?? [];
    expect(primary).toHaveLength(1);
    expect(text(primary[0])).toBe('Save and continue');
    expectNoStyle(r);
  });

  it('TC-R1-38-41 (fixture) current=3 has 2 step links; current=5&locked=1 has none', () => {
    const open = fixture({ current: '3' });
    expect(stepsNav(open.root).querySelectorAll('a')).toHaveLength(2);
    const locked = fixture({ current: '5', locked: '1' });
    expect(stepsNav(locked.root).querySelectorAll('a')).toHaveLength(0);
    expect(stepItems(locked.root).map(stepState).slice(0, 4)).toEqual([
      'Submitted',
      'Submitted',
      'Submitted',
      'Submitted',
    ]);
  });
});
