// @vitest-environment jsdom
// The page My applications (R1-23): 1 card for each application of the candidate summary, with the
// drive name, the application number, the state, the time of the last change and the next action,
// written with fixture entries of the answer of GET /candidate/v1/applications.
import type { ApplicationListItem } from '@prb/summary/applications-response';
import { t } from '@prb/ui';
import { cleanup, fireEvent, render, within } from '@testing-library/react';
import { createElement, type ReactElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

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
vi.mock('next/navigation', () => ({
  redirect: (url: string) => {
    throw new Error(`redirect ${url}`);
  },
}));

const { ApplicationsScreen, applicationsPage } =
  await import('../components/applications/ApplicationsScreen.js');

const TOKEN = 'a'.repeat(43);

const E1: ApplicationListItem = {
  driveCode: 'wbp_cons_2024',
  names: {
    en: 'WBP Constable / Lady Constable 2024',
    bn: 'পশ্চিমবঙ্গ পুলিশ কনস্টেবল / লেডি কনস্টেবল ২০২৪',
  },
  applicationNo: 'WC000001',
  state: 'submitted',
  paymentState: 'not_required',
  changedAt: '2024-03-10T06:30:00.000Z',
  nextAction: { kind: 'download', href: '/candidate/v1/drives/wbp_cons_2024/application/pdf' },
};

const E2: ApplicationListItem = {
  driveCode: 'kp_cons_2024',
  names: { en: 'KP Constable / Lady Constable 2024', bn: 'কেপি কনস্টেবল / লেডি কনস্টেবল ২০২৪' },
  applicationNo: 'KC000007',
  state: 'submitted',
  paymentState: 'pending',
  changedAt: '2024-03-10T07:30:00.000Z',
  nextAction: { kind: 'pay', inactive: true },
};

const DRAFT: ApplicationListItem = {
  driveCode: 'wbp_si_2024',
  names: { en: 'WBP SI / LSI 2024', bn: 'পশ্চিমবঙ্গ পুলিশ এসআই / এলএসআই ২০২৪' },
  applicationNo: null,
  state: 'draft',
  paymentState: null,
  changedAt: '2024-03-10T08:30:00.000Z',
  nextAction: { kind: 'none' },
};

function show(lang: 'en' | 'bn', applications: readonly ApplicationListItem[]) {
  return render(createElement(ApplicationsScreen, { lang, applications }));
}

function cards(view: ReturnType<typeof show>): HTMLElement[] {
  return view.getAllByRole('article');
}

function onlyCard(view: ReturnType<typeof show>): HTMLElement {
  const all = cards(view);
  expect(all).toHaveLength(1);
  return all[0] as HTMLElement;
}

function answer(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

afterEach(() => {
  cleanup();
  cookieJar.token = undefined;
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe('the page My applications', () => {
  it('TC-R1-23-23 1 card for each entry with the name, the number, the state, the last change and the action', () => {
    const view = show('en', [E1, E2]);
    const h1 = view.container.querySelectorAll('h1');
    expect(h1).toHaveLength(1);
    expect(h1[0]?.textContent).toBe('My applications');
    const all = cards(view);
    expect(all).toHaveLength(2);
    expect(all.map((card) => card.querySelector('h2')?.textContent)).toStrictEqual([
      E1.names.en,
      E2.names.en,
    ]);
    const card = within(all[0] as HTMLElement);
    expect(card.getByRole('heading', { level: 2 }).textContent).toBe(E1.names.en);
    expect(card.getByText(/Application number/)).toBeTruthy();
    expect(card.getByText('WC000001').className).toBe('rb-id');
    expect(card.getByText('Submitted – complete')).toBeTruthy();
    expect(card.getByText('Last change: 10 March 2024, 12:00 pm')).toBeTruthy();
    const links = card.getAllByRole('link');
    expect(links).toHaveLength(1);
    // R1-17 (lead request of 2026-12-16, TC-R1-17-64): the action downloads the application PDF.
    expect(links[0]?.textContent.startsWith('Download the application')).toBe(true);
    expect(links[0]?.getAttribute('href')).toBe(
      '/candidate/v1/drives/wbp_cons_2024/application/pdf',
    );
    expect(view.container.querySelector('table')).toBeNull();
  });

  it('TC-R1-23-24 the date is in Asia/Kolkata', () => {
    const view = show('en', [{ ...E1, changedAt: '2024-03-09T18:30:00.000Z' }]);
    const text = onlyCard(view).textContent;
    expect(text).toContain('10 March 2024, 12:00 am');
    expect(text).not.toContain('9 March');
  });

  it('TC-R1-23-25 Pay the fee is an inactive button with its reason', () => {
    const view = show('en', [E2]);
    const card = onlyCard(view);
    const button = within(card).getByRole('button', { name: 'Pay the fee' });
    expect(button.getAttribute('aria-disabled')).toBe('true');
    expect(button.hasAttribute('disabled')).toBe(false);
    const noteId = button.getAttribute('aria-describedby');
    expect(noteId).not.toBeNull();
    expect(document.getElementById(noteId ?? '')?.textContent).toBe('Payment is not open yet.');
    expect(card.querySelector('a')).toBeNull();
    const before = window.location.href;
    expect(fireEvent.click(button)).toBe(false);
    expect(window.location.href).toBe(before);
    expect(card.textContent).toContain('Submitted – fee not paid');
  });

  it('TC-R1-23-26 no Pay the fee for a zero-fee application', () => {
    const view = show('en', [E1]);
    const card = onlyCard(view);
    const text = card.textContent;
    expect(text).not.toContain('Pay the fee');
    expect(text).not.toContain('Payment is not open yet.');
    expect(text).not.toContain('₹');
    expect(within(card).queryAllByRole('button')).toHaveLength(0);
  });

  it('TC-R1-23-27 a closed drive with a draft has no action', () => {
    const view = show('en', [DRAFT]);
    const card = onlyCard(view);
    expect(within(card).getByRole('heading', { level: 2 }).textContent).toBe(DRAFT.names.en);
    // Lead fix 3 of 2026-12-16: the badge says it once; no line "Not submitted yet".
    expect(card.textContent).not.toContain('Not submitted yet');
    expect(card.textContent).toContain('Draft – not submitted');
    expect(card.textContent).not.toContain('Application number');
    expect(within(card).queryAllByRole('button')).toHaveLength(0);
    expect(within(card).queryAllByRole('link')).toHaveLength(0);
    expect(card.querySelector('.rb-card-foot')).toBeNull();
  });

  it('TC-R1-23-25 (draft time) a draft shows its start time, not a last change', () => {
    const view = show('en', [DRAFT]);
    const card = onlyCard(view);
    expect(card.textContent).toContain('Started: 10 March 2024, 2:00 pm');
    expect(card.textContent).not.toContain('Last change');
  });

  it('R1-23 L16 a draft with no application number and an open window links to its application page', () => {
    const view = show('en', [
      { ...DRAFT, nextAction: { kind: 'continue', href: '/drives/wbp_si_2024/apply' } },
    ]);
    const card = onlyCard(view);
    expect(card.textContent).not.toContain('Not submitted yet');
    expect(card.textContent).toContain('Draft – not submitted');
    expect(card.querySelector('.rb-id')).toBeNull();
    const links = within(card).getAllByRole('link');
    expect(links).toHaveLength(1);
    expect(links[0]?.textContent.startsWith('Continue the application')).toBe(true);
    expect(links[0]?.getAttribute('href')).toBe('/drives/wbp_si_2024/apply');
    expect(within(card).queryAllByRole('button')).toHaveLength(0);
  });

  it('TC-R1-23-28 an unknown state shows In process and no action', () => {
    for (const changes of [
      { state: 'held', paymentState: 'not_required' },
      { state: null, paymentState: null },
    ]) {
      const view = show('en', [{ ...E1, ...changes, nextAction: { kind: 'none' } }]);
      const card = onlyCard(view);
      expect(card.textContent).toContain('In process');
      expect(card.textContent).not.toContain('held');
      expect(within(card).queryAllByRole('link')).toHaveLength(0);
      expect(within(card).queryAllByRole('button')).toHaveLength(0);
      cleanup();
    }
  });

  it('TC-R1-68-74 a held application shows In process and a cancelled one shows Cancelled, each with no action', () => {
    for (const [lang, state, text] of [
      ['en', 'held', 'In process'],
      ['en', 'cancelled', 'Cancelled'],
      ['bn', 'held', t('bn', 'applications.state.other')],
      ['bn', 'cancelled', 'বাতিল'],
    ] as const) {
      const view = show(lang, [
        { ...E1, state, paymentState: 'not_required', nextAction: { kind: 'none' } },
      ]);
      const card = onlyCard(view);
      expect(card.textContent, `${lang} ${state}`).toContain(text);
      expect(card.textContent).not.toContain(state);
      expect(within(card).queryAllByRole('link')).toHaveLength(0);
      expect(within(card).queryAllByRole('button')).toHaveLength(0);
      cleanup();
    }
  });

  it('TC-R1-23-29 the Bengali page', () => {
    const view = show('bn', [E1, E2]);
    expect(view.container.querySelector('h1')?.textContent).toBe('আমার আবেদন');
    const all = cards(view);
    expect(all[0]?.querySelector('h2')?.textContent).toBe(E1.names.bn);
    const text = view.container.textContent;
    for (const key of [
      'applications.state.complete',
      'applications.action.download',
      'submitted.pay',
      'submitted.number',
    ] as const) {
      expect(text, key).toContain(t('bn', key));
    }
    const link = within(all[0] as HTMLElement).getByRole('link');
    // The PDF route of the API has no language part (R1-17, TC-R1-17-64).
    expect(link.getAttribute('href')).toBe('/candidate/v1/drives/wbp_cons_2024/application/pdf');
    const date = within(all[0] as HTMLElement).getByText(/১০ মার্চ ২০২৪/);
    expect(date.textContent).not.toMatch(/[0-9]/);
  });

  it('TC-R1-23-30 the empty state links to the advertisements', () => {
    const view = show('en', []);
    expect(view.getByText('You have no applications yet.')).toBeTruthy();
    const links = view.getAllByRole('link');
    expect(links).toHaveLength(1);
    expect(links[0]?.textContent).toBe('See the advertisements');
    expect(links[0]?.getAttribute('href')).toBe('/drives');
    expect(view.queryAllByRole('article')).toHaveLength(0);
    expect(view.container.querySelector('table')).toBeNull();
    cleanup();

    const bn = show('bn', []);
    const bnLinks = bn.getAllByRole('link');
    expect(bnLinks).toHaveLength(1);
    expect(bnLinks[0]?.textContent).toBe(t('bn', 'applications.empty.action'));
    expect(bnLinks[0]?.getAttribute('href')).toBe('/bn/drives');
  });

  it('TC-R1-23-33 (empty) the empty-state title is an h2 under the h1 (axe heading-order)', () => {
    const view = show('en', []);
    const title = view.getByRole('heading', { name: 'You have no applications yet.' });
    expect(title.tagName).toBe('H2');
    expect(view.container.querySelector('h3')).toBeNull();
  });

  it('TC-R1-23-38 (page) no session redirects to the log-in page with the return path', async () => {
    await expect(applicationsPage('en')).rejects.toThrow(
      'redirect /log-in?returnTo=%2Fapplications',
    );
    await expect(applicationsPage('bn')).rejects.toThrow(
      'redirect /bn/log-in?returnTo=%2Fbn%2Fapplications',
    );

    const fetchMock = vi.fn<typeof fetch>();
    vi.stubEnv('CANDIDATE_API_URL', 'http://127.0.0.1:3104');
    vi.stubGlobal('fetch', fetchMock);
    cookieJar.token = TOKEN;
    fetchMock.mockResolvedValueOnce(answer(401, { error: 'unauthorized' }));
    await expect(applicationsPage('en')).rejects.toThrow(
      'redirect /log-in?returnTo=%2Fapplications',
    );

    fetchMock.mockResolvedValueOnce(answer(200, { applications: [E1] }));
    const element: ReactElement = await applicationsPage('en');
    const view = render(element);
    expect(view.getAllByRole('article')).toHaveLength(1);
    expect(view.getByText('WC000001')).toBeTruthy();
  });

  it('R1-23 L7 the 2 pages are dynamic and use the language of their path', async () => {
    const en = await import('../app/applications/page.js');
    const bn = await import('../app/bn/applications/page.js');
    expect(en.dynamic).toBe('force-dynamic');
    expect(bn.dynamic).toBe('force-dynamic');
    await expect(en.default()).rejects.toThrow('redirect /log-in?returnTo=%2Fapplications');
    await expect(bn.default()).rejects.toThrow('redirect /bn/log-in?returnTo=%2Fbn%2Fapplications');
  });
});

describe('the condensed page My applications (R1-97)', () => {
  const HELD: ApplicationListItem = { ...E1, state: 'held', nextAction: { kind: 'none' } };
  const EDIT: ApplicationListItem = {
    ...E1,
    nextAction: {
      kind: 'download',
      href: '/candidate/v1/drives/wbp_cons_2024/application/pdf',
      edit: '/drives/wbp_cons_2024/apply?section=edit',
    },
  };

  it('TC-R1-97-74 (unit) a card has a head with the name, the state and the number, then 1 low bar', () => {
    const view = show('en', [E1, E2, DRAFT, HELD]);
    const all = cards(view);
    expect(all).toHaveLength(4);
    for (const [index, card] of all.entries()) {
      expect(card.classList.contains('rb-appcard'), String(index)).toBe(true);
      const [head, bar, ...rest] = Array.from(card.children);
      expect(rest).toHaveLength(0);
      expect(head?.querySelector('h2')).not.toBeNull();
      expect(head?.querySelectorAll('.rb-badge')).toHaveLength(1);
      expect(bar?.querySelector('.rb-dateline')).not.toBeNull();
      expect(head?.querySelector('a, button')).toBeNull();
    }
    expect(all.map((card) => card.querySelectorAll('.rb-card-foot').length)).toEqual([1, 1, 0, 0]);
    // No stage track (Q11 a): the data has only the state.
    expect(view.container.querySelector('ol, .rb-stage, progress')).toBeNull();
  });

  it('TC-R1-97-74 (unit) the tick is only on a complete application', () => {
    const view = show('en', [E1, E2, DRAFT, HELD, { ...HELD, state: 'cancelled' }]);
    const icons = cards(view).map((card) => card.querySelectorAll('.rb-badge svg').length);
    expect(icons).toEqual([1, 0, 0, 0, 0]);
    expect(view.container.querySelector('.rb-badge svg')?.getAttribute('aria-hidden')).toBe('true');
  });

  it('TC-R1-97-74 (unit) the download comes before the edit link, and only 1 is primary', () => {
    const links = within(onlyCard(show('en', [EDIT]))).getAllByRole('link');
    expect(links.map((link) => link.className)).toEqual([
      'rb-btn rb-btn-primary',
      'rb-btn rb-btn-secondary',
    ]);
    expect(links[1]?.getAttribute('href')).toBe('/drives/wbp_cons_2024/apply?section=edit');
  });

  it('TC-R1-97-74 (unit) a drive name breaks after its slash, a date line before the date or the time', () => {
    const card = onlyCard(show('en', [E1]));
    const parts = Array.from(card.querySelectorAll('h2 .rb-namepart'), (part) => part.textContent);
    expect(parts).toEqual(['WBP Constable /', 'Lady Constable 2024']);
    expect(card.querySelector('.rb-dateline')?.innerHTML).toBe(
      'Last change: <wbr>10 March 2024, <wbr>12:00 pm',
    );
  });
});
