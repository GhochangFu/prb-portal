'use client';
// The signal of a page that is aborted when the page goes away: the bot check solver stops then,
// and no request starts after it (TC-R1-44-35).
import { useCallback, useEffect, useRef } from 'react';

export function useUnmountSignal(): () => AbortSignal {
  const controller = useRef<AbortController>(new AbortController());
  useEffect(() => {
    // A new controller for each mount (React mounts twice in development).
    if (controller.current.signal.aborted) controller.current = new AbortController();
    const current = controller.current;
    return () => {
      current.abort();
    };
  }, []);
  return useCallback(() => controller.current.signal, []);
}
