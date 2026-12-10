'use client';
// A guard against a double submit: a ref, so that 2 submits in the same render start 1 task.
import { useCallback, useRef, useState } from 'react';

/** run(task) starts the task only when no task runs (a ref, not only state). */
export function useBusy(): { busy: boolean; run(task: () => Promise<void>): void } {
  const running = useRef(false);
  const [busy, setBusy] = useState(false);
  const run = useCallback((task: () => Promise<void>): void => {
    if (running.current) return;
    running.current = true;
    setBusy(true);
    void task().finally(() => {
      running.current = false;
      setBusy(false);
    });
  }, []);
  return { busy, run };
}
