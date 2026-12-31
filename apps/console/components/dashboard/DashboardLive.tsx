'use client';
// The figures of 1 drive with the control "Refresh" and the automatic refresh (the notes of the
// R1-24 test cases). Before the hydration "Refresh" is a link that loads the page again, so it
// works with no JavaScript. The automatic refresh runs 60 s after the last call (the load, a click
// on "Refresh" or the last automatic refresh) while the page is visible and sends the header
// X-Prb-Background: 1: it does not keep the session alive (owner question Q4).
// The time of the last refresh is a visible text outside the live region. The live region (only for
// a screen reader) says the time only after a refresh that the user started: the automatic refresh
// is not announced each minute.
import { Button } from '@prb/ui';
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactElement,
} from 'react';
import { loadStatistics } from '../../lib/admin-api.client';
import { updatedText } from '../../lib/dashboard-view';
import { endedPath } from '../../lib/session-ended';
import { DashboardFigures, type DashboardState } from './DashboardFigures';

export const REFRESH_MS = 60_000;

function subscribeNothing(): () => void {
  return () => undefined;
}

// false in the server render and in the hydration, true after it.
function useHydrated(): boolean {
  return useSyncExternalStore(
    subscribeNothing,
    () => true,
    () => false,
  );
}

export function DashboardLive({
  driveCode,
  initial,
  now,
}: {
  driveCode: string;
  initial: DashboardState;
  now: string;
}): ReactElement {
  const hydrated = useHydrated();
  const [view, setView] = useState(initial);
  const [shownAt, setShownAt] = useState(now);
  const [loading, setLoading] = useState(false);
  // The visible time text of the last refresh, and the text of the live region.
  const [updated, setUpdated] = useState('');
  const [announced, setAnnounced] = useState('');
  // A call runs: a second call does nothing (a double click, a tick during a click).
  const running = useRef(false);
  // The time of the last call (the page load is the first).
  const lastCall = useRef<number | undefined>(undefined);
  // The automatic refresh: 60 s after the last call, so a click on "Refresh" starts the 60 s again.
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const tick = useRef<() => void>(() => undefined);
  const schedule = useCallback((): void => {
    clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      tick.current();
    }, REFRESH_MS);
  }, []);

  const refresh = useCallback(
    async (background: boolean): Promise<void> => {
      if (running.current) return;
      running.current = true;
      lastCall.current = Date.now();
      schedule();
      if (!background) setLoading(true);
      try {
        const result = await loadStatistics(driveCode, { background });
        if (result.status === 'ok') {
          const at = new Date().toISOString();
          setView({ kind: 'figures', stats: result.value });
          setShownAt(at);
          setUpdated(updatedText(at));
          setAnnounced(background ? '' : updatedText(at));
        } else if (result.status === 'error' && result.http === 401) {
          // The session has ended. The same address as the warning (SessionWarning.tsx), which can
          // see the end at the same time and clear the cookie: a reload with no cookie opens the
          // sign-in page with no notice (R1-133).
          window.location.assign(endedPath(`${window.location.pathname}${window.location.search}`));
          return;
        } else if (!background) {
          setView({ kind: 'error' });
        } else {
          // A failed automatic refresh keeps the figures, but the time of the check moves on: the
          // old-figures notice shows when the figures are older than 300 s.
          setShownAt(new Date().toISOString());
        }
      } finally {
        running.current = false;
        setLoading(false);
      }
    },
    [driveCode, schedule],
  );

  useEffect(() => {
    tick.current = () => {
      // The next tick also when this one sends nothing (a hidden page, a call that still runs).
      schedule();
      if (document.visibilityState === 'visible') void refresh(true);
    };
    lastCall.current = Date.now();
    schedule();
    const onVisibility = (): void => {
      if (document.visibilityState !== 'visible') return;
      if (Date.now() - (lastCall.current ?? 0) >= REFRESH_MS) void refresh(true);
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      clearTimeout(timer.current);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [refresh, schedule]);

  return (
    <>
      <p aria-live="polite" className="rb-sr">
        {announced}
      </p>
      <div className="rb-console-live">
        {hydrated ? (
          <Button
            variant="secondary"
            type="button"
            busy={loading}
            onClick={() => {
              void refresh(false);
            }}
          >
            Refresh
          </Button>
        ) : (
          <Button variant="secondary" href={`/dashboard?drive=${encodeURIComponent(driveCode)}`}>
            Refresh
          </Button>
        )}
        {updated === '' ? null : <p id="figures-updated">{updated}</p>}
      </div>
      <DashboardFigures state={view} now={shownAt} />
    </>
  );
}
