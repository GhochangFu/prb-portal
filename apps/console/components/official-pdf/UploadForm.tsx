'use client';
// The upload of the official PDF (R1-131, design §12.1): the browser makes the checksum, gets a signed
// link from the admin group, sends the file to the store and asks for the check. Then it loads the
// page again with a notice. After an error the form can be used again. The form renders only after
// the hydration, so the browser never sends it by itself.
import { ErrorSummary, Icon, formatFileSize } from '@prb/ui';
import {
  useRef,
  useState,
  useSyncExternalStore,
  type ReactElement,
  type SyntheticEvent,
} from 'react';
import { uploadOfficialPdf } from '../../lib/official-pdf.client';
import {
  NO_FILE,
  PDF_TEXT,
  SESSION_ENDED,
  fileProblem,
  officialPdfPath,
  pdfNoticePath,
} from '../../lib/official-pdf-view';
import { endedPath } from '../../lib/session-ended';
import { useFormErrors } from '../sign-in/useFormErrors';

const FIELD = 'pdf-file';

function subscribe(): () => void {
  return () => undefined;
}

export function UploadForm({
  code,
  maxBytes,
}: {
  code: string;
  maxBytes: number;
}): ReactElement | null {
  const hydrated = useSyncExternalStore(
    subscribe,
    () => true,
    () => false,
  );
  const errors = useFormErrors();
  const input = useRef<HTMLInputElement>(null);
  const [progress, setProgress] = useState<string | null>(null);
  const error = errors.errorOf(FIELD);
  const busy = progress !== null;

  const send = async (): Promise<void> => {
    const file = input.current?.files?.[0];
    const problem = file === undefined ? NO_FILE : fileProblem(file, maxBytes);
    if (file === undefined || problem !== null) {
      errors.show([{ field: FIELD, message: problem ?? NO_FILE }]);
      return;
    }
    errors.show([]);
    setProgress(PDF_TEXT.checking);
    const message = await uploadOfficialPdf(code, file, setProgress);
    if (message === null) {
      window.location.assign(pdfNoticePath(code, 'uploaded'));
      return;
    }
    setProgress(null);
    errors.show([{ field: FIELD, message }]);
  };
  const onSubmit = (event: SyntheticEvent<HTMLFormElement>): void => {
    event.preventDefault();
    if (!busy) void send();
  };

  if (!hydrated) return null;
  const describedBy = error === undefined ? `${FIELD}-hint` : `${FIELD}-hint ${FIELD}-error`;
  return (
    <form method="post" noValidate className="rb-form" onSubmit={onSubmit}>
      <ErrorSummary key={errors.attempt} errors={errors.summary} />
      {error === SESSION_ENDED ? (
        <p>
          <a href={endedPath(officialPdfPath(code))}>{PDF_TEXT.signIn}</a>
        </p>
      ) : null}
      <div className={error === undefined ? 'rb-field' : 'rb-field rb-field-error'}>
        <label className="rb-label" htmlFor={FIELD}>
          {PDF_TEXT.fileLabel}
          <span className="rb-req" aria-hidden="true">
            *
          </span>
        </label>
        <p className="rb-hint" id={`${FIELD}-hint`}>
          {PDF_TEXT.fileHint(formatFileSize(maxBytes))}
        </p>
        <input
          ref={input}
          className="rb-input"
          id={FIELD}
          type="file"
          accept="application/pdf,.pdf"
          required
          disabled={busy}
          aria-invalid={error === undefined ? undefined : 'true'}
          aria-describedby={describedBy}
        />
        {error === undefined ? null : (
          <p className="rb-error-msg" id={`${FIELD}-error`}>
            <Icon name="alert" />
            {error}
          </p>
        )}
      </div>
      <p role="status">{progress ?? ''}</p>
      <div className="rb-actions">
        <button
          type="submit"
          className="rb-btn rb-btn-primary"
          aria-disabled={busy ? 'true' : undefined}
        >
          {PDF_TEXT.upload}
        </button>
      </div>
    </form>
  );
}
