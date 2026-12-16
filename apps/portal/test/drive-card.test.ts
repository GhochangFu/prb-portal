// @vitest-environment jsdom
// The drive card of the Advertisements list in layout A (R1-62, revamp §6.5): 1 overall
// eligibility badge under the name, the compact card, the grid of the list, and the page title.
import type { DriveListItem, DriveRuleItem, Overall } from '@prb/eligibility';
import { formatDateTime, t } from '@prb/ui';
import { cleanup, render } from '@testing-library/react';
import { createElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { driveItem } from './apply-fixtures.js';

vi.mock('next/headers', () => ({
  cookies: () => Promise.resolve({ get: () => undefined }),
}));
vi.mock('next/navigation', () => ({
  redirect: (url: string) => {
    throw new Error(`redirect ${url}`);
  },
}));

const { DriveCard } = await import('../components/drives/DriveCard.js');
const drivesScreen = await import('../components/drives/DrivesScreen.js');
const { DrivesScreen } = drivesScreen;

const CODE = 'wbp_cons_2024';

const AGE: DriveRuleItem = {
  ruleId: 'age',
  outcome: 'meets',
  reason: null,
  text: { en: 'Age on 1 January 2024: 18 to 30 years', bn: '১ জানুয়ারি ২০২৪ তারিখে বয়স' },
  value: { en: 'You are 28 years 6 months 17 days', bn: 'আপনার বয়স ২৮ বছর' },
};

/** The item of each overall result (a) to (d) of TC-R1-62-03. */
function itemOf(overall: Overall): DriveListItem {
  switch (overall) {
    case 'eligible':
      return driveItem(CODE, { eligibility: { overall, missingSections: [], rules: [AGE] } });
    case 'not_eligible':
      return driveItem(CODE, {
        eligibility: {
          overall,
          missingSections: [],
          rules: [{ ...AGE, outcome: 'does_not_meet', reason: 'over_age' }],
        },
        canStart: false,
      });
    case 'unknown':
      return driveItem(CODE, {
        eligibility: {
          overall,
          missingSections: [],
          rules: [
            {
              ruleId: 'post_gender',
              outcome: 'unknown',
              reason: 'depends_on_form',
              text: { en: 'The post fits your gender', bn: 'পদ' },
              value: null,
            },
          ],
        },
      });
    case 'profile_incomplete':
      return driveItem(CODE, {
        eligibility: { overall, missingSections: ['address'], rules: [] },
        fee: null,
        canStart: false,
      });
  }
}

function card(lang: 'en' | 'bn', drive: DriveListItem): HTMLElement {
  const view = render(createElement(DriveCard, { lang, drive }));
  const article = view.container.querySelector('article');
  if (article === null) throw new Error('no article');
  return article;
}

afterEach(() => {
  cleanup();
});

const OVERALLS: readonly Overall[] = ['eligible', 'not_eligible', 'unknown', 'profile_incomplete'];
const EN_TEXTS = [
  'You can apply',
  'You cannot apply',
  'Checked in the application form',
  'Complete your profile',
];

describe('the drive card in layout A', () => {
  it('TC-R1-62-03 the eligibility badge of each overall result', () => {
    for (const lang of ['en', 'bn'] as const) {
      const tones: string[] = [];
      for (const [index, overall] of OVERALLS.entries()) {
        const label = `${lang} ${overall}`;
        const article = card(lang, itemOf(overall));
        const badges = article.querySelectorAll('.rb-badge');
        expect(badges, label).toHaveLength(1);
        const badge = badges[0] as HTMLElement;
        const holder = badge.parentElement;
        expect(holder?.tagName, label).toBe('P');
        expect(holder?.classList.contains('rb-drive-badge'), label).toBe(true);
        expect(article.querySelector('h2')?.nextElementSibling, label).toBe(holder);
        const text = badge.textContent;
        if (lang === 'en') {
          expect(text, label).toBe(EN_TEXTS[index]);
        } else {
          expect(text, label).toBe(t('bn', `drives.badge.${overall}`));
          expect(text, label).not.toMatch(/[A-Za-z]/);
        }
        const svgs = badge.querySelectorAll('svg');
        expect(svgs, label).toHaveLength(1);
        expect(badge.firstElementChild, label).toBe(svgs[0]);
        expect(badge.firstChild, label).toBe(svgs[0]);
        expect(svgs[0]?.getAttribute('aria-hidden'), label).toBe('true');
        expect(
          Array.from(badge.childNodes).some(
            (node) => node.nodeType === Node.TEXT_NODE && (node.textContent ?? '').trim() !== '',
          ),
          label,
        ).toBe(true);
        const tone = Array.from(badge.classList).find((name) => name.startsWith('rb-badge-'));
        tones.push(tone ?? '');
        const checks = article.querySelector('.rb-checks');
        if (overall === 'profile_incomplete') {
          expect(checks, label).toBeNull();
        } else {
          expect(checks, label).not.toBeNull();
          expect(
            badge.compareDocumentPosition(checks as Node) & Node.DOCUMENT_POSITION_FOLLOWING,
            label,
          ).not.toBe(0);
        }
        for (const name of ['rb-card', 'rb-compact', 'rb-drive-card']) {
          expect(article.classList.contains(name), `${label} ${name}`).toBe(true);
        }
        const markup = article.outerHTML;
        for (const word of ['not_eligible', 'profile_incomplete', 'style=']) {
          expect(markup, `${label} ${word}`).not.toContain(word);
        }
        cleanup();
      }
      expect(tones).toEqual([
        'rb-badge-success',
        'rb-badge-danger',
        'rb-badge-info',
        'rb-badge-warning',
      ]);
      expect(new Set(tones).size).toBe(4);
    }
  });

  it('TC-R1-62-07 upcoming, zero-fee and no-fee cards', () => {
    const upcoming = driveItem(CODE, { window: 'upcoming', canStart: false });
    const cases: readonly (readonly [string, DriveListItem])[] = [
      ['(a)', upcoming],
      ['(b)', driveItem(CODE, { fee: { onlinePaise: 0 } })],
      ['(c)', driveItem(CODE, { fee: null })],
    ];
    for (const [label, item] of cases) {
      const article = card('en', item);
      const text = article.textContent;
      if (label === '(a)') {
        expect(article.querySelector('.rb-deadline')?.textContent, label).toBe(
          t('en', 'drives.opensOn', { date: formatDateTime(upcoming.opensAt, 'en') }),
        );
        expect(text, label).not.toContain('Start application');
      }
      if (label === '(b)') {
        expect(text, label).toContain(t('en', 'drives.noFee'));
        expect(text, label).toContain('Last date to apply: ');
        expect(text, label).not.toContain('₹');
      }
      if (label === '(c)') {
        expect(text, label).not.toContain('Fee for your category');
        expect(text, label).not.toContain('No fee');
      }
      expect(article.querySelectorAll('h2'), label).toHaveLength(1);
      const ids = article.querySelectorAll('.rb-id');
      expect(ids, label).toHaveLength(1);
      expect(ids[0]?.textContent, label).toBe(item.advertisementNo);
      expect(article.querySelectorAll('.rb-badge'), label).toHaveLength(1);
      cleanup();
    }
  });

  it('TC-R1-62-06 (unit) the notice is before the grid and outside it', () => {
    const incomplete = itemOf('profile_incomplete');
    const view = render(
      createElement(DrivesScreen, {
        lang: 'en',
        drives: [incomplete, { ...incomplete, driveCode: 'kp_cons_2024' }],
      }),
    );
    const notices = view.container.querySelectorAll('.rb-notice-warning');
    expect(notices).toHaveLength(1);
    const notice = notices[0] as HTMLElement;
    const grid = view.container.querySelector('.rb-drive-grid');
    expect(grid).not.toBeNull();
    expect(notice.closest('.rb-drive-grid')).toBeNull();
    expect(
      notice.compareDocumentPosition(grid as Node) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).not.toBe(0);
    const children = Array.from(grid?.children ?? []);
    expect(children).toHaveLength(2);
    for (const child of children) expect(child.tagName).toBe('ARTICLE');
    cleanup();

    const empty = render(createElement(DrivesScreen, { lang: 'en', drives: [] }));
    expect(empty.container.querySelector('.rb-drive-grid')).toBeNull();
    expect(empty.container.textContent).toContain(t('en', 'drives.empty'));
  });

  it('TC-R1-62-36 (unit) the title of the Advertisements page', () => {
    const { drivesMetadata } = drivesScreen as typeof drivesScreen & {
      drivesMetadata?: (lang: 'en' | 'bn') => { title?: unknown };
    };
    expect(typeof drivesMetadata).toBe('function');
    expect(drivesMetadata?.('en').title).toBe('Advertisements – WBPRB');
    expect(drivesMetadata?.('bn').title).toBe(`${t('bn', 'drives.title')} – WBPRB`);
  });
});
