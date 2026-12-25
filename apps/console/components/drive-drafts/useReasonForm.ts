'use client';
// The state of a form of a draft with a reason (R1-108: the accept and the send), in the pattern of
// SeatMatrixForm: a plain POST that works with no JavaScript. With JavaScript the form first checks
// what the act route checks: the ErrorSummary takes the focus and the typed values stay. The form
// is sent 1 time only.
import { useEffect, useState, type SyntheticEvent } from 'react';
import { DRAFT_TEXT } from '../../lib/draft-messages';
import { oneLine } from '../../lib/draft-view';
import { reasonError } from '../../lib/drive-view';
import { useSubmitOnce } from '../drives/SubmitOnceButton';

export interface ReasonFormError {
  /** The ID of the input or of the heading. */
  field: string;
  message: string;
}

export function useReasonForm(
  reasonField: string,
  /** true: the act route sent the form back, because it had no reason. */
  reasonMissing: boolean,
  /** The other checks of the form, for the button that sends it. */
  check: (data: FormData) => ReasonFormError[] = () => [],
): {
  /** The key of the ErrorSummary. */
  attempt: number;
  errors: readonly ReasonFormError[];
  errorOf: (field: string) => string | undefined;
  submitted: boolean;
  onSubmit: (event: SyntheticEvent<HTMLFormElement>) => void;
} {
  const once = useSubmitOnce();
  const [shown, setShown] = useState<{ attempt: number; errors: readonly ReasonFormError[] }>({
    attempt: 0,
    errors: reasonMissing
      ? [{ field: reasonField, message: DRAFT_TEXT.reasonErrors.reason_required }]
      : [],
  });

  useEffect(() => {
    if (shown.attempt === 0 || document.title.startsWith(DRAFT_TEXT.errorPrefix)) return;
    document.title = `${DRAFT_TEXT.errorPrefix}${document.title}`;
  }, [shown]);

  return {
    ...shown,
    errorOf: (field) => shown.errors.find((error) => error.field === field)?.message,
    submitted: once.submitted,
    onSubmit: (event) => {
      const data = new FormData(event.currentTarget);
      const { submitter } = event.nativeEvent as SubmitEvent;
      if (submitter instanceof HTMLButtonElement) data.append(submitter.name, submitter.value);
      const reason = data.get('reason');
      const code = reasonError(oneLine(typeof reason === 'string' ? reason : ''));
      const errors = [
        ...check(data),
        ...(code === null ? [] : [{ field: reasonField, message: DRAFT_TEXT.reasonErrors[code] }]),
      ];
      if (errors.length > 0) {
        event.preventDefault();
        setShown(({ attempt }) => ({ attempt: attempt + 1, errors }));
        return;
      }
      once.guard(event);
    },
  };
}
