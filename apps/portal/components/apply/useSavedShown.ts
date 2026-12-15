'use client';
// The saved text of the step card head (R1-59 W4, planner decision P6; R1-60 P21). After a save
// that asked for a settle, the step card mounts with no saved text and gets it 100 ms later, so
// that a screen reader reads the change of its live region. The server render and the first client
// render are equal, because no settle is pending then. After that the text follows each new
// savedAt of the view (the upload step stays mounted while its view changes).
import { useEffect, useState } from 'react';
import { savedSettlePending } from './ApplyLive';

/** view.savedAt; but undefined for 100 ms after the mount when a save asked for a settle (R1-59 P6). It follows each new savedAt. */
export function useSavedShown(savedAt: string | null): string | undefined {
  const [delayed, setDelayed] = useState(() => savedSettlePending());
  useEffect(() => {
    if (!delayed) return undefined;
    const timer = window.setTimeout(() => {
      setDelayed(false);
    }, 100);
    return () => {
      window.clearTimeout(timer);
    };
    // Only at the mount.
  }, []);
  return delayed ? undefined : (savedAt ?? undefined);
}
