// @vitest-environment jsdom
// The home page (R1-97 Task A8) as the server renders it: the banner with the advertisement that
// closes first, the other open and upcoming drives, the steps, the notices and the files to keep
// ready.
import { type Lang, t } from '@prb/ui';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { PublicDrivesView } from '../lib/public-drives.server.js';
import {
  C0U,
  C2,
  C3,
  CE,
  D4_FACTS,
  T_EDIT,
  T_FREE,
  T_ONE,
  T_UP,
  testDrive,
  viewAt,
} from './home-fixtures.js';
import { C1, publicFacts } from './public-drives-fixtures.js';

const cookieJar = vi.hoisted(() => ({ token: undefined as string | undefined }));
vi.mock('next/headers', () => ({
  cookies: () =>
    Promise.resolve({
      get: (name: string) =>
        name === '__Host-prb_session' && cookieJar.token !== undefined
          ? { name, value: cookieJar.token }
          : undefined,
    }),
}));
vi.mock('../lib/public-drives.server.js', () => ({ loadPublicDrives: vi.fn() }));
vi.mock('../lib/account-api.server.js', () => ({ homeSessionUser: vi.fn() }));

const { HomeScreen } = await import('../components/home/HomeScreen.js');
const { homePage } = await import('../app/home-content.js');
const loadPublicDrives = vi.mocked(
  (await import('../lib/public-drives.server.js')).loadPublicDrives,
);
const homeSessionUser = vi.mocked((await import('../lib/account-api.server.js')).homeSessionUser);

const C0 = '2025-01-01T06:30:00.000Z';
/** The no-break space, which keeps a slash, a day or a time on the line of the word before it. */
const NBSP = '\u00a0';
const LANGS: readonly Lang[] = ['en', 'bn'];

function markupOf(lang: Lang, data: PublicDrivesView, signedIn = false): string {
  return renderToStaticMarkup(createElement(HomeScreen, { lang, signedIn, data }));
}

function show(lang: Lang, data: PublicDrivesView, signedIn = false): HTMLElement {
  const root = document.createElement('div');
  root.innerHTML = markupOf(lang, data, signedIn);
  return root;
}

function all(root: HTMLElement, selector: string): HTMLElement[] {
  return Array.from(root.querySelectorAll<HTMLElement>(selector));
}

function one(root: HTMLElement, selector: string): HTMLElement {
  const found = all(root, selector);
  expect(found, selector).toHaveLength(1);
  return found[0] as HTMLElement;
}

/** The value of the tile with this label in a panel. */
function tile(panel: HTMLElement, label: string): string | undefined {
  return all(panel, '.rb-home-tile')
    .find((item) => item.querySelector('dt')?.textContent === label)
    ?.querySelector('dd')?.textContent;
}

function texts(root: HTMLElement, selector: string): string[] {
  return all(root, selector).map((element) => element.textContent);
}

beforeEach(() => {
  cookieJar.token = undefined;
  vi.clearAllMocks();
});

describe('the home page', () => {
  it('TC-R1-97-28 the edit window of the panel', () => {
    for (const [lang, dates] of [
      ['en', '8 April 2024 to 14 April 2024'],
      ['bn', '৮ এপ্রিল ২০২৪ থেকে ১৪ এপ্রিল ২০২৪'],
    ] as const) {
      const open = one(show(lang, viewAt(C3, [T_EDIT])), 'article');
      expect(tile(open, t(lang, 'home.open.edit'))).toBe(dates);
      const d4 = one(show(lang, viewAt(C1, D4_FACTS)), 'article');
      // The file of a D4 drive has edit dates, but no editable field: the page says nothing of it.
      expect(tile(d4, t(lang, 'home.open.edit'))).toBeUndefined();
      expect(all(d4, '.rb-home-tile')).toHaveLength(2);

      // In the edit window the drive is not an open advertisement: only its notice shows.
      const editing = show(lang, viewAt(CE, [...D4_FACTS, T_EDIT]));
      expect(all(editing, 'article')).toHaveLength(0);
      expect(editing.textContent).not.toContain(t(lang, 'home.open.pill'));
      expect(one(editing, '.rb-home-board').textContent).toBe(t(lang, 'drives.empty'));
      expect(texts(editing, '.rb-home-notice a')).toEqual([
        t(lang, 'home.notice.edit', { name: T_EDIT.names[lang] }),
      ]);
      expect(one(editing, '.rb-home-notice a').getAttribute('href')).toBe(
        lang === 'en' ? '/applications' : '/bn/applications',
      );
    }
  });

  it('TC-R1-97-29 the fee of the panel', () => {
    for (const [facts, en, bn] of [
      // R1-151 (owner answer of 2026-12-30): a fee of 0 has no tile.
      [T_FREE, undefined, undefined],
      [T_ONE, '₹170', '₹১৭০'],
      [publicFacts('kp_cons_2024'), '₹20 to ₹170, by category', '₹২০ থেকে ₹১৭০, শ্রেণি অনুযায়ী'],
    ] as const) {
      const shown = { en, bn };
      for (const lang of LANGS) {
        const root = show(lang, viewAt(C3, [facts]));
        expect(tile(one(root, 'article'), t(lang, 'home.open.fee'))).toBe(shown[lang]);
        expect(root.textContent).not.toContain(t(lang, 'home.fee.none'));
      }
    }
    // No row with the online channel: the fee is not known, so the panel does not say "No fee".
    const unknown = show('en', viewAt(C3, [testDrive('t_offline', { fee: null })]));
    expect(tile(one(unknown, 'article'), 'Application fee')).toBeUndefined();
    expect(unknown.textContent).not.toContain('No fee');
  });

  it('TC-R1-97-100 step 4 asks for the fee first when an open drive has a fee', () => {
    const KEEP = {
      en: 'Keep the PDF and your application number.',
      bn: 'পিডিএফ ও আবেদন নম্বর রেখে দিন।',
    };
    const PAY = {
      en: 'Pay the fee first. Then keep the PDF and your application number.',
      bn: 'প্রথমে ফি জমা দিন। তারপর পিডিএফ ও আবেদন নম্বর রেখে দিন।',
    };
    const PAY_SOME = {
      en: 'Pay the fee first, if there is one for you. Then keep the PDF and your application number.',
      bn: 'আপনার জন্য ফি থাকলে প্রথমে তা জমা দিন। তারপর পিডিএফ ও আবেদন নম্বর রেখে দিন।',
    };
    const noOnline = testDrive('t_offline', { fee: null });
    const someCategories = testDrive('t_some', { fee: { minPaise: 0, maxPaise: 17000 } });
    const soon = viewAt(C0U, D4_FACTS);
    const windows = soon.status === 'ok' ? soon.drives.map((drive) => drive.window) : [];
    expect(windows).toContain('upcoming');
    expect(windows).not.toContain('open');
    const cases: [string, PublicDrivesView, Record<Lang, string>][] = [
      ['no open drive', viewAt(CE, D4_FACTS), KEEP],
      ['no data', { status: 'unavailable' }, KEEP],
      ['a drive with no fee', viewAt(C3, [T_FREE]), KEEP],
      ['no online fee and no fee', viewAt(C3, [noOnline, T_FREE]), KEEP],
      ['1 drive, a fee for each category', viewAt(C3, [T_ONE]), PAY],
      ['each open drive has a fee', viewAt(C3, D4_FACTS), PAY],
      ['a fee only for some categories', viewAt(C3, [someCategories]), PAY_SOME],
      ['a fee only in some drives', viewAt(C3, [T_ONE, T_FREE]), PAY_SOME],
      ['a fee in 1 drive, not known in 1', viewAt(C3, [T_ONE, noOnline]), PAY_SOME],
      ['drives with a fee that open soon', soon, KEEP],
    ];
    for (const [name, data, expected] of cases) {
      for (const lang of LANGS) {
        const steps = texts(show(lang, data), '.rb-home-step p');
        expect(steps, `${name} ${lang}`).toHaveLength(4);
        expect(steps[3], `${name} ${lang}`).toBe(expected[lang]);
      }
    }
  });

  it('TC-R1-97-30 keep these ready', () => {
    const D4_RULES = ['JPEG, 10 KB to 50 KB, 138 x 177 px', 'JPEG, 10 KB to 30 KB, 350 x 90 px'];
    const UP_RULES = [
      'JPEG, 20 KB to 100 KB, 200 x 230 px',
      'JPEG, 10 KB to 40 KB, 300 x 80 px',
      'PDF, 50 KB to 500 KB',
    ];
    const ready = (lang: Lang, data: PublicDrivesView): HTMLElement =>
      one(show(lang, data), '.rb-home-ready');

    const d4 = ready('en', viewAt(C3, D4_FACTS));
    expect(texts(d4, '.rb-home-ready-rule')).toEqual(D4_RULES);
    expect(texts(d4, 'li p:first-child')).toEqual(['Photograph', 'Signature']);
    expect(all(d4, 'h3')).toHaveLength(0);

    // Certificates only for a drive that asks for a document.
    const up = ready('en', viewAt(C3, [T_UP]));
    expect(texts(up, '.rb-home-ready-rule')).toEqual(UP_RULES);
    expect(texts(up, 'li p:first-child')).toEqual(['Photograph', 'Signature', 'Certificates']);

    // Documents with different rules: 1 row that names no size, because it cannot be correct for each.
    const mixed = testDrive('t_mixed', {
      uploads: {
        ...T_UP.uploads,
        documents: [
          ...T_UP.uploads.documents,
          { contentTypes: ['image/jpeg'], minBytes: 10 * 1024, maxBytes: 100 * 1024 },
        ],
      },
    });
    expect(texts(ready('en', viewAt(C3, [mixed])), '.rb-home-ready-rule')).toEqual([
      ...UP_RULES.slice(0, 2),
      t('en', 'home.ready.noRule'),
    ]);

    // 2 sets, each with the names of its drives; the drive that closes first is first.
    const both = ready('en', viewAt(C3, [...D4_FACTS, T_UP]));
    expect(all(both, 'ul')).toHaveLength(2);
    expect(texts(both, '.rb-home-ready-rule')).toEqual([...D4_RULES, ...UP_RULES]);
    expect(texts(both, 'h3')).toEqual([
      'KP Constable / Lady Constable 2024, WBP Constable / Lady Constable 2024, WBP SI / LSI 2024',
      'Drive t_up',
    ]);

    const bengali = ready('bn', viewAt(C3, D4_FACTS));
    expect(texts(bengali, '.rb-home-ready-rule')[0]).toBe('JPEG, ১০ KB থেকে ৫০ KB, ১৩৮ × ১৭৭ px');
    for (const root of [d4, bengali]) {
      expect(texts(root, 'li:first-child span[lang="en"]')).toEqual(['JPEG', 'KB', 'KB', 'px']);
    }
    for (const element of all(bengali, '[lang="en"]')) element.remove();
    expect(bengali.textContent).not.toMatch(/[A-Za-z]/);

    // No open drive: the names only.
    for (const lang of LANGS) {
      for (const data of [viewAt(C0, D4_FACTS), viewAt(C0U, D4_FACTS)]) {
        const none = ready(lang, data);
        expect(all(none, 'li')).toHaveLength(3);
        expect(all(none, '.rb-home-ready-rule')).toHaveLength(0);
        expect(none.textContent).not.toMatch(/[0-9০-৯]/);
        expect(one(none, '.rb-home-empty').textContent).toBe(t(lang, 'home.ready.noRule'));
      }
    }
  });

  it('TC-R1-97-39 the page with no drive data', () => {
    for (const lang of LANGS) {
      const root = show(lang, { status: 'unavailable' });
      expect(one(root, 'h1').textContent).toBe(t(lang, 'home.hero.title'));
      expect(one(root, '.rb-home-board').textContent).toBe(t(lang, 'home.open.unavailable'));
      expect(all(root, 'ol > li')).toHaveLength(4);
      expect(texts(root, '.rb-home-ready li p')).toEqual([
        t(lang, 'home.ready.photo'),
        t(lang, 'home.ready.signature'),
        t(lang, 'home.ready.documents'),
      ]);
      expect(one(root, '.rb-home-notices').textContent).toBe(t(lang, 'home.notices.unavailable'));
      expect(root.textContent).not.toContain(t(lang, 'drives.empty'));
      expect(root.textContent).not.toContain(t(lang, 'home.notices.none'));
      expect(all(root, 'article, ul:empty, ol:empty')).toHaveLength(0);
    }
  });

  it('TC-R1-97-22 (render) a drive name is text', () => {
    const name = '<b>x</b> & "y"';
    const data = viewAt(C2, [testDrive('t_name', { names: { en: name, bn: `${name} ক` } })]);
    const root = show('en', data);
    expect(all(root, 'b')).toHaveLength(0);
    expect(one(root, 'article h2').textContent).toBe(name);
    const notices = all(root, '.rb-home-notice');
    expect(notices).toHaveLength(1);
    for (const notice of notices) {
      expect(one(notice, 'a').textContent).toContain(name);
      const time = one(notice, 'time').getAttribute('datetime') ?? '';
      expect(new Date(time).toISOString()).toBe(time);
    }
    expect(markupOf('en', data)).toBe(markupOf('en', data));
  });

  it('TC-R1-97-26 (render) each open drive has 1 panel, and the first is in the banner', () => {
    const root = show('en', viewAt(C3, D4_FACTS));
    expect(texts(root, '.rb-home-board article h2')).toEqual([
      `KP Constable${NBSP}/ Lady Constable 2024`,
    ]);
    expect(texts(root, '.rb-home-drives article h3')).toEqual([
      `WBP Constable${NBSP}/ Lady Constable 2024`,
      `WBP SI${NBSP}/ LSI 2024`,
    ]);
    expect(texts(root, 'article a')).toEqual([
      'See the advertisement: KP Constable / Lady Constable 2024',
      'See the advertisement: WBP Constable / Lady Constable 2024',
      'See the advertisement: WBP SI / LSI 2024',
    ]);
    // 1 open drive: no section below the banner.
    const single = show('en', viewAt(C1, D4_FACTS));
    expect(all(single, 'article')).toHaveLength(1);
    expect(texts(single, 'h2')).not.toContain('Open advertisements');
  });

  it('TC-R1-103-26 each panel, each drive that opens soon and each notice has the link of its page', () => {
    for (const lang of LANGS) {
      const base = lang === 'bn' ? '/bn' : '';
      const path = (code: string): string => `${base}/drives/${code}`;
      const hrefs = (root: HTMLElement, selector: string): (string | null)[] =>
        all(root, selector).map((link) => link.getAttribute('href'));
      for (const signedIn of [false, true]) {
        const two = show(lang, viewAt(C2, D4_FACTS), signedIn);
        expect(hrefs(two, 'article a')).toEqual([path('wbp_cons_2024'), path('wbp_si_2024')]);
        // Each notice (open, near and version) goes to the drive that its text names.
        const version = testDrive('t_version', {
          names: { en: 'Changed drive', bn: 'বদলানো বিজ্ঞপ্তি' },
          newVersionAt: '2024-03-31T05:00:00.000Z',
        });
        const noticed = viewAt(C2, [...D4_FACTS, version]);
        if (noticed.status !== 'ok') throw new Error('no view');
        expect(new Set(noticed.notices.map(({ type }) => type))).toEqual(
          new Set(['near', 'version']),
        );
        const links = all(show(lang, noticed, signedIn), '.rb-home-notice a');
        expect(links).toHaveLength(noticed.notices.length);
        for (const [index, notice] of noticed.notices.entries()) {
          expect(links[index]?.textContent.replaceAll(NBSP, ' ')).toContain(notice.names[lang]);
          expect(links[index]?.getAttribute('href')).toBe(path(notice.driveCode));
        }
        const single = show(lang, viewAt(C1, D4_FACTS), signedIn);
        expect(hrefs(single, 'article a')).toEqual([path('wbp_si_2024')]);
        const soon = show(lang, viewAt(C0U, D4_FACTS), signedIn);
        expect(hrefs(soon, '.rb-home-soon h3 a')).toEqual([
          path('kp_cons_2024'),
          path('wbp_cons_2024'),
          path('wbp_si_2024'),
        ]);
      }
      // The edit starts in "My applications", as before.
      const edit = hrefs(show(lang, viewAt(CE, [T_EDIT])), '.rb-home-notice a');
      expect(edit).toContain(`${base}/applications`);
    }
  });

  it('TC-R1-97-27 (render) the opening date and time of a drive that opens soon', () => {
    for (const [lang, text] of [
      ['en', `Opens on 7${NBSP}March 2024, 12:00${NBSP}am`],
      ['bn', `খুলবে: ৭${NBSP}মার্চ ২০২৪, রাত${NBSP}১২:০০`],
    ] as const) {
      const root = show(lang, viewAt(C0U, [publicFacts('wbp_cons_2024')]));
      expect(texts(root, '.rb-home-soon time')).toEqual([text]);
      expect(one(root, '.rb-home-soon h3').textContent).toContain(`${NBSP}/ `);
    }
  });

  it('TC-R1-97-26 (render) a day, a time and a file size stay on 1 line', () => {
    const root = show('bn', viewAt(C2, D4_FACTS));
    expect(texts(root, '.rb-home-last time')[0]).toBe(`৫${NBSP}এপ্রিল ২০২৪, রাত${NBSP}১১:৫৯`);
    expect(texts(root, '.rb-home-notice a')[0]).toContain(`৭${NBSP}এপ্রিল ২০২৪, রাত${NBSP}১১:৫৯`);
    expect(texts(root, '.rb-home-ready li:first-child .rb-home-keep')).toEqual([
      '১০ KB',
      '৫০ KB',
      '১৩৮ × ১৭৭ px',
    ]);
  });

  it('TC-R1-97-37 (unit) visitor and candidate', () => {
    for (const lang of LANGS) {
      const base = lang === 'bn' ? '/bn' : '';
      const data = viewAt(C3, D4_FACTS);
      const links = (root: HTMLElement): (string | null)[] =>
        all(root, '.rb-home-hero-actions a').map((link) => link.getAttribute('href'));
      const visitor = show(lang, data);
      const candidate = show(lang, data, true);
      expect(links(visitor)).toEqual([`${base}/sign-up`, `${base}/log-in`]);
      expect(links(candidate)).toEqual([`${base}/dashboard`]);
      expect(visitor.innerHTML).not.toContain('/dashboard');
      expect(candidate.innerHTML).not.toMatch(/\/(sign-up|log-in)"/);
      expect(all(visitor, '.rb-btn-primary')).toHaveLength(1);

      // R1-103: the link of a panel needs no log-in, so only the actions of the banner change.
      for (const root of [visitor, candidate]) {
        for (const element of all(root, '.rb-home-hero-actions')) element.remove();
      }
      expect(candidate.innerHTML).toBe(visitor.innerHTML);
    }
  });

  it('TC-R1-97-37 (unit) the page reads the session and the drives together', async () => {
    const data = viewAt(C1, D4_FACTS);
    loadPublicDrives.mockResolvedValue(data);
    homeSessionUser.mockResolvedValue(undefined);
    expect(renderToStaticMarkup(await homePage('en'))).toBe(markupOf('en', data));
    expect(homeSessionUser).toHaveBeenLastCalledWith(undefined);

    cookieJar.token = 'token-1';
    homeSessionUser.mockResolvedValue({ name: 'ANANYA MONDAL', registrationNo: 'R1' });
    const markup = renderToStaticMarkup(await homePage('bn'));
    expect(markup).toBe(markupOf('bn', data, true));
    expect(markup).not.toContain('ANANYA');
    expect(homeSessionUser).toHaveBeenLastCalledWith('token-1');

    // Each request starts while the other one has no answer.
    const never = new Promise<never>(() => {});
    loadPublicDrives.mockReset().mockReturnValue(never);
    homeSessionUser.mockReset().mockReturnValue(never);
    void homePage('en');
    await vi.waitFor(() => {
      expect(loadPublicDrives).toHaveBeenCalledTimes(1);
      expect(homeSessionUser).toHaveBeenCalledTimes(1);
    });
  });
});
