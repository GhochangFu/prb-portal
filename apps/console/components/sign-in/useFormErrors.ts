'use client';
// The error state of 1 sign-in form: the errors of the ErrorSummary, the error under each field,
// the busy state, and the guard against a second submit while a call runs. After an error the
// ErrorSummary mounts again (a new key), so it takes the focus also when the number of errors is
// the same; the title starts with "Error: ".
import { useEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';

export interface ShownError {
  field: string; // the id of the field that the link of the ErrorSummary focuses
  message: string;
}

export interface FormErrors {
  summary: readonly ShownError[];
  /** The key of the ErrorSummary: a new value for each shown error. */
  attempt: number;
  busy: boolean;
  /** The error text under the field with the id, or undefined. */
  errorOf(field: string): string | undefined;
  /** Shows the errors. `marked` are the fields that get the error text (default: all). */
  show(errors: readonly ShownError[], marked?: readonly string[]): void;
  clear(): void;
  /** Runs the call once: a submit while a call runs does nothing. */
  run(work: () => Promise<void>): void;
  setBusy(busy: boolean): void;
}

const ERROR_PREFIX = 'Error: ';

export function useFormErrors(): FormErrors {
  const [summary, setSummary] = useState<readonly ShownError[]>([]);
  const [fields, setFields] = useState<Readonly<Record<string, string>>>({});
  const [attempt, setAttempt] = useState(0);
  const [busy, setBusyState] = useState(false);
  const running = useRef(false);

  useEffect(() => {
    const apply = (): void => {
      const plain = document.title.startsWith(ERROR_PREFIX)
        ? document.title.slice(ERROR_PREFIX.length)
        : document.title;
      const wanted = summary.length > 0 ? `${ERROR_PREFIX}${plain}` : plain;
      if (document.title !== wanted) document.title = wanted;
    };
    apply();
    if (summary.length === 0) return undefined;
    // React can write the metadata title into <title> again after this effect (a slow device:
    // the metadata comes later). While the errors show, the prefix goes back on each such change.
    // apply() changes the title only when the prefix is missing, so it does not call itself again.
    const observer = new MutationObserver(apply);
    observer.observe(document.head, { subtree: true, childList: true, characterData: true });
    return () => {
      observer.disconnect();
    };
  }, [summary]);

  const setBusy = (value: boolean): void => {
    running.current = value;
    setBusyState(value);
  };

  return {
    summary,
    attempt,
    busy,
    errorOf: (field) => fields[field],
    show(errors, marked) {
      const next: Record<string, string> = {};
      for (const error of errors) {
        if (marked === undefined || marked.includes(error.field)) {
          next[error.field] ??= error.message;
        }
      }
      setFields(next);
      setSummary(errors);
      setAttempt((value) => value + 1);
    },
    clear() {
      flushSync(() => {
        setFields({});
        setSummary([]);
      });
    },
    run(work) {
      if (running.current) return;
      setBusy(true);
      void work().catch(() => {
        setBusy(false);
      });
    },
    setBusy,
  };
}

/** Empties the inputs of the form with these names (a password or a code is never kept). */
export function emptyFields(form: HTMLFormElement | null, names: readonly string[]): void {
  if (form === null) return;
  for (const name of names) {
    const input = form.elements.namedItem(name);
    if (input instanceof HTMLInputElement) input.value = '';
  }
}

/** The text of a field of the form ('' when it has none). */
export function fieldText(data: FormData, name: string): string {
  const value = data.get(name);
  return typeof value === 'string' ? value : '';
}
