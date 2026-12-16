'use client';
// The download link of the application PDF on the page of a submitted application (R1-17 planner
// decision P13). The link has the href of the API route, so it works with no script. With script,
// a click asks the route first with no redirect: an opaque redirect starts the download (the
// answer is an attachment, so the page stays); 404 shows "not ready"; 401 reloads the page (the
// server page then goes to the log-in page); each other answer, or no answer, shows "cannot get
// the form now". The component never holds a signed link (the answer of the fetch is opaque).
// The a11y review: the text of an answer is cleared and set again after 100 ms (as ApplyLive), so
// a screen reader reads the same answer again; the download does not change the text; 1 request
// at a time (as DownloadButton), and the link keeps the focus.
import { Icon, t, type Lang } from '@prb/ui';
import { useEffect, useRef, useState, type MouseEvent, type ReactElement } from 'react';
import { probePdf } from '../../../lib/candidate-api.client';
import { pdfAnswerOf, pdfNoteKey, pdfPath, type PdfAnswer } from './pdfLink';

const NOTE_ID = 'rb-pdf-note';

export function ApplicationPdfLink({
  lang,
  driveCode,
}: {
  lang: Lang;
  driveCode: string;
}): ReactElement {
  const href = pdfPath(driveCode);
  // null: the note; '' for 100 ms before the text of an answer.
  const [answer, setAnswer] = useState<PdfAnswer | '' | null>(null);
  // The link has data-ready after the first effect: the click handler is in place.
  const [ready, setReady] = useState(false);
  const running = useRef(false);
  const timer = useRef<number | undefined>(undefined);
  useEffect(() => {
    setReady(true);
    return () => {
      window.clearTimeout(timer.current);
    };
  }, []);

  const announce = (next: PdfAnswer): void => {
    window.clearTimeout(timer.current);
    setAnswer('');
    timer.current = window.setTimeout(() => {
      setAnswer(next);
    }, 100);
  };

  const onClick = (event: MouseEvent<HTMLAnchorElement>): void => {
    event.preventDefault();
    // A second click during a request does nothing.
    if (running.current) return;
    running.current = true;
    void (async () => {
      try {
        const response = await probePdf(href);
        const next = response === undefined ? 'unavailable' : pdfAnswerOf(response);
        if (next === 'ready') {
          globalThis.location.assign(href);
          return;
        }
        if (next === 'unauthorized') {
          globalThis.location.reload();
          return;
        }
        announce(next);
      } finally {
        running.current = false;
      }
    })();
  };

  return (
    <section className="rb-panel">
      <div className="rb-panel-body">
        <p>
          <a
            className="rb-btn rb-btn-secondary"
            href={href}
            onClick={onClick}
            aria-describedby={NOTE_ID}
            {...(ready ? { 'data-ready': 'true' } : {})}
          >
            <Icon name="download" />
            {t(lang, 'pdf.download')}
          </a>
        </p>
        <p id={NOTE_ID} role="status">
          {answer === '' ? '' : t(lang, pdfNoteKey(answer))}
        </p>
      </div>
    </section>
  );
}
