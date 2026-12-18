'use client';
// The warning before the end of the staff session (R1-52). The model is the session warning of the
// portal (apps/portal/components/account/SessionWarning.tsx). The timers use the browser clock;
// each read of the end of the session is a background read (X-Prb-Background: 1), so the timer
// never moves the idle end (R1-24 Q4). Only "Stay signed in" (or Escape) sends the extend: a real
// action of the staff member. No mouse or key listener extends the session.
import { Modal } from '@prb/ui';
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactElement,
} from 'react';
import { extendSession, readSession, signOut, type Call } from '../../lib/admin-api.client';
import { TEXT } from '../../lib/messages';
import { endedPath } from '../../lib/session-ended';
import { warningPlan, warningText, type SessionEnd } from '../../lib/session-warning';

/** The wait before a new read when a read fails (a network error or a 5xx). */
const RETRY_MS = 60_000;
const SECOND_MS = 1_000;

/** True when the admin group says that the session has ended (401). */
function isEnded(result: Call<unknown>): boolean {
  return result.status === 'error' && result.http === 401;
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

interface View {
  open: boolean;
  canStay: boolean;
  /** The text of the dialog (warningText with the time to the end). */
  text: string;
}

const CLOSED: View = { open: false, canStay: true, text: '' };

export function SessionWarning(props: { warningSeconds: number }): ReactElement {
  const { warningSeconds } = props;
  const [view, setView] = useState<View>(CLOSED);
  const timers = useRef<ReturnType<typeof setTimeout>[]>([]);
  const ticker = useRef<ReturnType<typeof setInterval> | undefined>(undefined);
  // The local time (ms of the browser clock) of the end of the session, and its kind.
  const endAt = useRef(0);
  const endsBy = useRef<SessionEnd['endsBy']>('idle');
  // 1 extend or 1 sign-out at a time.
  const busy = useRef(false);
  // False after the unmount: a read that ends later sets no timer and changes no page.
  const mounted = useRef(false);

  const stopTicker = useCallback((): void => {
    if (ticker.current !== undefined) clearInterval(ticker.current);
    ticker.current = undefined;
  }, []);

  const clearTimers = useCallback((): void => {
    for (const timer of timers.current) clearTimeout(timer);
    timers.current = [];
    stopTicker();
  }, [stopTicker]);

  const later = useCallback((ms: number, run: () => void): void => {
    timers.current.push(setTimeout(run, ms));
  }, []);

  // The session has ended: /sign-in/ended clears the cookie and shows the sign-in page with the
  // notice and the returnTo of this page.
  const toEnded = useCallback((): void => {
    clearTimers();
    window.location.assign(endedPath(`${window.location.pathname}${window.location.search}`));
  }, [clearTimers]);

  // The text of the dialog from the time that is left. It changes only when the words change.
  const textNow = useCallback((): string => {
    const left = Math.max(0, Math.ceil((endAt.current - Date.now()) / SECOND_MS));
    return warningText({ expiresInSeconds: left, endsBy: endsBy.current });
  }, []);

  const openDialog = useCallback((): void => {
    stopTicker();
    const canStay = endsBy.current === 'idle';
    setView({ open: true, canStay, text: textNow() });
    ticker.current = setInterval(() => {
      const text = textNow();
      setView((old) => (old.text === text ? old : { ...old, text }));
    }, SECOND_MS);
  }, [stopTicker, textNow]);

  const closeDialog = useCallback((): void => {
    stopTicker();
    setView((old) => (old.open ? { ...old, open: false } : old));
  }, [stopTicker]);

  // Sets the timers of the show time and of the end from an answer of the admin group. The
  // functions of the 2 timers call `plan` again, so they are set through refs.
  const onShowTime = useRef<() => void>(() => undefined);
  const onEndTime = useRef<() => void>(() => undefined);

  const plan = useCallback(
    (end: SessionEnd): void => {
      clearTimers();
      const next = warningPlan(end, warningSeconds);
      if (!next.show) {
        toEnded();
        return;
      }
      endAt.current = Date.now() + next.endAfterSeconds * SECOND_MS;
      endsBy.current = end.endsBy;
      if (next.showAfterSeconds > 0) {
        closeDialog();
        later(next.showAfterSeconds * SECOND_MS, () => {
          onShowTime.current();
        });
      } else {
        openDialog();
      }
      later(next.endAfterSeconds * SECOND_MS, () => {
        onEndTime.current();
      });
    },
    [clearTimers, closeDialog, later, openDialog, toEnded, warningSeconds],
  );

  // The first read (at the mount, and again after a failed first read).
  const start = useCallback(async (): Promise<void> => {
    const result = await readSession({ background: true });
    if (!mounted.current) return;
    if (result.status === 'ok') plan(result.value);
    else if (isEnded(result)) toEnded();
    else later(RETRY_MS, () => void start());
  }, [later, plan, toEnded]);

  // At the show time: another tab (or a page load) can have moved the idle end. `plan` opens the
  // dialog only when the new answer has no time left before the show time.
  onShowTime.current = () => {
    void readSession({ background: true }).then((result) => {
      if (!mounted.current) return;
      if (result.status === 'ok') plan(result.value);
      else if (isEnded(result)) toEnded();
      else openDialog(); // the end timer stays
    });
  };

  // At the end time: the session has ended, or another tab moved the end.
  onEndTime.current = () => {
    void readSession({ background: true }).then((result) => {
      if (!mounted.current) return;
      if (result.status === 'ok') plan(result.value);
      else if (isEnded(result)) toEnded();
      else {
        later(RETRY_MS, () => {
          onEndTime.current();
        });
      }
    });
  };

  useEffect(() => {
    mounted.current = true;
    void start();
    return () => {
      mounted.current = false;
      clearTimers();
    };
  }, [clearTimers, start]);

  // "Stay signed in", Enter on it, and Escape: 1 extend.
  const stay = (): void => {
    if (busy.current) return;
    busy.current = true;
    void extendSession().then((result) => {
      busy.current = false;
      if (!mounted.current) return;
      if (result.status === 'ok') plan(result.value);
      else if (isEnded(result)) toEnded();
      // Another failure: the dialog stays open, and the staff member can try again.
    });
  };

  // "Sign out": the same as the button of /sign-out.
  const leave = (): void => {
    if (busy.current) return;
    busy.current = true;
    void signOut().then((result) => {
      busy.current = false;
      if (result.status === 'ok') {
        clearTimers();
        window.location.assign('/sign-in?notice=signed-out');
      } else if (isEnded(result)) toEnded();
    });
  };

  return (
    <div onKeyDown={keepFocusIn}>
      <Modal
        alert
        open={view.open}
        title={TEXT.warningTitle}
        {...(view.canStay ? { safeAction: { label: TEXT.warningStay, onClick: stay } } : {})}
        otherAction={{ label: TEXT.warningSignOut, onClick: leave }}
        onClose={() => {
          // Escape extends the idle session (owner question 7). At the time limit no action can
          // extend the session: Escape does nothing (planner decision P12).
          if (view.canStay) stay();
        }}
      >
        <p>{view.text}</p>
      </Modal>
    </div>
  );
}
