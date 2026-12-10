'use client';
// The submit button of an action form of the drive configuration (R1-29): the form is sent 1 time
// only. After the first submit the button has aria-disabled="true", and a second submit (a double
// click, the Enter key) is cancelled. The button is not disabled, so it keeps the focus. With no
// JavaScript the button is a plain submit button.
import {
  useEffect,
  useRef,
  useState,
  type MouseEvent,
  type ReactElement,
  type SyntheticEvent,
} from 'react';

export interface SubmitOnce {
  submitted: boolean;
  /** Call it in onSubmit of the form when the form can go: the second call cancels the submit. */
  guard: (event: SyntheticEvent<HTMLFormElement>) => void;
}

/** The guard of 1 form. A page that the browser shows again from its cache can submit again. */
export function useSubmitOnce(): SubmitOnce {
  const sent = useRef(false);
  const [submitted, setSubmitted] = useState(false);
  useEffect(() => {
    const reset = (event: PageTransitionEvent): void => {
      if (!event.persisted) return;
      sent.current = false;
      setSubmitted(false);
    };
    window.addEventListener('pageshow', reset);
    return () => {
      window.removeEventListener('pageshow', reset);
    };
  }, []);
  return {
    submitted,
    guard: (event) => {
      if (sent.current) {
        event.preventDefault();
        return;
      }
      sent.current = true;
      setSubmitted(true);
    },
  };
}

export function SubmitOnceButton({
  label,
  variant,
  submitted,
}: {
  label: string;
  variant: 'primary' | 'secondary' | 'danger';
  submitted: boolean;
}): ReactElement {
  return (
    <button
      type="submit"
      className={`rb-btn rb-btn-${variant}`}
      aria-disabled={submitted ? 'true' : undefined}
      onClick={(event: MouseEvent<HTMLButtonElement>) => {
        // The form guard cancels the submit itself; this click does not start a second one.
        if (submitted) event.preventDefault();
      }}
    >
      {label}
    </button>
  );
}
