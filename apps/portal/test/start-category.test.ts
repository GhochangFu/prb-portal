// @vitest-environment jsdom
// The pair Category of the start page strip (R1-67, revamp §6.2 item 2): 4 pairs when the drive
// list item has a category text, 3 pairs when it has none, in StartPanel and in
// ProfileNeededPanel, in English and Bengali. The 2 API files are mocks, as in
// apply-layout.test.ts.
import { categoryLabelOf, parseDriveListResponse, type DriveListItem } from '@prb/eligibility';
import { t, type Lang } from '@prb/ui';
import { cleanup, render } from '@testing-library/react';
import { createElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { driveFile, driveItem } from './apply-fixtures.js';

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

const { stripOfItem } = await import('../components/apply/steps.js');
const { StartPanel, ProfileNeededPanel } = await import('../components/apply/StartPanel.js');

const CODE = 'wbp_cons_2024';
const SC = { en: 'SC', bn: 'তফসিলি জাতি' };
const LANGS = ['en', 'bn'] as const;

afterEach(() => {
  cleanup();
});

function textOf(node: Element | null | undefined): string {
  return (node?.textContent ?? '').replace(/\s+/g, ' ').trim();
}

/** The [dt text, .rb-strip-value text] of each pair of the strip. */
function pairs(container: Element): [string, string][] {
  return [...container.querySelectorAll('dl.rb-strip > div')].map((pair) => [
    textOf(pair.querySelector('dt')),
    textOf(pair.querySelector('.rb-strip-value')),
  ]);
}

/** The pairs of StartPanel; ProfileNeededPanel gives the same pairs for the same item. */
function shownPairs(item: DriveListItem, lang: Lang): [string, string][] {
  const start = render(createElement(StartPanel, { lang, item }));
  const fromStart = pairs(start.container);
  cleanup();
  const needed = render(
    createElement(ProfileNeededPanel, { lang, item, missingSections: ['education'] }),
  );
  expect(pairs(needed.container), `ProfileNeededPanel ${lang}`).toStrictEqual(fromStart);
  cleanup();
  return fromStart;
}

/** The item of a drive list answer with no key categoryLabel (an older API), after the check. */
function olderItem(): DriveListItem {
  const raw: Record<string, unknown> = { ...driveItem(CODE) };
  delete raw.categoryLabel;
  const parsed = parseDriveListResponse({ drives: [raw] });
  const item = parsed?.drives[0];
  if (item === undefined) throw new Error('the check refused the older answer');
  return item;
}

describe('the pair Category of the start page strip (R1-67)', () => {
  it('TC-R1-67-10 4 pairs or 3 pairs in StartPanel and ProfileNeededPanel', () => {
    // (a) A category text: 4 pairs.
    const withSC = driveItem(CODE, { categoryLabel: SC });
    for (const lang of LANGS) {
      const shown = shownPairs(withSC, lang);
      expect(
        shown.map(([label]) => label),
        lang,
      ).toStrictEqual([
        t(lang, 'frame.advtNo'),
        t(lang, 'frame.category'),
        t(lang, 'frame.fee'),
        t(lang, 'strip.lastDate'),
      ]);
      expect(shown[1], lang).toStrictEqual([t(lang, 'frame.category'), SC[lang]]);
    }
    expect(t('bn', 'frame.category')).toBe('শ্রেণি');
    expect(shownPairs(withSC, 'en').map(([label]) => label)).toStrictEqual([
      'Advt. no.',
      'Category',
      'Fee',
      'Last date',
    ]);
    expect(stripOfItem(withSC, 'en').category).toBe('SC');
    expect(stripOfItem(withSC, 'bn').category).toBe('তফসিলি জাতি');

    // (b) null and (c) no key (an older answer after the check): 3 pairs.
    for (const item of [driveItem(CODE, { categoryLabel: null }), olderItem()]) {
      expect(item.categoryLabel).toBeNull();
      for (const lang of LANGS) {
        const shown = shownPairs(item, lang);
        expect(
          shown.map(([label]) => label),
          lang,
        ).toStrictEqual([t(lang, 'frame.advtNo'), t(lang, 'frame.fee'), t(lang, 'strip.lastDate')]);
        expect(
          shown.every(([, value]) => value !== ''),
          lang,
        ).toBe(true);
        expect(stripOfItem(item, lang).category, lang).toBeUndefined();
      }
    }

    // (d) (a) with a fee of 0: 3 pairs, no Fee pair (R1-151).
    const free = driveItem(CODE, { categoryLabel: SC, fee: { onlinePaise: 0 } });
    for (const lang of LANGS) {
      const shown = shownPairs(free, lang);
      expect(
        shown.map(([label]) => label),
        lang,
      ).toStrictEqual([
        t(lang, 'frame.advtNo'),
        t(lang, 'frame.category'),
        t(lang, 'strip.lastDate'),
      ]);
    }

    // A drive that is not open shows no strip.
    const upcoming = render(
      createElement(StartPanel, {
        lang: 'en',
        item: driveItem(CODE, { categoryLabel: SC, window: 'upcoming', canStart: false }),
      }),
    );
    expect(upcoming.container.querySelector('dl.rb-strip')).toBeNull();
    expect(textOf(upcoming.container)).toContain(t('en', 'apply.notOpen'));
  });

  it('TC-R1-67-12 (unit) the start page logs no candidate value', () => {
    const spies = (['log', 'info', 'warn', 'error', 'debug'] as const).map((name) =>
      vi.spyOn(console, name),
    );
    try {
      for (const categoryLabel of [SC, null]) {
        for (const lang of LANGS) {
          shownPairs(driveItem(CODE, { categoryLabel }), lang);
        }
      }
      for (const spy of spies) expect(spy).toHaveBeenCalledTimes(0);
    } finally {
      for (const spy of spies) spy.mockRestore();
    }
  });

  it('TC-R1-95-01 (portal) the EWS text is the text of the application form', () => {
    for (const code of [CODE, 'wbp_si_2024']) {
      const rules = driveFile(code).rules as Parameters<typeof categoryLabelOf>[0];
      const categoryLabel = categoryLabelOf(rules, 'EWS');
      const item = driveItem(CODE, { categoryLabel });
      for (const lang of LANGS) {
        expect(shownPairs(item, lang)[1]?.[1], `${code} ${lang}`).toBe(
          t(lang, 'apply.categoryEws'),
        );
      }
    }
  });
});
