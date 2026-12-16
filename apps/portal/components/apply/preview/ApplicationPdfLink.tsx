'use client';
// The download link of the application PDF on the page of a submitted application (R1-17 planner
// decision P13). The link has the href of the API route, so it works with no script. With script,
// a click asks the route first with no redirect: an opaque redirect starts the download (the
// answer is an attachment, so the page stays); 404 shows "not ready"; 401 reloads the page (the
// server page then goes to the log-in page); each other answer, or no answer, shows "cannot get
// the form now". The component never holds a signed link (the answer of the fetch is opaque).
import { t, type Lang } from '@prb/ui';
import { useEffect, useState, type MouseEvent, type ReactElement } from 'react';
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
  const [answer, setAnswer] = useState<PdfAnswer | null>(null);
  // The link has data-ready after the first effect: the click handler is in place.
  const [ready, setReady] = useState(false);
  useEffect(() => {
    setReady(true);
  }, []);

  const onClick = (event: MouseEvent<HTMLAnchorElement>): void => {
    event.preventDefault();
    void (async () => {
      const response = await probePdf(href);
      const next = response === undefined ? 'unavailable' : pdfAnswerOf(response);
      if (next === 'ready') {
        setAnswer(null);
        globalThis.location.assign(href);
        return;
      }
      if (next === 'unauthorized') {
        globalThis.location.reload();
        return;
      }
      setAnswer(next);
    })();
  };

  return (
    <section className="rb-panel">
      <div className="rb-panel-body">
        <p>
          <a
            href={href}
            onClick={onClick}
            aria-describedby={NOTE_ID}
            {...(ready ? { 'data-ready': 'true' } : {})}
          >
            {t(lang, 'pdf.download')}
          </a>
        </p>
        <p id={NOTE_ID} role="status">
          {t(lang, pdfNoteKey(answer))}
        </p>
      </div>
    </section>
  );
}
