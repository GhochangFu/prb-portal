// @vitest-environment jsdom
// lib/use-unmount-signal.ts: the signal that stops the work of a page (the bot check solver) when
// the page goes away (TC-R1-44-35).
import { renderHook } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { useUnmountSignal } from '../lib/use-unmount-signal.js';

describe('useUnmountSignal', () => {
  it('TC-R1-44-35 (unmount) the signal of the page is aborted when the page goes away', () => {
    const { result, unmount } = renderHook(() => useUnmountSignal());
    const signal = result.current();
    expect(signal.aborted).toBe(false);
    unmount();
    expect(signal.aborted).toBe(true);
  });
});
