// @vitest-environment jsdom
// The minimal Admit cards page (R1-62, owner answer OQ3 (b) of 2026-12-17): the h1 and 1 empty
// line in the frame of the dashboard. The page needs a session; the screen reads no data, makes no
// request and logs nothing.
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
}));

const { AdmitCardsScreen, admitCardsMetadata, admitCardsPage } =
  await import('../components/admit-cards/AdmitCardsScreen.js');
const { loadAccount } = await import('../lib/candidate-api.server.js');
const { safeReturnTo } = await import('../lib/return-to.js');

const CONSOLE = ['log', 'info', 'warn', 'error', 'debug'] as const;

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('the Admit cards page', () => {
  it('TC-R1-62-41 (unit) the h1 and the empty line in English and Bengali', () => {
    for (const lang of ['en', 'bn'] as const) {
      const { container, unmount } = render(createElement(AdmitCardsScreen, { lang }));
      const h1 = container.querySelectorAll('h1');
      expect(h1).toHaveLength(1);
      expect(h1[0]?.textContent).toBe(t(lang, 'nav.admit'));
      const lines = Array.from(container.querySelectorAll('p')).map((p) => p.textContent);
      expect(lines).toEqual([t(lang, 'admitCards.empty')]);
      expect(container.querySelectorAll('a, button, form, input')).toHaveLength(0);
      expect(container.innerHTML).not.toContain('style=');
      unmount();
    }
    expect(t('en', 'admitCards.empty')).toBe('You have no admit card yet.');
  });

  it('TC-R1-62-46 (unit) the screen reads no data, makes no request and logs nothing', () => {
    const fetchSpy = vi.fn();
    vi.stubGlobal('fetch', fetchSpy);
    const spies = CONSOLE.map((name) =>
      vi.spyOn(console, name).mockImplementation(() => undefined),
    );
    for (const lang of ['en', 'bn'] as const) {
      const { unmount } = render(createElement(AdmitCardsScreen, { lang }));
      unmount();
    }
    expect(fetchSpy).not.toHaveBeenCalled();
    for (const spy of spies) expect(spy).not.toHaveBeenCalled();
  });

  it('TC-R1-62-40 (unit) no session goes to the log-in page with the return path', async () => {
    const load = vi.mocked(loadAccount);
    load.mockResolvedValue({ status: 'unauthorized' });
    await expect(admitCardsPage('en')).rejects.toThrow('redirect /log-in?returnTo=%2Fadmit-cards');
    await expect(admitCardsPage('bn')).rejects.toThrow(
      'redirect /bn/log-in?returnTo=%2Fbn%2Fadmit-cards',
    );

    load.mockReset();
    load.mockResolvedValue({ status: 'ok', value: { registrationNumber: 'WBPRB26R0000001' } });
    const element: ReactElement = await admitCardsPage('en');
    expect(element.type).toBe(AdmitCardsScreen);
    expect(element.props).toEqual({ lang: 'en' });
    // The session check is the account read of the shell (the same cached request), no other read.
    expect(load).toHaveBeenCalledTimes(1);
    expect(load).toHaveBeenCalledWith('session-token');

    expect(safeReturnTo('/admit-cards', 'en')).toBe('/admit-cards');
    expect(safeReturnTo('/bn/admit-cards', 'bn')).toBe('/bn/admit-cards');
  });

  it('TC-R1-62-42 (unit) the title of the page', () => {
    expect(admitCardsMetadata('en')).toEqual({ title: 'Admit cards – WBPRB', robots: 'noindex' });
    expect(admitCardsMetadata('bn').title).toBe(`${t('bn', 'nav.admit')} – WBPRB`);
  });
});
