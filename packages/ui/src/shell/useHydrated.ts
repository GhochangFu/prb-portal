'use client';
// False in the server markup and in the first render of hydration; true after it. The shell uses
// it so that a phone menu works with no JavaScript: before hydration the menus have no
// `data-open` (the phone CSS shows them open) and the toggles are hidden.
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
