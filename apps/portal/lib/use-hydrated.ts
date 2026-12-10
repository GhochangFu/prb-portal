'use client';
// False in the server markup and in the first render of hydration; true after it. A submit button
// is disabled until then (planner decision P9): with no JavaScript a native submit can put a field
// in a URL or send a password to the portal server.
import { useSyncExternalStore } from 'react';

function subscribe(): () => void {
  return () => undefined;
}

export function useHydrated(): boolean {
  return useSyncExternalStore(
    subscribe,
    () => true,
    () => false,
  );
}
