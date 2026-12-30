// @vitest-environment jsdom
// R1-151 points 2 and 4: a text with "pay" only for a known fee above 0, and no fee text for a fee of
// 0 on the card of the list and in the strip of the application pages.
import type { PublicDrive } from '@prb/eligibility';
import type { ApplicationListItem } from '@prb/summary/applications-response';
import { type Lang, t } from '@prb/ui';
import { cleanup, render } from '@testing-library/react';
import { createElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { DashboardData } from '../components/dashboard/data.js';
import { adAt, testAd } from './advertisement-fixtures.js';
import { draftView, driveItem } from './apply-fixtures.js';
import { C2, C3, D4_FACTS, testDrive, viewAt } from './home-fixtures.js';

vi.mock('next/headers', () => ({
  cookies: () => Promise.resolve({ get: () => undefined }),
}));
vi.mock('next/navigation', () => ({
  useRouter: () => ({ refresh: vi.fn(), push: vi.fn(), replace: vi.fn() }),
  redirect: (url: string) => {
    throw new Error(`redirect ${url}`);
  },
  notFound: () => {
    throw new Error('not found');
  },
}));

const { AdvertScreen } = await import('../components/advert/AdvertScreen.js');
const { ApplyHead } = await import('../components/apply/ApplyFrame.js');
const { stripOfItem, stripOfView } = await import('../components/apply/steps.js');
const { Dates } = await import('../components/dashboard/Dates.js');
const { DriveCard } = await import('../components/drives/DriveCard.js');
const { lastStepKeyOf } = await import('../components/home/view.js');

afterEach(cleanup);

const LANGS: readonly Lang[] = ['en', 'bn'];
const CODE = 'wbp_cons_2024';
const APPLY = { en: 'Last date to apply: ', bn: 'আবেদনের শেষ তারিখ: ' } as const;
const PAY = {
  en: 'Last date to apply and pay: ',
  bn: 'আবেদন ও ফি জমার শেষ তারিখ: ',
} as const;
const UR = { en: 'Unreserved (UR)', bn: 'অসংরক্ষিত (UR)' } as const;

const textOf = (element: Element | null): string =>
  (element?.textContent ?? '').replaceAll('\u00a0', ' ');

function card(lang: Lang, changes: Parameters<typeof driveItem>[1]): HTMLElement {
  cleanup();
  const { container } = render(
    createElement(DriveCard, { lang, drive: driveItem(CODE, { categoryLabel: UR, ...changes }) }),
  );
  return container;
}

describe('a text with "pay" only for a known fee above 0', () => {
  it('TC-R1-151-14 the last date on the card', () => {
    for (const lang of LANGS) {
      const dateOf = (fee: { onlinePaise: number } | null): string =>
        textOf(card(lang, { fee }).querySelector('.rb-deadline'));
      const plain = dateOf(null);
      expect(plain.startsWith(APPLY[lang]), plain).toBe(true);
      expect(dateOf({ onlinePaise: 0 })).toBe(plain);
      for (const onlinePaise of [1, 17_000]) {
        expect(dateOf({ onlinePaise })).toBe(plain.replace(APPLY[lang], PAY[lang]));
      }
    }
  });

  it('TC-R1-151-15 a profile that is not complete, and a drive that opens soon', () => {
    const eligibility = {
      overall: 'profile_incomplete' as const,
      missingSections: ['address' as const],
      rules: [],
    };
    for (const lang of LANGS) {
      const text = textOf(card(lang, { eligibility, fee: null, canStart: false }));
      expect(text).toContain(t(lang, 'drives.badge.profile_incomplete'));
      expect(text).not.toMatch(/\bpay\b|ফি(?!স)|Fee for your category|No fee/i);
      for (const fee of [null, { onlinePaise: 0 }, { onlinePaise: 17_000 }]) {
        const soon = card(lang, { window: 'upcoming', canStart: false, fee });
        const [label = ''] = t(lang, 'drives.opensOn').split('{date}');
        const line = textOf(soon.querySelector('.rb-deadline'));
        expect(line).toContain(label);
        expect(line).not.toContain(APPLY[lang]);
        expect(line).not.toContain(PAY[lang]);
      }
    }
  });

  it('TC-R1-151-16 the dates of 1 advertisement', () => {
    const [line] = testAd({}).fees;
    if (line === undefined) throw new Error('no fee line');
    const datesOf = (lang: Lang, paise: readonly (number | null)[]): string[] => {
      cleanup();
      const advertisement = adAt(
        testAd({ fees: paise.map((value) => ({ ...line, paise: value })) }),
        C2,
      );
      const { container } = render(
        createElement(AdvertScreen, { lang, signedIn: false, advertisement, now: new Date(C2) }),
      );
      return [...container.querySelectorAll('dt')].map(textOf);
    };
    for (const lang of LANGS) {
      for (const paise of [[], [0], [null], [null, 0]]) {
        const names = datesOf(lang, paise);
        expect(names, JSON.stringify(paise)).toContain(t(lang, 'advert.lastDate'));
        expect(names, JSON.stringify(paise)).not.toContain(t(lang, 'advert.lastDatePay'));
      }
      for (const paise of [[17_000], [0, 17_000], [null, 17_000]]) {
        expect(datesOf(lang, paise), JSON.stringify(paise)).toContain(
          t(lang, 'advert.lastDatePay'),
        );
      }
    }
  });

  it('TC-R1-151-17 (guard) step 4 of the home page', () => {
    const open = (...fees: readonly (number | null)[]): PublicDrive[] => {
      const view = viewAt(
        C3,
        fees.map((paise, index) =>
          testDrive(`t_${String(index)}`, {
            fee: paise === null ? null : { minPaise: paise, maxPaise: paise },
          }),
        ),
      );
      if (view.status !== 'ok') throw new Error('no view');
      return [...view.drives];
    };
    for (const drives of [open(), open(null, null), open(0, 0), open(null, 0)]) {
      expect(lastStepKeyOf(drives)).toBe('home.steps.4.body');
    }
    expect(lastStepKeyOf(open(17_000, 17_000))).toBe('home.steps.4.bodyFee');
    expect(lastStepKeyOf(open(0, 17_000))).toBe('home.steps.4.bodyFeeSome');
    expect(lastStepKeyOf(open(null, 17_000))).toBe('home.steps.4.bodyFeeSome');
  });

  it('TC-R1-151-18 (guard) the dates of the dashboard', () => {
    const view = viewAt(C3, D4_FACTS);
    if (view.status !== 'ok') throw new Error('no view');
    const textWith = (paymentState?: ApplicationListItem['paymentState']): string => {
      cleanup();
      const item: ApplicationListItem = {
        driveCode: CODE,
        names: driveItem(CODE).names,
        applicationNo: 'TN24000001',
        state: 'submitted',
        paymentState: paymentState ?? null,
        changedAt: '2024-03-09T05:50:00.000Z',
        nextAction: { kind: 'pay', inactive: true },
      };
      const data: DashboardData = {
        profile: { status: 'failed' },
        applications: { status: 'ok', value: paymentState === undefined ? [] : [item] },
        drives: { status: 'ok', value: [driveItem(CODE, { fee: null })] },
        clock: { status: 'ok', value: { nowMs: view.nowMs, drives: view.drives } },
        draft: null,
      };
      return textOf(render(createElement(Dates, { lang: 'en', data })).container);
    };
    const name = driveItem(CODE).names.en;
    expect(textWith()).toContain(`Last date to apply: ${name}`);
    expect(textWith()).not.toMatch(/\bpay\b/);
    expect(textWith('not_required')).not.toMatch(/\bpay\b/);
    expect(textWith('pending')).toContain(`Last date to pay the fee: ${name}`);
  });
});

describe('no fee text for a fee of 0', () => {
  it('TC-R1-151-36 the card of the list', () => {
    for (const lang of LANGS) {
      const free = card(lang, { fee: { onlinePaise: 0 } });
      expect(textOf(free)).not.toContain(t(lang, 'drives.noFee'));
      expect(textOf(free)).not.toContain('₹');
      expect(textOf(free)).toContain(UR[lang]);
      expect(free.querySelector('.rb-deadline')).not.toBeNull();
      const facts = [...free.querySelectorAll('.rb-drive-fact')];
      expect(facts).toHaveLength(1);
      expect(facts.map(textOf)).not.toContain('');
      expect(free.innerHTML).toBe(card(lang, { fee: null }).innerHTML);
    }
    expect(textOf(card('en', { fee: { onlinePaise: 2000 } }))).toContain(
      'Fee for your category: ₹20',
    );
    expect(textOf(card('bn', { fee: { onlinePaise: 2000 } }))).toContain('আপনার শ্রেণির ফি: ₹২০');
  });

  it('TC-R1-151-37 the strip of the application pages', () => {
    const pairsOf = (lang: Lang, onlinePaise: number, of: 'item' | 'view'): string[][] => {
      cleanup();
      const changes = { categoryLabel: UR, fee: { onlinePaise } };
      const strip =
        of === 'item'
          ? stripOfItem(driveItem(CODE, changes), lang)
          : stripOfView(draftView(CODE, changes), lang);
      const { container } = render(createElement(ApplyHead, { lang, name: 'Drive', strip }));
      expect(container.querySelectorAll('.rb-strip-sep')).toHaveLength(onlinePaise === 0 ? 2 : 3);
      return [...container.querySelectorAll('.rb-strip-item')].map((pair) => [
        textOf(pair.querySelector('dt')),
        textOf(pair.querySelector('.rb-strip-value')),
      ]);
    };
    for (const lang of LANGS) {
      for (const of of ['item', 'view'] as const) {
        const free = pairsOf(lang, 0, of);
        expect(free.map(([label]) => label)).toEqual([
          t(lang, 'frame.advtNo'),
          t(lang, 'frame.category'),
          t(lang, 'strip.lastDate'),
        ]);
        expect(JSON.stringify(free)).not.toContain('₹');
        const paid = pairsOf(lang, 17_050, of);
        expect(paid[2]).toEqual([t(lang, 'frame.fee'), lang === 'en' ? '₹170.50' : '₹১৭০.৫০']);
        expect(paid).toHaveLength(4);
      }
    }
  });

  it('TC-R1-151-38 no other page names a fee when each fee of the drive is 0', () => {
    const ad = (paise: readonly (number | null)[]): string => {
      cleanup();
      const known = paise.filter((value) => value !== null);
      const facts = testAd({
        fees: paise.map((value) => ({ who: null, paise: value })),
        fee:
          known.length === 0
            ? null
            : { minPaise: Math.min(...known), maxPaise: Math.max(...known) },
      });
      const props = { lang: 'en' as const, advertisement: adAt(facts, C2), signedIn: false };
      const page = render(createElement(AdvertScreen, { ...props, now: new Date(C2) }));
      return textOf(page.container);
    };
    for (const paise of [[], [0], [0, 0]]) expect(ad(paise)).not.toMatch(/\bfee\b|₹/i);
    // A drive with a fee for some candidates keeps each line of its table.
    expect(ad([0, 17_000])).toMatch(/No fee.*₹170/);
    expect(ad([null])).toContain('Not paid online');
    expect(t('en', 'submitted.complete')).toBe('Your application is complete.');
    expect(t('bn', 'submitted.complete')).not.toContain('ফি');
  });
});
