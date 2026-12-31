'use client';
// The live region of the application page (R1-14 item gate, WCAG 4.1.3): 1 element with
// role="status" that stays mounted while the sections change (it is outside the parts with a React
// key). Its text is set after the change, so a screen reader reads it: "Draft saved at <time>" after
// the save of the last step, or "Your application changed in another window ...". After the save of
// another step the head of the new step card has the saved text (R1-59 W4: 1 visible text and 1
// live region).
//
// After a save that goes to the next section, after the save of the last section, after a reload
// of a "changed" answer and after a start, the button that had the focus is gone. The form of the
// new section then puts the focus on its heading (settleSection). The request goes through a
// module value, because the part that asks (the save, the start button) is unmounted before the
// form of the new section mounts.
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactElement,
  type ReactNode,
} from 'react';
import { FileMemoryContext } from './files/FileMemory';
import { createFileMemory } from './files/memory';

/** The id of the live region. */
export const LIVE_ID = 'rb-apply-live';

/** The id of the heading of the section (FormSection with the id rb-apply-section). */
export const SECTION_HEADING_ID = 'rb-apply-section-title';

interface Settle {
  message: string | undefined;
  /** A save asked: the next step card shows its saved text after the mount (R1-59 P6). */
  saved: boolean;
  /** The form also shows the message as visible text (a refusal of the submit, R1-16). */
  notice: boolean;
}

// The request of the part that is gone; the next form of a section takes it (1 time).
let pending: Settle | undefined;

/**
 * Asks the form of the next section to take the focus and to announce the message. `saved` true:
 * a save asks; the next step card shows its saved text after the mount (R1-59 P6), so that a screen
 * reader reads the change of its live region.
 */
export function requestSettle(message?: string, saved = false): void {
  pending = { message, saved, notice: false };
}

/**
 * As requestSettle, and the form that takes the request also shows the message as visible text
 * (useSettleOnMount gives it to onNotice): draft_changed and profile_changed of the submit (R1-16
 * review round 2), where the preview mounts again with no tick.
 */
export function requestSettleWithNotice(message: string): void {
  pending = { message, saved: false, notice: true };
}

/** true when a save asked for a settle that no form took yet. A read: it changes nothing. */
export function savedSettlePending(): boolean {
  return pending?.saved === true;
}

function takeSettle(): Settle | undefined {
  const request = pending;
  pending = undefined;
  return request;
}

const AnnounceContext = createContext<(message: string) => void>(() => undefined);

export function ApplyLive({ children }: { children?: ReactNode }): ReactElement {
  const [text, setText] = useState('');
  // The files of the previews (R1-153) stay while the candidate goes from step to step.
  const [memory] = useState(() => createFileMemory());
  const timer = useRef<number | undefined>(undefined);
  const announce = useCallback((message: string) => {
    // The text goes first, then the new text comes after a short time: a screen reader reads a
    // change of the text, also when the new text is the same as the old text.
    window.clearTimeout(timer.current);
    setText('');
    timer.current = window.setTimeout(() => {
      setText(message);
    }, 100);
  }, []);
  useEffect(
    () => () => {
      window.clearTimeout(timer.current);
    },
    [],
  );
  return (
    <AnnounceContext.Provider value={announce}>
      <FileMemoryContext.Provider value={memory}>
        <p id={LIVE_ID} className="rb-sr" role="status" aria-live="polite">
          {text}
        </p>
        {children}
      </FileMemoryContext.Provider>
    </AnnounceContext.Provider>
  );
}

/** Puts the focus on the heading of the section, or on the element of the id (tabindex -1). */
export function focusSectionHeading(id: string = SECTION_HEADING_ID): void {
  const heading = document.getElementById(id);
  if (heading === null) return;
  heading.tabIndex = -1;
  heading.focus();
}

/** The announce function of the live region of the page. */
export function useAnnounce(): (message: string) => void {
  return useContext(AnnounceContext);
}

/**
 * For the form of a section: the heading can take the focus, and at the mount a request of
 * requestSettle puts the focus on it and announces its message. `targetId`: the element that takes
 * the focus in place of the heading (the notice of a closed drive, R1-16 a11y review). `onNotice`:
 * gets the message of requestSettleWithNotice, for a visible text (a stable function, as a state
 * setter); a form with no onNotice only announces it.
 */
export function useSettleOnMount(
  targetId: string = SECTION_HEADING_ID,
  onNotice?: (message: string) => void,
): void {
  const announce = useAnnounce();
  useEffect(() => {
    const heading = document.getElementById(targetId);
    if (heading !== null) heading.tabIndex = -1;
    const request = takeSettle();
    if (request === undefined) return;
    focusSectionHeading(targetId);
    if (request.message === undefined) return;
    announce(request.message);
    if (request.notice) onNotice?.(request.message);
  }, [announce, targetId, onNotice]);
}
