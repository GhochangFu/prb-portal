// @vitest-environment jsdom
// The session warning p21 (components/account/SessionWarning.tsx): the native dialog opens 120 s
// before the idle end of the session, and the page logs out at the idle end. Before each of the 2
// steps the page reads the times of the session again, because each other call of the page with
// the session moves the idle end. The calls to C are mocks of a server whose idle end is
// `idleEnd` on the fake clock; jsdom has no showModal and no close, so they are spies.
import { act, cleanup, fireEvent, render } from '@testing-library/react';
import { createElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const api = vi.hoisted(() => ({
  readSessionTimes: vi.fn(),
  extendSession: vi.fn(),
  logOut: vi.fn(),
}));

vi.mock('../lib/account-api.client', () => api);

const { SessionWarning } = await import('../components/account/SessionWarning.js');

const IDLE_MS = 1_800_000;
const UNAUTHORIZED = {
  ok: false,
  kind: 'code',
  status: 401,
  code: 'unauthorized',
  retryAfter: null,
};

// The idle end of the session on the server, in ms of the fake clock.
let idleEnd = 0;

// GET /candidate/v1/session of the server: the seconds left (rounded up), or 401 after the end.
function serverTimes() {
  const left = Math.ceil((idleEnd - Date.now()) / 1000);
  return left > 0
    ? { ok: true, value: { idleExpiresInSeconds: left, absoluteExpiresInSeconds: 43_200 } }
    : UNAUTHORIZED;
}

// Another call of the page with the session (or a call of another tab) moves the idle end.
function otherCall(): void {
  idleEnd = Date.now() + IDLE_MS;
}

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
  idleEnd = Date.now() + IDLE_MS;
  api.readSessionTimes.mockImplementation(() => Promise.resolve(serverTimes()));
  api.extendSession.mockImplementation(() => {
    otherCall();
    return Promise.resolve({ ok: true, value: null });
  });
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
    // 1 read at the mount, 1 before the warning, 1 after the extension.
    expect(api.readSessionTimes).toHaveBeenCalledTimes(3);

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

  it('TC-R1-44-48 (component) a call that moved the idle end delays the warning', async () => {
    await mount('/account/change-email');
    await advance(1_000_000);
    otherCall();
    // The first warning time: the page reads the session again, and the server has 1 120 s left.
    await advance(680_000);
    expect(api.readSessionTimes).toHaveBeenCalledTimes(2);
    expect(showModal).not.toHaveBeenCalled();
    // The new warning time is 120 s before the new idle end (1 000 000 + 1 800 000 ms).
    await advance(999_000);
    expect(showModal).not.toHaveBeenCalled();
    await advance(1_000);
    expect(showModal).toHaveBeenCalledTimes(1);
    expect(api.logOut).not.toHaveBeenCalled();
    expect(assign).not.toHaveBeenCalled();
  });

  it('TC-R1-44-48 (component) a call that moved the idle end during the warning stops the log-out', async () => {
    await mount('/account/change-email');
    await advance(1_680_000);
    expect(showModal).toHaveBeenCalledTimes(1);
    otherCall();
    // The old idle end: the page reads the session again; the server has 1 680 s left.
    await advance(120_000);
    expect(api.logOut).not.toHaveBeenCalled();
    expect(assign).not.toHaveBeenCalled();
    expect(close).toHaveBeenCalledTimes(1);
    await advance(1_559_000);
    expect(showModal).toHaveBeenCalledTimes(1);
    await advance(1_000);
    expect(showModal).toHaveBeenCalledTimes(2);
    await advance(120_000);
    expect(api.logOut).toHaveBeenCalledTimes(1);
    expect(assign).toHaveBeenCalledWith(
      '/log-in?returnTo=%2Faccount%2Fchange-email&notice=session-ended',
    );
  });

  it('TC-R1-44-48 (component) a failed read before the warning shows the warning', async () => {
    await mount('/account/change-email');
    api.readSessionTimes.mockResolvedValueOnce({ ok: false, kind: 'unavailable' });
    await advance(1_680_000);
    expect(showModal).toHaveBeenCalledTimes(1);
    await advance(120_000);
    expect(api.logOut).toHaveBeenCalledTimes(1);
    expect(assign).toHaveBeenCalledTimes(1);
  });

  it('TC-R1-44-48 (component) a failed first read sets the timers from the default idle time', async () => {
    api.readSessionTimes.mockResolvedValueOnce({ ok: false, kind: 'unavailable' });
    await mount('/account/change-email');
    expect(api.readSessionTimes).toHaveBeenCalledTimes(1);
    await advance(1_679_000);
    expect(showModal).not.toHaveBeenCalled();
    // The warning time of the default idle time (1 800 s): the page reads the session again.
    await advance(1_000);
    expect(api.readSessionTimes).toHaveBeenCalledTimes(2);
    expect(showModal).toHaveBeenCalledTimes(1);
    await advance(120_000);
    expect(api.logOut).toHaveBeenCalledTimes(1);
    expect(assign).toHaveBeenCalledWith(
      '/log-in?returnTo=%2Faccount%2Fchange-email&notice=session-ended',
    );
  });

  it('TC-R1-44-47 (component) a 401 of the session read goes to the log-in page', async () => {
    api.readSessionTimes.mockResolvedValue(UNAUTHORIZED);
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

describe('the session warning: the other paths', () => {
  function controls(container: HTMLElement): HTMLElement[] {
    return [...container.querySelectorAll<HTMLElement>('dialog a[href], dialog button')];
  }

  it('TC-R1-44-80 (component) Tab and Shift+Tab keep the focus in the open warning', async () => {
    const container = await mount('/account/change-email');
    const dialog = container.querySelector('dialog') as HTMLDialogElement;
    // Closed: Tab does nothing.
    fireEvent.keyDown(dialog, { key: 'Tab' });
    await advance(1_680_000);
    const all = controls(container);
    expect(all.length).toBeGreaterThanOrEqual(2);
    const first = all[0] as HTMLElement;
    const last = all.at(-1) as HTMLElement;

    last.focus();
    const tab = fireEvent.keyDown(last, { key: 'Tab' });
    expect(tab).toBe(false);
    expect(document.activeElement).toBe(first);

    const back = fireEvent.keyDown(first, { key: 'Tab', shiftKey: true });
    expect(back).toBe(false);
    expect(document.activeElement).toBe(last);

    // Tab inside the dialog, and other keys, keep the browser behaviour.
    first.focus();
    expect(fireEvent.keyDown(first, { key: 'Tab' })).toBe(true);
    expect(fireEvent.keyDown(first, { key: 'Enter' })).toBe(true);
    expect(document.activeElement).toBe(first);
  });

  it('TC-R1-44-48 (component) the Close button closes the warning and the log-out stays at the idle end', async () => {
    const container = await mount('/account/change-email');
    await advance(1_680_000);
    const closeButton = container.querySelector<HTMLButtonElement>('.rb-modal-close');
    expect(closeButton).not.toBeNull();
    await act(async () => {
      closeButton?.click();
      await Promise.resolve();
    });
    expect(close).toHaveBeenCalledTimes(1);
    await advance(120_000);
    expect(api.logOut).toHaveBeenCalledTimes(1);
  });

  it('TC-R1-44-48 (component) a session with no time left logs out at once', async () => {
    api.readSessionTimes.mockResolvedValue({
      ok: true,
      value: { idleExpiresInSeconds: 0, absoluteExpiresInSeconds: 43_200 },
    });
    await mount('/account/change-mobile');
    await act(async () => {
      await Promise.resolve();
    });
    expect(api.logOut).toHaveBeenCalledTimes(1);
    expect(assign).toHaveBeenCalledWith(
      '/log-in?returnTo=%2Faccount%2Fchange-mobile&notice=session-ended',
    );
  });

  it('TC-R1-44-47 (component) a 401 of Stay logged in goes to the log-in page', async () => {
    api.extendSession.mockResolvedValue(UNAUTHORIZED);
    const container = await mount('/account/change-email');
    await advance(1_680_000);
    const stay = [...container.querySelectorAll('button')].find(
      (b) => b.textContent === 'Stay logged in',
    );
    await act(async () => {
      stay?.click();
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(assign).toHaveBeenCalledWith(
      '/log-in?returnTo=%2Faccount%2Fchange-email&notice=session-ended',
    );
    expect(api.readSessionTimes).toHaveBeenCalledTimes(2);
    // The timers are gone: no log-out later.
    await advance(300_000);
    expect(api.logOut).not.toHaveBeenCalled();
  });

  it('TC-R1-44-48 (component) a read that ends after the page left sets no timer', async () => {
    let answer: (value: unknown) => void = () => undefined;
    api.readSessionTimes.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          answer = resolve;
        }),
    );
    const { unmount } = render(
      createElement(SessionWarning, { lang: 'en', returnTo: '/account/change-email' }),
    );
    unmount();
    await act(async () => {
      answer({ ok: true, value: { idleExpiresInSeconds: 1, absoluteExpiresInSeconds: 43_200 } });
      await Promise.resolve();
      await Promise.resolve();
    });
    // The read gave 1 s: a timer set after the unmount would log the candidate out from the
    // next page.
    await advance(IDLE_MS);
    expect(api.readSessionTimes).toHaveBeenCalledTimes(1);
    expect(api.logOut).not.toHaveBeenCalled();
    expect(assign).not.toHaveBeenCalled();
  });

  it('TC-R1-44-48 (component) at the idle end a failed read is read once more before the log-out', async () => {
    await mount('/account/change-email');
    await advance(1_680_000);
    expect(showModal).toHaveBeenCalledTimes(1);
    // Another tab moved the idle end; the first read at the idle end fails (5xx, network).
    otherCall();
    api.readSessionTimes.mockResolvedValueOnce({ ok: false, kind: 'unavailable' });
    await advance(120_000);
    await advance(0);
    expect(api.readSessionTimes).toHaveBeenCalledTimes(4);
    expect(api.logOut).not.toHaveBeenCalled();
    expect(assign).not.toHaveBeenCalled();
  });

  it('TC-R1-44-48 (component) at the idle end 2 failed reads log out', async () => {
    await mount('/account/change-email');
    await advance(1_680_000);
    api.readSessionTimes
      .mockResolvedValueOnce({ ok: false, kind: 'unavailable' })
      .mockResolvedValueOnce({ ok: false, kind: 'unavailable' });
    await advance(120_000);
    await advance(0);
    expect(api.readSessionTimes).toHaveBeenCalledTimes(4);
    expect(api.logOut).toHaveBeenCalledTimes(1);
    expect(assign).toHaveBeenCalledWith(
      '/log-in?returnTo=%2Faccount%2Fchange-email&notice=session-ended',
    );
  });
});
