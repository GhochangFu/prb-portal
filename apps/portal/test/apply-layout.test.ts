// @vitest-environment jsdom
// The application page in layout A (R1-59): the steps of the stepper from the draft, the values
// of the application strip, the read-only view of a drive that is not open, and the side column.
// The 2 API files are mocks, as in apply-page.test.ts.
import type { DraftView } from '@prb/application/form';
import type { DriveListItem } from '@prb/eligibility';
import { HorizontalStepper, formatNumber, t, type StepperStep } from '@prb/ui';
import { cleanup, fireEvent, render, waitFor } from '@testing-library/react';
import { createElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { draftView, driveItem } from './apply-fixtures.js';

const router = vi.hoisted(() => ({ refresh: vi.fn(), push: vi.fn(), replace: vi.fn() }));
vi.mock('next/headers', () => ({
  cookies: () => Promise.resolve({ get: () => undefined }),
}));
vi.mock('next/navigation', () => ({
  redirect: (url: string) => {
    throw new Error(`redirect ${url}`);
  },
  notFound: () => {
    throw new Error('not found');
  },
  useRouter: () => router,
}));
vi.mock('../lib/candidate-api.server.js', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  loadDraft: vi.fn(),
  loadDrives: vi.fn(),
  loadProfile: vi.fn(),
  loadAccount: vi.fn(),
}));
vi.mock('../lib/candidate-api.client.js', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  startDraft: vi.fn(),
  saveDraftSection: vi.fn(),
}));

const { stepperStepsOf, stepPositionOf } = await import('../components/apply/steps.js');
const { ApplyScreen } = await import('../components/apply/ApplyScreen.js');
const { rowsOf } = await import('../components/drives/rows.js');
const { ruleText } = await import('../components/home/texts.js');
const { ruleRowText } = await import('../components/apply/messages.js');
const { StartPanel, ProfileNeededPanel } = await import('../components/apply/StartPanel.js');
const client = await import('../lib/candidate-api.client.js');
const startDraft = vi.mocked(client.startDraft);

const CODE = 'wbp_cons_2024';
const H = (id: string): string => `/drives/wbp_cons_2024/apply?section=${id}`;
/** The 2 upload declarations at the current text version (R1-60 P19). */
const BOTH_DECLARATIONS: DraftView['declarations'] = {
  photo: {
    textKey: 'upload.declaration.photo',
    textVersion: 1,
    lang: 'en',
    tickedAt: '2024-03-10T06:30:00.000Z',
  },
  signature: {
    textKey: 'upload.declaration.signature',
    textVersion: 1,
    lang: 'en',
    tickedAt: '2024-03-10T06:30:00.000Z',
  },
};
type State = 'complete' | 'incomplete' | 'not_started';

function withSections(states: readonly State[], changes: Partial<DraftView> = {}): DraftView {
  const view = draftView(CODE);
  return draftView(CODE, {
    sections: view.form.sections.map((section, index) => ({
      id: section.id,
      state: states[index] ?? 'not_started',
    })),
    ...changes,
  });
}

function allChecked(view: DraftView): DraftView {
  return {
    ...view,
    files: view.files.map((file) => ({
      ...file,
      state: 'checked' as const,
      sizeBytes: 20000,
      contentType: 'image/jpeg',
    })),
  };
}

function shape(steps: readonly StepperStep[]): [string, boolean, string | undefined][] {
  return steps.map((step) => [step.state, step.current === true, step.href]);
}

function checkOneCurrent(steps: readonly StepperStep[]): void {
  expect(steps.filter((step) => step.current === true)).toHaveLength(1);
  const page = render(createElement(HorizontalStepper, { lang: 'en', steps }));
  expect(page.container.querySelectorAll('[aria-current="step"]')).toHaveLength(1);
  cleanup();
}

function screen(view: DraftView, lang: 'en' | 'bn' = 'en', sectionParam?: string) {
  return render(createElement(ApplyScreen, { lang, view, sectionParam }));
}

function withCategory(category: string, changes: Partial<DraftView> = {}): DraftView {
  const view = draftView(CODE);
  return draftView(CODE, { values: { ...view.values, category }, ...changes });
}

function textOf(node: Element | null | undefined): string {
  return (node?.textContent ?? '').replace(/\s+/g, ' ').trim();
}

beforeEach(() => {
  vi.stubGlobal(
    'fetch',
    vi.fn(() => Promise.reject(new Error('no fetch in this test'))),
  );
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  vi.unstubAllGlobals();
});

describe('the stepper of the application page', () => {
  it('TC-R1-59-18 (review) mapping of the draft states to the stepper', () => {
    // (a)
    const a = withSections(['complete', 'not_started', 'not_started']);
    const stepsA = stepperStepsOf(a, 'service', 'en');
    expect(shape(stepsA)).toEqual([
      ['completed', false, H('personal')],
      ['inProgress', true, undefined],
      ['notStarted', false, undefined],
      ['notStarted', false, undefined],
      ['locked', false, undefined],
    ]);
    checkOneCurrent(stepsA);
    expect(stepPositionOf(a, 'service')).toEqual({ step: 2, total: 5 });

    // (b)
    const b = withSections(['complete', 'complete', 'complete']);
    const stepsB = stepperStepsOf(b, 'personal', 'en');
    expect(shape(stepsB)).toEqual([
      ['completed', true, undefined],
      ['completed', false, H('service')],
      ['completed', false, H('education')],
      ['notStarted', false, undefined],
      ['locked', false, undefined],
    ]);
    checkOneCurrent(stepsB);

    // (c)
    const c = withSections(['complete', 'incomplete', 'not_started']);
    const stepsC = stepperStepsOf(c, 'education', 'en');
    // OQ1, owner answer of 2026-12-15 (PR #80): a step in progress that is not current is a link.
    expect(shape(stepsC)[1]).toEqual(['inProgress', false, H('service')]);
    expect(shape(stepsC)[2]).toEqual(['inProgress', true, undefined]);
    checkOneCurrent(stepsC);

    // (d) R1-60 P19 (X8): the upload step needs the 2 declarations too.
    const d = allChecked(
      withSections(['complete', 'complete', 'complete'], { declarations: BOTH_DECLARATIONS }),
    );
    const stepsD = stepperStepsOf(d, 'uploads', 'en');
    expect(shape(stepsD)[3]).toEqual(['completed', true, undefined]);
    // R1-16 (revamp §6.2 item 3): each step complete, so step 5 is not locked.
    expect(shape(stepsD)[4]).toEqual(['notStarted', false, undefined]);
    checkOneCurrent(stepsD);
    expect(stepPositionOf(d, 'uploads')).toEqual({ step: 4, total: 5 });

    // (e)
    const e = withSections(['complete', 'complete', 'complete'], {
      files: [],
      declarations: BOTH_DECLARATIONS,
    });
    const stepsE = stepperStepsOf(e, 'education', 'en');
    expect(shape(stepsE)[3]).toEqual(['completed', false, H('uploads')]);
    // R1-16 (revamp §6.2 item 3): each step complete, so step 5 is not locked.
    expect(shape(stepsE)[4]).toEqual(['notStarted', false, undefined]);
    checkOneCurrent(stepsE);

    // (f)
    const stepsF = stepperStepsOf(a, 'service', 'bn');
    expect(stepsF.map((step) => step.name)).toEqual([
      'ব্যক্তিগত তথ্য',
      'পরিষেবা',
      'শিক্ষা',
      t('bn', 'upload.stepTitle'),
      t('bn', 'apply.step.preview'),
    ]);
    for (const step of stepsF) {
      if (step.href !== undefined) expect(step.href.startsWith('/bn/drives/')).toBe(true);
    }
    expect(stepsF.filter((step) => step.href !== undefined)).toHaveLength(1);
    checkOneCurrent(stepsF);
  });
});

/** A draft with a form of n sections (the sections of the drive file, then sections of the test). */
function withSectionCount(n: number, states: readonly State[]): DraftView {
  const view = draftView(CODE);
  const all = [
    ...view.form.sections,
    { id: 'extra_a', title: { en: 'Extra A', bn: 'অতিরিক্ত ক' } },
    { id: 'extra_b', title: { en: 'Extra B', bn: 'অতিরিক্ত খ' } },
  ];
  const sections = all.slice(0, n);
  const ids = sections.map((section) => section.id);
  const extra = ids
    .filter((id) => id.startsWith('extra_'))
    .map((id): DraftView['form']['fields'][number] => ({
      id: `question_${id}`,
      section: id,
      type: 'yes_no',
      required: true,
      label: { en: 'Question', bn: 'প্রশ্ন' },
    }));
  const form = {
    sections,
    fields: [...view.form.fields.filter((field) => ids.includes(field.section)), ...extra],
    crossFieldRules: n === 1 ? [] : view.form.crossFieldRules,
  };
  return allChecked(
    draftView(CODE, {
      form,
      sections: form.sections.map((section, index) => ({
        id: section.id,
        state: states[index] ?? 'complete',
      })),
      declarations: BOTH_DECLARATIONS,
    }),
  );
}

describe('the head and the stepper of the condensed application steps', () => {
  // 1 test for each language and count: the whole matrix in 1 test was too slow on a busy runner.
  it.each([
    ['en', 1],
    ['en', 3],
    ['en', 5],
    ['bn', 1],
    ['bn', 3],
    ['bn', 5],
  ] as const)(
    'TC-R1-97-65 the stepper has the sections of the file and 2 more steps (%s, %i sections)',
    (lang, n) => {
      const stateWords = ['completed', 'inProgress', 'notStarted'].map((state) =>
        t(lang, `frame.${state as 'completed' | 'inProgress' | 'notStarted'}`),
      );
      for (const at of new Set([0, Math.floor(n / 2), n - 1])) {
        // The sections before the current step are complete, the others are not started.
        const states = Array.from({ length: n }, (_, index): State =>
          index < at ? 'complete' : 'not_started',
        );
        const view = withSectionCount(n, states);
        const label = `${lang} ${String(n)} sections, step ${String(at + 1)}`;
        const { container } = screen(view, lang, view.form.sections[at]?.id);
        const items = [...container.querySelectorAll('.rb-hstepper-list > li')];
        expect(
          items.map((item) => textOf(item.querySelector('.rb-hstep-name'))),
          label,
        ).toEqual([
          ...view.form.sections.map((section) => section.title[lang]),
          t(lang, 'upload.stepTitle'),
          t(lang, 'apply.step.preview'),
        ]);
        const current = items.filter((item) => item.getAttribute('aria-current') === 'step');
        expect(current, label).toEqual([items[at]]);
        for (const [index, item] of items.entries()) {
          const word = textOf(item.querySelector('.rb-hstep-state'));
          const link = item.querySelector('a')?.getAttribute('href') ?? undefined;
          const where = `${label} item ${String(index + 1)}`;
          // The upload step is complete in this draft (the files and the 2 declarations).
          const done = index < at || index === n;
          const id = index === n ? 'uploads' : view.form.sections[index]?.id;
          const prefix = lang === 'bn' ? '/bn' : '';
          expect(link, where).toBe(done ? `${prefix}${H(id ?? '')}` : undefined);
          if (index === n + 1) expect(word, where).toBe(t(lang, 'stepper.locked'));
          else expect(word, where).toBe(stateWords[done ? 0 : index === at ? 1 : 2]);
        }
        const [step, total] = [formatNumber(at + 1, lang), formatNumber(n + 2, lang)];
        expect(textOf(container.querySelector('.rb-stepcard-step')), label).toBe(
          t(lang, 'frame.stepOf', { n: step, total }),
        );
        expect(textOf(container.querySelector('.rb-hstepper-line > span')), label).toBe(
          t(lang, 'frame.progress', {
            n: step,
            total,
            step: view.form.sections[at]?.title[lang] ?? '',
          }),
        );
        cleanup();
      }
      // Each section is complete: the preview is not locked, and it is not a link as before.
      const done = withSectionCount(n, []);
      const last = screen(done, lang, done.form.sections[0]?.id).container.querySelector(
        '.rb-hstepper-list > li:last-child',
      );
      expect(textOf(last?.querySelector('.rb-hstep-state'))).toBe(t(lang, 'frame.notStarted'));
      expect(last?.querySelector('a')).toBeNull();
      cleanup();
    },
  );

  it('TC-R1-97-66 (unit) the values of the profile are in 1 read card, the answers are not', () => {
    const base = draftView(CODE);
    // The field ews is a question here, so that the step has the 2 groups.
    const view = draftView(CODE, {
      fromProfile: base.fromProfile.filter((id) => id !== 'ews'),
    });
    const { container } = screen(view, 'en', 'personal');
    const cards = container.querySelectorAll('.rb-stepcard-body > .rb-readcard');
    expect(cards).toHaveLength(1);
    const card = cards[0];
    expect(textOf(card?.querySelector('h3'))).toBe('From your profile');
    expect(card?.querySelector('a')?.getAttribute('href')).toBe('/profile');
    expect(card?.querySelectorAll('.rb-rofield')).toHaveLength(4);
    expect(card?.querySelector('input, select, textarea')).toBeNull();
    expect(container.querySelectorAll('.rb-rofield')).toHaveLength(4);
    cleanup();
    // A line does not end before the slash of the drive name. The text is the same.
    for (const [lang, together] of [
      ['en', /Constable \/$/],
      ['bn', /কনস্টেবল \/$/],
    ] as const) {
      const page = screen(view, lang, 'personal').container;
      const names = page.querySelectorAll('h1, .rb-breadcrumb [aria-current]');
      expect(names).toHaveLength(2);
      for (const name of names) {
        expect(name.querySelector('.rb-namepart')?.textContent).toMatch(together);
        expect(name.textContent).toBe(view.names[lang]);
      }
      cleanup();
    }
    // A step with no value of the profile has no read card.
    expect(screen(view, 'en', 'service').container.querySelector('.rb-readcard')).toBeNull();
  });
});

describe('the application strip of the page', () => {
  function pairs(container: HTMLElement): [string, string][] {
    const strip = container.querySelector('dl.rb-strip');
    expect(strip).not.toBeNull();
    return [...(strip?.children ?? [])].map((pair) => [
      textOf(pair.querySelector('dt')),
      textOf(pair.querySelector('.rb-strip-value')),
    ]);
  }

  it('TC-R1-59-12 (gate) a fee that is not whole rupees shows its paise and does not throw', () => {
    const page = screen(withCategory('G', { fee: { onlinePaise: 17050 } }));
    expect(pairs(page.container)[2]).toEqual(['Fee', '₹170.50']);
    cleanup();
  });

  it('TC-R1-59-12 strip values come from the draft', () => {
    // (a)
    let page = screen(withCategory('G', { fee: { onlinePaise: 17000 } }));
    expect(pairs(page.container)).toEqual([
      ['Advt. no.', 'CONLADYCON24'],
      ['Category', 'General'],
      ['Fee', '₹170'],
      ['Last date', '5 April 2024, 11:59 pm'],
    ]);
    const items = [...(page.container.querySelector('dl.rb-strip')?.children ?? [])];
    expect(items.map((item) => item.classList.contains('rb-strip-warning'))).toEqual([
      false,
      false,
      false,
      true,
    ]);
    cleanup();

    // (b)
    page = screen(withCategory('C', { fee: { onlinePaise: 2000 } }));
    expect(pairs(page.container)[1]).toEqual(['Category', 'SC']);
    expect(pairs(page.container)[2]).toEqual(['Fee', '₹20']);
    cleanup();

    // (c)
    page = screen(withCategory('G', { fee: null }));
    expect(pairs(page.container).map(([label]) => label)).toEqual([
      'Advt. no.',
      'Category',
      'Last date',
    ]);
    cleanup();

    // (d)
    page = screen(withCategory('G'), 'bn');
    let bn = pairs(page.container);
    expect(bn[1]?.[1]).toBe('সাধারণ');
    expect(bn[2]?.[1]).toBe('₹১৭০');
    expect(bn[3]?.[1]).not.toMatch(/[0-9]/);
    expect(textOf(page.container.querySelector('dl.rb-strip .rb-id'))).toBe('CONLADYCON24');
    cleanup();
    page = screen(withCategory('C'), 'bn');
    bn = pairs(page.container);
    expect(bn[1]?.[1]).toBe('তফসিলি জাতি');
  });
});

describe('the read-only view', () => {
  it('TC-R1-59-43 window not open yet: read-only view', () => {
    for (const [lang, text] of [
      ['en', 'This drive is not open for applications.'],
      ['bn', t('bn', 'apply.notOpen')],
    ] as const) {
      const page = screen(draftView(CODE, { window: 'upcoming' }), lang);
      const { container } = page;
      expect(container.textContent).toContain(text);
      expect(container.querySelectorAll('h1')).toHaveLength(1);
      expect(container.querySelectorAll('dl.rb-strip')).toHaveLength(1);
      expect(container.querySelector('form')).toBeNull();
      expect(container.querySelector('input')).toBeNull();
      expect(page.queryByRole('button', { name: 'Save and continue' })).toBeNull();
      expect(container.querySelectorAll('[aria-current="step"]')).toHaveLength(1);
      const items = container.querySelectorAll('.rb-hstepper li');
      expect(items[4]?.getAttribute('data-state')).toBe('locked');
      cleanup();
    }
  });
});

describe('the side column of the page', () => {
  it('TC-R1-59-29 TC-R1-97-76 (unit) a view with 0 rules has no Eligibility check card and keeps the Help card', () => {
    const base = draftView(CODE);
    let page = screen({ ...base, eligibility: { ...base.eligibility, rules: [] } });
    const headings = () => [...page.container.querySelectorAll('h2')].map((h) => textOf(h));
    expect(headings()).not.toContain('Eligibility check');
    expect(page.container.querySelector('table')).toBeNull();
    expect(headings()).toContain('Help');
    const help = [...page.container.querySelectorAll('section')].find(
      (section) => textOf(section.querySelector('h2')) === 'Help',
    );
    expect(help?.querySelectorAll('a')).toHaveLength(4);
    cleanup();

    page = screen(base);
    expect(headings()).toContain('Eligibility check');
    const expected = rowsOf(base.eligibility.rules, 'en').map((row, index) => {
      const rule = base.eligibility.rules[index];
      return rule === undefined ? row.rule : ruleRowText('en', rule);
    });
    expect(expected[0]).toBe('Age on 1 January 2024: 18 to 30 years');
    const rows = [...page.container.querySelectorAll('table tbody tr')];
    expect(rows).toHaveLength(2);
    rows.forEach((row, index) => {
      const th = row.querySelector('th');
      const own = [...(th?.childNodes ?? [])]
        .filter((node) => node.nodeType === Node.TEXT_NODE)
        .map((node) => node.textContent)
        .join('');
      // R1-97: a date and a number with its unit have a no-break space.
      expect(own).toBe(ruleText(expected[index] ?? ''));
    });
    expect(expected[1]).toContain('3');
    expect(rows[0]?.querySelector('th')?.textContent).toContain('1\u00a0January\u00a02024');
    expect(page.container.querySelector('#rb-apply-eligibility')).toBeNull();
  });
});

describe('the start page', () => {
  async function pressStart(lang: 'en' | 'bn') {
    const page = render(createElement(StartPanel, { lang, item: driveItem() }));
    const button = page.getByRole('button', { name: t(lang, 'apply.start.button') });
    await waitFor(() => {
      expect(button.hasAttribute('disabled')).toBe(false);
    });
    fireEvent.click(button);
    await waitFor(() => {
      expect(startDraft).toHaveBeenCalledTimes(1);
    });
    return page;
  }

  it('TC-R1-59-55 (unit) (review) the page goes to the step that startDraft gives', async () => {
    startDraft.mockResolvedValue({ status: 'started', step: 'uploads' });
    await pressStart('en');
    await waitFor(() => {
      expect(router.refresh).toHaveBeenCalledTimes(1);
    });
    expect(router.push.mock.calls).toEqual([['/drives/wbp_cons_2024/apply?section=uploads']]);
    cleanup();
    vi.clearAllMocks();
  });

  it('TC-R1-59-03 (unit) after the start the page goes to the first step', async () => {
    const started = { status: 'started' as const, step: 'personal' };
    for (const [lang, href] of [
      ['en', '/drives/wbp_cons_2024/apply?section=personal'],
      ['bn', '/bn/drives/wbp_cons_2024/apply?section=personal'],
    ] as const) {
      startDraft.mockResolvedValue(started);
      await pressStart(lang);
      await waitFor(() => {
        expect(router.refresh).toHaveBeenCalledTimes(1);
      });
      expect(router.push.mock.calls).toEqual([[href]]);
      expect(router.push.mock.invocationCallOrder[0]).toBeLessThan(
        router.refresh.mock.invocationCallOrder[0] ?? 0,
      );
      cleanup();
      vi.clearAllMocks();
    }

    startDraft.mockResolvedValue({ status: 'started', step: null });
    await pressStart('en');
    await waitFor(() => {
      expect(router.refresh).toHaveBeenCalledTimes(1);
    });
    expect(router.push).not.toHaveBeenCalled();
    cleanup();
    vi.clearAllMocks();

    startDraft.mockResolvedValue({ status: 'failed' });
    const failed = await pressStart('en');
    await waitFor(() => {
      expect(failed.container.textContent).toContain(
        'We could not start the application. Try again.',
      );
    });
    expect(router.push).not.toHaveBeenCalled();
    expect(router.refresh).not.toHaveBeenCalled();
  });

  it('TC-R1-97-68 (unit) the start card has a head, 1 body and a foot only with the button', () => {
    const show = (changes: Parameters<typeof driveItem>[1]) => {
      cleanup();
      const page = render(
        createElement(StartPanel, { lang: 'en', item: driveItem(CODE, changes) }),
      );
      const card = page.container.querySelector('section.rb-start');
      expect(card?.classList.contains('rb-compact')).toBe(true);
      expect([...(card?.children ?? [])].slice(0, 2).map((part) => part.className)).toEqual([
        '',
        'rb-start-body',
      ]);
      expect(textOf(card?.children[0])).toBe('Start your application');
      expect(textOf(card?.children[1])).toContain(t('en', 'apply.start.lead'));
      return { card, foot: card?.querySelector(':scope > .rb-start-foot') ?? null };
    };
    const { eligibility } = driveItem();
    const open = show({ canStart: true });
    expect(open.card?.querySelector('.rb-start-body table')).not.toBeNull();
    expect(open.card?.querySelector('tbody')?.textContent).toContain('1\u00a0January\u00a02024');
    expect(textOf(open.foot)).toBe('Start application');
    expect(open.card?.lastElementChild).toBe(open.foot);

    const no = show({ canStart: false, eligibility: { ...eligibility, overall: 'not_eligible' } });
    expect(textOf(no.card)).toContain('You cannot apply to this advertisement.');
    expect(no.foot).toBeNull();

    const missing = show({
      canStart: false,
      eligibility: {
        ...eligibility,
        overall: 'profile_incomplete',
        missingSections: ['address'],
      },
    });
    expect(textOf(missing.card)).toContain('Your profile is not complete');
    expect(missing.card?.querySelector('table')).toBeNull();
    expect(missing.foot).toBeNull();
    cleanup();

    // The pages with no card have the condensed head of the inner pages.
    const soon = render(
      createElement(StartPanel, { lang: 'en', item: driveItem(CODE, { window: 'upcoming' }) }),
    );
    expect(soon.container.querySelector('.rb-inner-head h1')).not.toBeNull();
    expect(soon.container.textContent).toContain(t('en', 'apply.notOpen'));
    expect(soon.container.querySelector('button')).toBeNull();
  });

  it('TC-R1-121-05 the start page of a drive that is not open has a link to the advertisements', () => {
    for (const [lang, href] of [
      ['en', '/drives'],
      ['bn', '/bn/drives'],
    ] as const) {
      const linksOf = (item: DriveListItem | undefined) => {
        const { container } = render(createElement(StartPanel, { lang, item }));
        const found = [...container.querySelectorAll('.rb-notice a')].map((link) => [
          textOf(link),
          link.getAttribute('href'),
        ]);
        cleanup();
        return found;
      };
      const wanted = [[t(lang, 'applications.empty.action'), href]];
      expect(linksOf(driveItem(CODE, { window: 'upcoming', canStart: false })), lang).toEqual(
        wanted,
      );
      expect(linksOf(undefined), lang).toEqual(wanted);
      expect(linksOf(driveItem()), lang).toEqual([]);
    }
    expect(t('en', 'applications.empty.action')).toBe('See the advertisements');
  });

  it('TC-R1-59-08 (panel) a draft with a profile that is not complete', () => {
    const page = render(
      createElement(ProfileNeededPanel, {
        lang: 'en',
        item: driveItem(),
        missingSections: ['address', 'education'],
      }),
    );
    expect([...page.container.querySelectorAll('h1')].map((h) => textOf(h))).toEqual([
      'WBP Constable / Lady Constable 2024',
    ]);
    // The title line of layout A: the breadcrumb and the strip (not the page header of main).
    expect(page.container.querySelector('.rb-la-title .rb-strip')).not.toBeNull();
    expect(page.container.querySelector('.rb-breadcrumb')).not.toBeNull();
    const notice = page.container.querySelector('.rb-notice');
    expect(textOf(notice)).toMatch(
      /^Your profile is not complete\. Complete these sections to see if you can apply:/,
    );
    expect(textOf(notice)).toContain('Address');
    expect(textOf(notice)).toContain('Education');
    expect(notice?.querySelector('a[href="/profile"]')).not.toBeNull();
    expect(page.container.querySelector('form')).toBeNull();
    expect(page.queryByRole('button', { name: 'Save and continue' })).toBeNull();
  });
});
