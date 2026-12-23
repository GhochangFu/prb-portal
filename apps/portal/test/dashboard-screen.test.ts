// @vitest-environment jsdom
// The dashboard frame (R1-62, lead decision L3): the h1, the lead line and the 4 destinations as
// links in compact cards. The page needs a session; the screen reads no data and logs nothing.
import { t } from '@prb/ui';
import { cleanup, render } from '@testing-library/react';
import { createElement, type ReactElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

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
vi.mock('../lib/candidate-api.server.js', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  loadAccount: vi.fn(),
  loadContactRequest: vi.fn(() => Promise.resolve({ status: 'ok', value: { open: false } })),
}));

const { DashboardScreen, dashboardMetadata, dashboardPage } =
  await import('../components/dashboard/DashboardScreen.js');
const { loadAccount } = await import('../lib/candidate-api.server.js');
const { safeReturnTo } = await import('../lib/return-to.js');

const DESTS = [
  { key: 'nav.adverts', path: '/drives' },
  { key: 'nav.applications', path: '/applications' },
  { key: 'nav.admit', path: '/admit-cards' },
  { key: 'nav.profile', path: '/profile' },
] as const;

const CONSOLE = ['log', 'info', 'warn', 'error', 'debug'] as const;

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('the dashboard frame', () => {
  it('TC-R1-62-23 the dashboard screen reads no candidate data', () => {
    const fetchSpy = vi.fn();
    vi.stubGlobal('fetch', fetchSpy);
    const spies = CONSOLE.map((name) =>
      vi.spyOn(console, name).mockImplementation(() => undefined),
    );

    for (const lang of ['en', 'bn'] as const) {
      const { container, unmount } = render(createElement(DashboardScreen, { lang }));
      const h1 = container.querySelectorAll('h1');
      expect(h1).toHaveLength(1);
      expect(h1[0]?.textContent).toBe(t(lang, 'nav.dashboard'));
      expect(container.textContent).toContain(t(lang, 'dashboard.lead'));
      const list = container.querySelector('ul.rb-dash');
      expect(list?.classList.contains('rb-compact')).toBe(true);
      const links = Array.from(container.querySelectorAll('ul.rb-dash a'));
      expect(links.map((link) => [link.textContent, link.getAttribute('href')])).toEqual(
        DESTS.map((dest) => [t(lang, dest.key), lang === 'bn' ? `/bn${dest.path}` : dest.path]),
      );
      expect(container.innerHTML).not.toContain('style=');
      unmount();
    }

    expect(fetchSpy).not.toHaveBeenCalled();
    for (const spy of spies) expect(spy).not.toHaveBeenCalled();
  });

  it('TC-R1-62-19 (unit) no session goes to the log-in page with the return path', async () => {
    const load = vi.mocked(loadAccount);
    load.mockResolvedValue({ status: 'unauthorized' });
    await expect(dashboardPage('en')).rejects.toThrow('redirect /log-in?returnTo=%2Fdashboard');
    await expect(dashboardPage('bn')).rejects.toThrow(
      'redirect /bn/log-in?returnTo=%2Fbn%2Fdashboard',
    );

    load.mockResolvedValue({ status: 'ok', value: { registrationNumber: 'WBPRB26R0000001' } });
    const element: ReactElement = await dashboardPage('en');
    expect(element.type).toBe(DashboardScreen);
    expect(element.props).toEqual({ lang: 'en' });

    expect(safeReturnTo('/dashboard', 'en')).toBe('/dashboard');
    expect(safeReturnTo('/bn/dashboard', 'bn')).toBe('/bn/dashboard');
  });

  it('TC-R1-62-36 (unit) the title of the dashboard', () => {
    expect(dashboardMetadata('en')).toEqual({ title: 'Dashboard – WBPRB', robots: 'noindex' });
    expect(dashboardMetadata('bn').title).toBe('ড্যাশবোর্ড – WBPRB');
  });
});
