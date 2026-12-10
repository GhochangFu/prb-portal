'use client';
// The session warning p21 (planner decision P11): the native dialog of @prb/ui opens 2 minutes
// before the idle end of the session. "Stay logged in" extends the session; at the idle end the
// page ends the session and goes to the log-in page. Before the warning and before the end, the
// page reads the times of the session again (another call can have moved the idle end).
import { languageHref, Modal, type Lang } from '@prb/ui';
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactElement,
} from 'react';
import { extendSession, logOut, readSessionTimes } from '../../lib/account-api.client';
import { ACCOUNT_ROUTES, logInHrefFor } from '../../lib/account-paths';
import type { ApiResult } from '../../lib/account-api.types';
import { at } from './messages';

/** The warning comes this time before the idle end. */
const WARNING_SECONDS = 120;
/** The idle time of a new or extended session (R1-06 default). The page uses it when the first
 *  read of the session times fails; the reads before the warning and the end correct it. */
const DEFAULT_IDLE_SECONDS = 1800;

/** True when C says that the session has ended (401). */
function isUnauthorized(result: ApiResult<unknown>): boolean {
  return !result.ok && result.kind === 'code' && result.code === 'unauthorized';
}

// Tab on the last control of the open dialog goes to the first one, and Shift+Tab on the first one
// goes to the last one: the focus stays in the dialog (Chromium moves it out of a modal dialog to
// the browser controls).
function keepFocusIn(event: KeyboardEvent<HTMLDivElement>): void {
  if (event.key !== 'Tab') return;
  const dialog = event.currentTarget.querySelector('dialog[open]');
  if (dialog === null) return;
  const controls = [...dialog.querySelectorAll<HTMLElement>('a[href], button')];
  const first = controls[0];
  const last = controls.at(-1);
  if (first === undefined || last === undefined) return;
  const active = document.activeElement;
  if (!event.shiftKey && active === last) {
    event.preventDefault();
    first.focus();
  } else if (event.shiftKey && active === first) {
    event.preventDefault();
    last.focus();
  }
}

export function SessionWarning(props: { lang: Lang; returnTo: string }): ReactElement {
  const { lang, returnTo } = props;
  const [open, setOpen] = useState(false);
  const timers = useRef<ReturnType<typeof setTimeout>[]>([]);
  // False after the unmount: a read that ends later sets no timer and ends no session.
  const mounted = useRef(false);
  const gone = useCallback((): boolean => !mounted.current, []);

  const clearTimers = useCallback((): void => {
    for (const timer of timers.current) clearTimeout(timer);
    timers.current = [];
  }, []);

  const toLogIn = useCallback((): void => {
    window.location.assign(logInHrefFor(lang, { returnTo, notice: 'session-ended' }));
  }, [lang, returnTo]);

  const end = useCallback((): void => {
    clearTimers();
    setOpen(false);
    void logOut().finally(toLogIn);
  }, [clearTimers, toLogIn]);

  // Reads the times of the session and sets the 2 timers from them. Each other call of the page
  // with the session moves the idle end on the server, and GET /candidate/v1/session does not
  // move it: so the page reads the times again before the warning ('warn') and before the log-out
  // at the idle end ('end'), and sets new timers when the server has more time left.
  const check = useCallback(
    async (step: 'start' | 'warn' | 'end'): Promise<void> => {
      let result = await readSessionTimes();
      if (gone()) return;
      // At the idle end a failed read (timeout, 5xx, network) must not end a live session: the
      // page reads once more, and ends the session only when that read fails too.
      if (step === 'end' && !result.ok && !isUnauthorized(result)) {
        result = await readSessionTimes();
        if (gone()) return;
      }
      let idleSeconds: number;
      if (result.ok) idleSeconds = result.value.idleExpiresInSeconds;
      else if (step === 'end') {
        end();
        return;
      } else if (isUnauthorized(result)) {
        clearTimers();
        setOpen(false);
        toLogIn();
        return;
      } else if (step === 'warn') {
        setOpen(true); // the timer of the idle end stays
        return;
      } else {
        // The first read failed (timeout, 5xx, network): with no timer the page would never warn
        // nor end, so it sets the timers from the default idle time.
        idleSeconds = DEFAULT_IDLE_SECONDS;
      }
      if (idleSeconds <= 0) {
        end();
        return;
      }
      clearTimers();
      const idleMs = idleSeconds * 1000;
      const warnMs = idleMs - WARNING_SECONDS * 1000;
      if (warnMs > 0) {
        setOpen(false);
        timers.current.push(
          setTimeout(() => {
            void check('warn');
          }, warnMs),
        );
      } else {
        setOpen(true);
      }
      timers.current.push(
        setTimeout(() => {
          void check('end');
        }, idleMs),
      );
    },
    [clearTimers, end, gone, toLogIn],
  );

  useEffect(() => {
    mounted.current = true;
    void check('start');
    return () => {
      mounted.current = false;
      clearTimers();
    };
  }, [check, clearTimers]);

  async function stay(): Promise<void> {
    setOpen(false);
    const result = await extendSession();
    if (!result.ok && result.kind === 'code' && result.code === 'unauthorized') {
      clearTimers();
      toLogIn();
      return;
    }
    await check('start');
  }

  return (
    <div onKeyDown={keepFocusIn}>
      <Modal
        open={open}
        lang={lang}
        title={at(lang, 'account.session.title')}
        safeAction={{
          label: at(lang, 'account.session.stay'),
          onClick: () => {
            void stay();
          },
        }}
        otherAction={{
          label: at(lang, 'account.session.logOut'),
          href: languageHref(ACCOUNT_ROUTES.logOut, lang),
        }}
        onClose={() => {
          setOpen(false);
        }}
      >
        <p>{at(lang, 'account.session.body')}</p>
      </Modal>
    </div>
  );
}
