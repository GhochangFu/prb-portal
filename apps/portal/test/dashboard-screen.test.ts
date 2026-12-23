// @vitest-environment jsdom
// The dashboard (R1-62, R1-97 Task B3): the h1, the next action, the 4 tiles, the applications and
// the dates. The page needs a session; the screen gets its data from the page and makes no request.
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { PublicDriveFacts } from '@prb/eligibility';
import type { ApplicationListItem } from '@prb/summary/applications-response';
import { formatDate, formatDateTime, t, type Lang } from '@prb/ui';
import { cleanup, render } from '@testing-library/react';
import { createElement, type ReactElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { DashboardData } from '../components/dashboard/data.js';
import { nextActionOf } from '../components/dashboard/next-action.js';
import { driveItem } from './apply-fixtures.js';
import { C0U, C3, CE, D4_FACTS, T_EDIT, viewAt } from './home-fixtures.js';

vi.mock('next/headers', () => ({
  cookies: () =>
    Promise.resolve({
      get: (name: string) =>
        name === '__Host-prb_session' ? { name, value: 'session-token' } : undefined,
    }),
}));
vi.mock('next/navigation', () => ({
  redirect: (url: string) => {
    throw new Error(`redirect ${url}`);
  },
}));
vi.mock('../components/dashboard/data.js', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  loadDashboard: vi.fn(),
}));
vi.mock('../lib/candidate-api.server.js', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  loadContactRequest: vi.fn(() => Promise.resolve({ status: 'ok', value: { open: false } })),
}));

const { DashboardScreen, dashboardMetadata, dashboardPage } =
  await import('../components/dashboard/DashboardScreen.js');
const { loadDashboard } = await import('../components/dashboard/data.js');
const { safeReturnTo } = await import('../lib/return-to.js');

const PATHS = ['/drives', '/profile', '/applications', '/admit-cards'] as const;
const LANGS = ['en', 'bn'] as const;
const KP = 'kp_cons_2024';
const WC = 'wbp_cons_2024';
const SI = 'wbp_si_2024';
/** No drive of D4 is open or opens later. */
const C0 = '2025-01-01T06:30:00.000Z';

// As in ui-boundary.test.ts, which reads this file too.
const FETCH = ['fetch', '('].join('');

const FAILED = { status: 'failed' } as const;
const COMPLETE: DashboardData['profile'] = {
  status: 'ok',
  value: { complete: 5, total: 5, firstMissing: null, pending: false },
};

function row(code: string, changes: Partial<ApplicationListItem> = {}): ApplicationListItem {
  const facts = [...D4_FACTS, T_EDIT].find((drive) => drive.driveCode === code);
  return {
    driveCode: code,
    names: facts?.names ?? { en: code, bn: code },
    applicationNo: null,
    state: 'draft',
    paymentState: null,
    changedAt: '2024-03-09T05:50:00.000Z',
    nextAction: { kind: 'continue', href: `/drives/${code}/apply` },
    ...changes,
  };
}

function sent(code: string, changes: Partial<ApplicationListItem> = {}): ApplicationListItem {
  return row(code, {
    applicationNo: 'WC000001',
    state: 'submitted',
    paymentState: 'not_required',
    nextAction: { kind: 'download', href: `/candidate/v1/drives/${code}/application/pdf` },
    ...changes,
  });
}

/** The data at the clock: a complete profile, no application, each open drive can start. */
function dataAt(
  clock: string,
  changes: Partial<DashboardData> = {},
  facts: readonly PublicDriveFacts[] = D4_FACTS,
): DashboardData {
  const view = viewAt(clock, facts);
  if (view.status !== 'ok') throw new Error('no view');
  const open = view.drives.filter((drive) => drive.window === 'open');
  return {
    profile: COMPLETE,
    applications: { status: 'ok', value: [] },
    drives: {
      status: 'ok',
      value: open.map(({ driveCode }) =>
        driveItem(driveCode === 't_edit' ? WC : driveCode, { driveCode }),
      ),
    },
    clock: { status: 'ok', value: { nowMs: view.nowMs, drives: view.drives } },
    draft: null,
    ...changes,
  };
}

/** The screen with the next action of the data. The text has normal spaces. */
function show(lang: Lang, data: DashboardData) {
  const { container, unmount } = render(
    createElement(DashboardScreen, { lang, data, action: nextActionOf(data) }),
  );
  const textOf = (element: Element | null | undefined): string =>
    (element?.textContent ?? '').replaceAll('\u00a0', ' ').trim();
  const find = (selector: string): Element | null => container.querySelector(selector);
  const texts = (selector: string): string[] =>
    Array.from(container.querySelectorAll(selector), (element) => textOf(element));
  return { container, unmount, find, textOf, texts, text: textOf(container) };
}

const CONSOLE = ['log', 'info', 'warn', 'error', 'debug'] as const;

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('the dashboard frame', () => {
  it('TC-R1-62-23 the dashboard screen makes no request and logs nothing', () => {
    const fetchSpy = vi.fn();
    vi.stubGlobal('fetch', fetchSpy);
    const spies = CONSOLE.map((name) =>
      vi.spyOn(console, name).mockImplementation(() => undefined),
    );

    for (const lang of LANGS) {
      const { container, find, unmount } = show(lang, dataAt(C3));
      const h1 = container.querySelectorAll('h1');
      expect(h1).toHaveLength(1);
      expect(h1[0]?.textContent).toBe(t(lang, 'nav.dashboard'));
      expect(container.textContent).not.toContain(t(lang, 'dashboard.lead'));
      expect(find('ul.rb-dash')).not.toBeNull();
      const links = Array.from(container.querySelectorAll('ul.rb-dash a.rb-dash-card'));
      expect(links.map((link) => link.getAttribute('href'))).toEqual(
        PATHS.map((path) => (lang === 'bn' ? `/bn${path}` : path)),
      );
      expect(container.innerHTML).not.toContain('style=');
      unmount();
    }

    expect(fetchSpy).not.toHaveBeenCalled();
    for (const spy of spies) expect(spy).not.toHaveBeenCalled();
    const folder = join(dirname(fileURLToPath(import.meta.url)), '../components/dashboard');
    for (const file of readdirSync(folder)) {
      const source = readFileSync(join(folder, file), 'utf8');
      expect(source, file).not.toContain(FETCH);
      // A client component would get the data of the candidate in the page.
      expect(source, file).not.toContain('use client');
    }
  });

  it('TC-R1-62-19 (unit) no session goes to the log-in page with the return path', async () => {
    const load = vi.mocked(loadDashboard);
    load.mockResolvedValue('unauthorized');
    await expect(dashboardPage('en')).rejects.toThrow('redirect /log-in?returnTo=%2Fdashboard');
    await expect(dashboardPage('bn')).rejects.toThrow(
      'redirect /bn/log-in?returnTo=%2Fbn%2Fdashboard',
    );

    const data = dataAt(C3);
    load.mockResolvedValue(data);
    const element: ReactElement = await dashboardPage('en');
    expect(load).toHaveBeenLastCalledWith('session-token', 'en');
    expect(element.type).toBe(DashboardScreen);
    expect(element.props).toEqual({ lang: 'en', data, action: { kind: 'start', driveCode: KP } });

    expect(safeReturnTo('/dashboard', 'en')).toBe('/dashboard');
    expect(safeReturnTo('/bn/dashboard', 'bn')).toBe('/bn/dashboard');
  });

  it('TC-R1-62-36 (unit) the title of the dashboard', () => {
    expect(dashboardMetadata('en')).toEqual({ title: 'Dashboard – WBPRB', robots: 'noindex' });
    expect(dashboardMetadata('bn').title).toBe('ড্যাশবোর্ড – WBPRB');
  });
});

describe('the next action of the dashboard', () => {
  const draft: DashboardData['draft'] = {
    status: 'ok',
    value: {
      driveCode: SI,
      done: 4,
      total: 6,
      nextLabel: 'Photo, signature and documents',
      nextHref: `/drives/${SI}/apply?section=uploads`,
    },
  };
  const drafts: DashboardData['applications'] = { status: 'ok', value: [row(SI)] };

  it('TC-R1-97-44 (screen) a draft: the drive, the next step, the progress and 1 link', () => {
    const { container, find, texts, textOf } = show(
      'en',
      dataAt(C3, { applications: drafts, draft }),
    );
    const band = find('h1')?.closest('.rb-pagehead')?.nextElementSibling;
    expect(band?.classList.contains('rb-dash-next')).toBe(true);
    expect(textOf(band?.querySelector('h2'))).toBe('Finish your WBP SI / LSI 2024 application');
    expect(texts('.rb-dash-next p')).toEqual(['Next: Photo, signature and documents']);
    expect(texts('.rb-dash-progress')).toEqual(['4 of 6 steps']);
    const bar = find('.rb-dash-progress progress');
    expect([bar?.getAttribute('value'), bar?.getAttribute('max')]).toEqual(['4', '6']);
    expect(bar?.getAttribute('aria-hidden')).toBe('true');
    const primary = container.querySelectorAll('.rb-btn-primary');
    expect(primary).toHaveLength(1);
    expect(primary[0]?.getAttribute('href')).toBe(`/drives/${SI}/apply?section=uploads`);
    expect(textOf(primary[0])).toBe('Continue application: WBP SI / LSI 2024');
    // The name does not break before the slash.
    expect(find('.rb-dash-next h2')?.textContent).toContain('SI\u00a0/ LSI');
  });

  it('TC-R1-97-54 (screen) a draft that does not load keeps the link, with no progress', () => {
    const { find, texts } = show('bn', dataAt(C3, { applications: drafts, draft: FAILED }));
    // The link works, so the text does not tell the candidate to wait.
    expect(texts('.rb-dash-next p')).toEqual([t('bn', 'dashboard.next.noProgress')]);
    expect(find('.rb-dash-progress')).toBeNull();
    expect(find('.rb-dash-next a')?.getAttribute('href')).toBe(`/bn/drives/${SI}/apply`);
  });

  it('TC-R1-97-47 (screen) an incomplete profile goes to the first missing section', () => {
    const profile: DashboardData['profile'] = {
      status: 'ok',
      value: { complete: 3, total: 5, firstMissing: 'education', pending: false },
    };
    for (const lang of LANGS) {
      const { find, textOf, texts, unmount } = show(lang, dataAt(C3, { profile }));
      expect(textOf(find('.rb-dash-next h2'))).toBe(t(lang, 'dashboard.next.profile'));
      expect(texts('.rb-dash-next p')).toEqual([
        t(lang, 'dashboard.next.nextStep', { step: t(lang, 'profile.section.education') }),
      ]);
      expect(texts('.rb-dash-next a')).toEqual([t(lang, 'dashboard.next.profileAction')]);
      expect(find('.rb-dash-next a')?.getAttribute('href')).toBe(
        `${lang === 'bn' ? '/bn' : ''}/profile?edit=education#education`,
      );
      expect(texts('.rb-dash-card-value')[1]).toBe(lang === 'bn' ? '৫টির মধ্যে ৩টি' : '3 of 5');
      expect(find('.rb-dash-card-icon[data-done]')).toBeNull();
      unmount();
    }
  });

  it('TC-R1-97-47 (screen) a pending section is not fully complete', () => {
    const pending: DashboardData['profile'] = {
      status: 'ok',
      value: { complete: 4, total: 5, firstMissing: 'education', pending: true },
    };
    const { find, texts } = show('en', dataAt(C3, { profile: pending }));
    expect(texts('.rb-dash-card-value')[1]).toBe('4 of 5');
    expect(find('.rb-dash-card-icon[data-done]')).toBeNull();
    cleanup();
    expect(show('en', dataAt(C3)).find('.rb-dash-card-icon[data-done]')).not.toBeNull();
  });

  it('TC-R1-97-48 (screen) no application: the advertisements, also with no open drive', () => {
    const cases: [string, string][] = [
      [C3, 'Start an application: KP Constable / Lady Constable 2024'],
      [C0U, 'No advertisement is open now.'],
      [C0, 'No advertisement is open now.'],
    ];
    for (const [clock, heading] of cases) {
      const { find, textOf, texts, unmount } = show('en', dataAt(clock));
      expect(textOf(find('.rb-dash-next h2')), clock).toBe(heading);
      expect(texts('main a.rb-btn, .rb-dash-page a.rb-btn'), clock).toEqual([
        'See the advertisements',
      ]);
      expect(find('.rb-dash-next a')?.getAttribute('href'), clock).toBe('/drives');
      expect(find('table'), clock).toBeNull();
      expect(texts('.rb-dash-sec .rb-dash-empty')[0], clock).toBe('You have no applications yet.');
      unmount();
    }
    // Each open drive has an application: the heading does not say that nothing is open.
    const all = dataAt(C3, {
      applications: { status: 'ok', value: [sent(KP), sent(WC), sent(SI)] },
    });
    const { find, textOf } = show('en', all);
    expect(textOf(find('.rb-dash-next h2'))).toBe('See the advertisements of the Board');
  });

  it('TC-R1-97-53 (screen) the open edit window: the present link', () => {
    const edit = `/drives/t_edit/apply?section=edit`;
    const applications: DashboardData['applications'] = {
      status: 'ok',
      value: [sent('t_edit', { nextAction: { kind: 'download', href: '/x', edit } })],
    };
    const { find, textOf, texts } = show('bn', dataAt(CE, { applications }, [T_EDIT]));
    expect(textOf(find('.rb-dash-next h2'))).toBe(t('bn', 'dashboard.next.edit'));
    expect(texts('.rb-dash-next p')).toEqual([T_EDIT.names.bn]);
    expect(find('.rb-dash-next a')?.getAttribute('href')).toBe(`/bn${edit}`);
    expect(textOf(find('.rb-dash-next a'))).toContain(t('bn', 'applications.action.edit'));
  });
});

describe('the tiles of the dashboard', () => {
  it('TC-R1-97-49 (screen) the label, the value and the note of each tile', () => {
    const applications: DashboardData['applications'] = {
      status: 'ok',
      value: [row(SI), sent(WC), sent(KP, { paymentState: 'pending' })],
    };
    const { container, find, textOf } = show('en', dataAt(C3, { applications, draft: FAILED }));
    // The text of a tile is its accessible name: there is a space between the parts.
    expect(Array.from(container.querySelectorAll('.rb-dash-card'), textOf)).toEqual([
      'Last date to apply 28 days left WBP SI / LSI 2024: 7 April 2024, 11:59 pm',
      'Profile 5 of 5 sections complete',
      'My applications 3 1 draft, 2 submitted',
      'Admit cards You have no admit card yet.',
    ]);
    expect(find('.rb-dash-card time')?.getAttribute('datetime')).toBe('2024-04-07T18:29:59.000Z');
    expect(container.textContent).not.toContain('SMS');
  });

  it('TC-R1-97-48 (tile) the last date is that of an open drive with no sent application', () => {
    const first = (data: DashboardData): string => {
      const { container, textOf, unmount } = show('en', data);
      const text = textOf(container.querySelector('.rb-dash-card'));
      unmount();
      return text;
    };
    // The tile names its drive: more than 1 drive can be open.
    expect(first(dataAt(C3))).toBe(
      'Last date to apply 19 days left KP Constable / Lady Constable 2024: 29 March 2024, 11:59 pm',
    );
    const value = [sent(KP)];
    expect(first(dataAt(C3, { applications: { status: 'ok', value } }))).toBe(
      'Last date to apply 26 days left WBP Constable / Lady Constable 2024: 5 April 2024, 11:59 pm',
    );
    expect(first(dataAt(C0U))).toBe('Last date to apply No date now');
    expect(first(dataAt(C0))).toBe('Last date to apply No date now');
    expect(first(dataAt('2024-03-29T18:29:30.000Z'))).toBe(
      'Last date to apply less than 1 minute left KP Constable / Lady Constable 2024: 29 March 2024, 11:59 pm',
    );
  });
});

describe('the list of the applications', () => {
  const LONG = 'A'.repeat(100);
  const other = { kind: 'none' } as const;
  // The rows are not in the order of their last change.
  const ROWS: [ApplicationListItem, string, string][] = [
    // the row, the key of the state, the tone of the badge
    [row(SI, { changedAt: '2024-03-02T05:50:00.000Z' }), 'draft', 'neutral'],
    [row(KP, { changedAt: '2024-03-09T05:50:00.000Z', nextAction: other }), 'draft', 'neutral'],
    [sent(WC, { changedAt: '2024-03-05T05:50:00.000Z' }), 'complete', 'success'],
    [
      sent('fee_due', {
        paymentState: 'pending',
        changedAt: '2024-03-08T05:50:00.000Z',
        nextAction: { kind: 'pay', inactive: true },
      }),
      'feeDue',
      'warning',
    ],
    [
      sent('held', { state: 'held', changedAt: '2024-03-01T05:50:00.000Z', nextAction: other }),
      'other',
      'info',
    ],
    [
      sent('stopped', {
        state: 'cancelled',
        changedAt: '2024-03-07T05:50:00.000Z',
        nextAction: other,
      }),
      'cancelled',
      'neutral',
    ],
    [
      sent('new_state', {
        state: 'zz_new',
        changedAt: '2024-03-04T05:50:00.000Z',
        nextAction: other,
      }),
      'other',
      'info',
    ],
    [
      sent('no_state', { state: null, changedAt: '2024-03-03T05:50:00.000Z', nextAction: other }),
      'other',
      'info',
    ],
    // The offset counts: this is the newest change.
    [
      sent('long', { names: { en: LONG, bn: LONG }, changedAt: '2024-03-09T09:00:00+01:00' }),
      'complete',
      'success',
    ],
  ];

  it('TC-R1-97-50 the list of applications', () => {
    const applications: DashboardData['applications'] = {
      status: 'ok',
      value: ROWS.map(([item]) => item),
    };
    const order = [8, 1, 3, 5, 2, 6, 7, 0, 4].map((index) => ROWS[index]);
    for (const lang of LANGS) {
      const { container, find, textOf, texts, unmount } = show(
        lang,
        dataAt(C3, { applications, draft: FAILED }),
      );
      const table = find('table.rb-dash-apps');
      expect(texts('table.rb-dash-apps th')).toEqual([
        t(lang, 'dashboard.apps.advertisement'),
        t(lang, 'dashboard.apps.date'),
        t(lang, 'dashboard.apps.status'),
      ]);
      expect(
        Array.from(container.querySelectorAll('tbody tr'), (line) =>
          Array.from(line.querySelectorAll('td'), textOf),
        ),
      ).toEqual(
        order.map((entry) => {
          if (entry === undefined) throw new Error('no row');
          const [item, state] = entry;
          const label = item.state === 'draft' ? 'applications.started' : 'applications.changed';
          const stateText = t(lang, `applications.state.${state}` as 'applications.state.draft');
          return [
            item.names[lang],
            t(lang, label, { date: formatDateTime(item.changedAt, lang) }),
            // A fee that is due: the reason why the row has no payment link, as on My applications.
            state === 'feeDue' ? `${stateText} ${t(lang, 'submitted.payNote')}` : stateText,
          ];
        }),
      );
      expect(
        Array.from(container.querySelectorAll('.rb-badge'), (badge) => badge.className),
      ).toEqual(order.map((entry) => `rb-badge rb-badge-${entry?.[2] ?? ''}`));
      for (const raw of ['zz_new', 'held ', 'null', t(lang, 'submitted.pay')]) {
        expect(textOf(table), raw).not.toContain(raw);
      }
      // Only the open draft has a link: to its application.
      expect(
        Array.from(container.querySelectorAll('table a'), (link) => link.getAttribute('href')),
      ).toEqual([`${lang === 'bn' ? '/bn' : ''}/drives/${SI}/apply`]);
      const all = find('.rb-dash-sec-head a');
      expect(all?.getAttribute('href')).toBe(lang === 'bn' ? '/bn/applications' : '/applications');
      expect(textOf(all)).toBe(
        `${t(lang, 'dashboard.apps.seeAll')}: ${t(lang, 'nav.applications')}`,
      );
      unmount();
    }
  });
});

describe('the important dates', () => {
  const dates = (lang: Lang, data: DashboardData) => {
    const { container, textOf, texts, unmount } = show(lang, data);
    const rows = Array.from(container.querySelectorAll('.rb-dash-dates > div'), (line) => [
      textOf(line.querySelector('dt')),
      textOf(line.querySelector('dd')),
    ]);
    const empty = texts('.rb-dash-sec:last-child .rb-dash-empty');
    const text = textOf(container.querySelector('.rb-dash-sec:last-child'));
    unmount();
    return { rows, empty, text };
  };

  it('TC-R1-97-51 the important dates', () => {
    const drafts: DashboardData['applications'] = {
      status: 'ok',
      value: [row('t_edit'), row(KP)],
    };
    const facts = [T_EDIT, ...D4_FACTS];
    // A draft: its last date and its edit window; an open drive with no application: its last date.
    expect(dates('en', dataAt(C3, { applications: drafts, draft: FAILED }, facts)).rows).toEqual([
      ['29 March 2024, 11:59 pm', 'Last date to apply: KP Constable / Lady Constable 2024'],
      ['5 April 2024, 11:59 pm', 'Last date to apply: Drive t_edit'],
      ['5 April 2024, 11:59 pm', 'Last date to apply: WBP Constable / Lady Constable 2024'],
      ['7 April 2024, 11:59 pm', 'Last date to apply: WBP SI / LSI 2024'],
      ['8 April 2024 to 14 April 2024', 'Edit window: Drive t_edit'],
    ]);
    // CE: the last date is past, and the edit window is open.
    const complete: DashboardData['applications'] = {
      status: 'ok',
      value: [sent('t_edit'), sent(WC)],
    };
    const bengali = dates('bn', dataAt(CE, { applications: complete }, facts));
    expect(bengali.rows).toEqual([
      [
        t('bn', 'home.edit.range', {
          from: formatDate('2024-04-08T00:00:00+05:30', 'bn'),
          to: formatDate('2024-04-14T23:59:59+05:30', 'bn'),
        }),
        t('bn', 'dashboard.dates.editWindow', { name: T_EDIT.names.bn }),
      ],
    ]);
    expect(bengali.text).not.toContain(t('bn', 'nav.admit'));
    // A sent application: its last date is not a date for the candidate.
    const kp: DashboardData['applications'] = { status: 'ok', value: [sent(KP)] };
    expect(dates('en', dataAt(C3, { applications: kp })).text).not.toContain('KP Constable');
  });

  it('TC-R1-97-51 (draft) no edit window for a draft after the last date', () => {
    // The API refuses an edit of an application that is not submitted.
    const applications: DashboardData['applications'] = { status: 'ok', value: [row('t_edit')] };
    const shown = dates('en', dataAt(CE, { applications }, [T_EDIT, ...D4_FACTS]));
    expect(shown.rows).toEqual([]);
    expect(shown.empty).toEqual([t('en', 'dashboard.dates.none')]);
  });

  it('TC-R1-97-51 (fee) the last date of a drive while its fee is not paid', () => {
    const due = sent(KP, { paymentState: 'pending', nextAction: { kind: 'pay', inactive: true } });
    const applications: DashboardData['applications'] = { status: 'ok', value: [due, sent(WC)] };
    expect(dates('en', dataAt(C3, { applications })).rows).toEqual([
      ['29 March 2024, 11:59 pm', 'Last date to pay the fee: KP Constable / Lady Constable 2024'],
      ['7 April 2024, 11:59 pm', 'Last date to apply: WBP SI / LSI 2024'],
    ]);
    // After the last date there is no date.
    const after = dates('bn', dataAt('2024-03-29T18:30:00.000Z', { applications }));
    expect(after.rows).toHaveLength(1);
    expect(after.text).not.toContain(due.names.bn);
  });

  it('TC-R1-97-51 (other) the opening dates, and no date', () => {
    expect(dates('en', dataAt(C0U)).rows).toEqual([
      ['1 March 2024, 12:00 am', 'Opens soon: KP Constable / Lady Constable 2024'],
      ['7 March 2024, 12:00 am', 'Opens soon: WBP Constable / Lady Constable 2024'],
      ['9 March 2024, 6:00 am', 'Opens soon: WBP SI / LSI 2024'],
    ]);
    for (const lang of LANGS) {
      const { rows, empty } = dates(lang, dataAt(C0));
      expect(rows).toEqual([]);
      expect(empty).toEqual([t(lang, 'dashboard.dates.none')]);
    }
  });
});

describe('a failed part of the dashboard', () => {
  it('TC-R1-97-54 (screen) a failed part says "not available now"', () => {
    const applications: DashboardData['applications'] = { status: 'ok', value: [sent(WC)] };
    for (const lang of LANGS) {
      const unavailable = t(lang, 'dashboard.tile.unavailable');
      const failed = (part: keyof DashboardData) => {
        const shown = show(lang, dataAt(C3, { applications, [part]: FAILED }));
        expect(shown.texts('h1')).toEqual([t(lang, 'nav.dashboard')]);
        const cards = shown.texts('.rb-dash-card');
        const wrong = cards.flatMap((text, i) => (text.endsWith(unavailable) ? [i] : []));
        shown.unmount();
        return { ...shown, wrong };
      };
      expect(failed('profile').wrong).toEqual([1]);
      expect(failed('drives').wrong).toEqual([]);

      const clock = failed('clock');
      expect(clock.wrong).toEqual([0]);
      expect(clock.text).toContain(t(lang, 'dashboard.dates.unavailable'));
      expect(clock.text).not.toContain(t(lang, 'dashboard.dates.none'));

      const list = failed('applications');
      expect(list.wrong).toEqual([2]);
      expect(list.text).toContain(t(lang, 'dashboard.apps.unavailable'));
      expect(list.text).not.toContain(t(lang, 'applications.empty.title'));
      // The page does not tell the candidate to start a new application.
      expect(list.text).toContain(t(lang, 'dashboard.next.unavailable'));
      expect(list.text).not.toContain(t(lang, 'applications.empty.action'));
    }
  });

  it('TC-R1-97-54 (screen) all parts failed: the 4 tiles still work', () => {
    const data: DashboardData = {
      profile: FAILED,
      applications: FAILED,
      drives: FAILED,
      clock: FAILED,
      draft: null,
    };
    for (const lang of LANGS) {
      const { container, find, text, texts, unmount } = show(lang, data);
      expect(
        Array.from(container.querySelectorAll('.rb-dash a'), (link) => link.getAttribute('href')),
      ).toEqual(PATHS.map((path) => (lang === 'bn' ? `/bn${path}` : path)));
      expect(texts('.rb-dash-next')).toEqual([t(lang, 'dashboard.next.unavailable')]);
      expect(find('.rb-btn')).toBeNull();
      expect(find('table, dl, .rb-dash-card-value')).toBeNull();
      expect(text).not.toMatch(/[0-9০-৯]/);
      expect(text).not.toContain('None');
      for (const key of [
        'applications.empty.title',
        'drives.empty',
        'dashboard.dates.none',
      ] as const)
        expect(text, key).not.toContain(t(lang, key));
      unmount();
    }
  });
});
