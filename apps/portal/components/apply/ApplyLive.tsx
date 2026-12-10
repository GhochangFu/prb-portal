'use client';
// The live region of the application page (R1-14 item gate, WCAG 4.1.3): 1 element with
// role="status" that stays mounted while the sections change (it is outside the parts with a React
// key). Its text is set after the change, so a screen reader reads it: "Draft saved at <time>",
// "You saved each step ..." or "Your application changed in another window ...".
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

/** The id of the live region. */
export const LIVE_ID = 'rb-apply-live';

/** The id of the heading of the section (FormSection with the id rb-apply-section). */
export const SECTION_HEADING_ID = 'rb-apply-section-title';

// A request older than this is not used (the page that it was for did not come).
const REQUEST_MS = 15_000;

interface Settle {
  message: string | undefined;
  at: number;
}

let pending: Settle | undefined;

/** Asks the form of the next section to take the focus and to announce the message. */
export function requestSettle(message?: string): void {
  pending = { message, at: Date.now() };
}

function takeSettle(): Settle | undefined {
  const request = pending;
  pending = undefined;
  if (request === undefined || Date.now() - request.at > REQUEST_MS) return undefined;
  return request;
}

const AnnounceContext = createContext<(message: string) => void>(() => undefined);

export function ApplyLive({ children }: { children?: ReactNode }): ReactElement {
  const [text, setText] = useState('');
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
      <p id={LIVE_ID} className="rb-sr" role="status" aria-live="polite">
        {text}
      </p>
      {children}
    </AnnounceContext.Provider>
  );
}

/** Puts the focus on the heading of the section (tabindex -1). */
export function focusSectionHeading(): void {
  const heading = document.getElementById(SECTION_HEADING_ID);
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
 * requestSettle puts the focus on it and announces its message.
 */
export function useSettleOnMount(): void {
  const announce = useAnnounce();
  useEffect(() => {
    const heading = document.getElementById(SECTION_HEADING_ID);
    if (heading !== null) heading.tabIndex = -1;
    const request = takeSettle();
    if (request === undefined) return;
    focusSectionHeading();
    if (request.message !== undefined) announce(request.message);
  }, [announce]);
}
