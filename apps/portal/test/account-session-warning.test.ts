// @vitest-environment jsdom
// The session warning p21 (components/account/SessionWarning.tsx): the native dialog opens 120 s
// before the idle end of the session, and the page logs out at the idle end. The calls to C are
// mocks; jsdom has no showModal and no close, so they are spies.
import { act, cleanup, render } from '@testing-library/react';
import { createElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const api = vi.hoisted(() => ({
  readSessionTimes: vi.fn(),
  extendSession: vi.fn(),
  logOut: vi.fn(),
}));

vi.mock('../lib/account-api.client', () => api);

const { SessionWarning } = await import('../components/account/SessionWarning.js');

const TIMES = { ok: true, value: { idleExpiresInSeconds: 1800, absoluteExpiresInSeconds: 43_200 } };

let showModal: ReturnType<typeof vi.fn>;
let close: ReturnType<typeof vi.fn>;
let assign: ReturnType<typeof vi.fn>;

async function advance(ms: number): Promise<void> {
  await act(async () => {
    vi.advanceTimersByTime(ms);
    await Promise.resolve();
    await Promise.resolve();
  });
}

async function mount(returnTo: string, lang: 'en' | 'bn' = 'en'): Promise<HTMLElement> {
  const { container } = render(createElement(SessionWarning, { lang, returnTo }));
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
  });
  return container;
}

beforeEach(() => {
  vi.useFakeTimers();
  for (const fn of Object.values(api)) fn.mockReset();
  api.readSessionTimes.mockResolvedValue(TIMES);
  api.extendSession.mockResolvedValue({ ok: true, value: null });
  api.logOut.mockResolvedValue({ ok: true, value: null });
  showModal = vi.fn(function (this: HTMLDialogElement) {
    this.setAttribute('open', '');
  });
  close = vi.fn(function (this: HTMLDialogElement) {
    this.removeAttribute('open');
  });
  HTMLDialogElement.prototype.showModal = showModal as unknown as () => void;
  HTMLDialogElement.prototype.close = close as unknown as () => void;
  assign = vi.fn();
  vi.stubGlobal('location', { assign });
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('the session warning', () => {
  it('TC-R1-44-48 (component) the warning comes 120 s before the idle end', async () => {
    const container = await mount('/account/change-email');
    expect(api.readSessionTimes).toHaveBeenCalledTimes(1);
    await advance(1_679_000);
    expect(showModal).toHaveBeenCalledTimes(0);
    await advance(1_000);
    expect(showModal).toHaveBeenCalledTimes(1);
    const dialog = container.querySelector('dialog');
    expect(dialog?.textContent).toContain('Your session ends in 2 minutes');
    expect(dialog?.textContent).toContain('Stay logged in to continue.');
    const stay = [...(dialog?.querySelectorAll('button') ?? [])].find(
      (b) => b.textContent === 'Stay logged in',
    );
    expect(stay).toBeDefined();
    const logOutLink = [...(dialog?.querySelectorAll('a') ?? [])].find(
      (a) => a.textContent === 'Log out',
    );
    expect(logOutLink?.getAttribute('href')).toBe('/log-out');

    await act(async () => {
      stay?.click();
      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(api.extendSession).toHaveBeenCalledTimes(1);
    expect(close).toHaveBeenCalledTimes(1);
    expect(api.readSessionTimes).toHaveBeenCalledTimes(2);

    // The new idle time: the warning again 120 s before its end, then the log-out at its end.
    await advance(1_680_000);
    expect(showModal).toHaveBeenCalledTimes(2);
    expect(api.logOut).not.toHaveBeenCalled();
    await advance(120_000);
    expect(api.logOut).toHaveBeenCalledTimes(1);
    expect(assign).toHaveBeenCalledWith(
      '/log-in?returnTo=%2Faccount%2Fchange-email&notice=session-ended',
    );
  });

  it('TC-R1-44-48 (component) with no click the page logs out 120 s after the warning', async () => {
    await mount('/account/change-email');
    await advance(1_680_000);
    expect(showModal).toHaveBeenCalledTimes(1);
    await advance(119_000);
    expect(api.logOut).not.toHaveBeenCalled();
    await advance(1_000);
    expect(api.logOut).toHaveBeenCalledTimes(1);
    expect(assign).toHaveBeenCalledTimes(1);
    expect(assign).toHaveBeenCalledWith(
      '/log-in?returnTo=%2Faccount%2Fchange-email&notice=session-ended',
    );
  });

  it('TC-R1-44-47 (component) a 401 of the session read goes to the log-in page', async () => {
    api.readSessionTimes.mockResolvedValue({
      ok: false,
      kind: 'code',
      status: 401,
      code: 'unauthorized',
      retryAfter: null,
    });
    await mount('/account/change-mobile');
    expect(assign).toHaveBeenCalledWith(
      '/log-in?returnTo=%2Faccount%2Fchange-mobile&notice=session-ended',
    );
    expect(showModal).not.toHaveBeenCalled();
  });

  it('R1-44 session warning: the Bengali page uses the Bengali log-in page', async () => {
    const container = await mount('/bn/account/change-email', 'bn');
    await advance(1_680_000);
    expect(container.querySelector('dialog')?.textContent).toContain(
      '২ মিনিট পরে আপনার সেশন শেষ হবে',
    );
    await advance(120_000);
    expect(assign).toHaveBeenCalledWith(
      '/bn/log-in?returnTo=%2Fbn%2Faccount%2Fchange-email&notice=session-ended',
    );
  });
});
