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
// The card of a complete application on "My applications" (R1-23) has the same link with its own
// text and status (TC-R1-17-64, lead request of 2026-12-16).
import { Icon, t, type Lang } from '@prb/ui';
import { useEffect, useRef, useState, type MouseEvent, type ReactElement } from 'react';
import { probePdf } from '../../../lib/candidate-api.client';
import { pdfAnswerOf, pdfNoteKey, pdfPath, type PdfAnswer } from './pdfLink';

const NOTE_ID = 'rb-pdf-note';

interface PdfLinkState {
  href: string;
  /** null: no answer yet; '' for 100 ms before the text of an answer. */
  answer: PdfAnswer | '' | null;
  /** True after the first effect: the click handler is in place. */
  ready: boolean;
  onClick: (event: MouseEvent<HTMLAnchorElement>) => void;
}

/** The state and the click handler of a link to the PDF route `href`. */
function usePdfLink(href: string): PdfLinkState {
  const [answer, setAnswer] = useState<PdfAnswer | '' | null>(null);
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

  return { href, answer, ready, onClick };
}

export function ApplicationPdfLink({
  lang,
  driveCode,
}: {
  lang: Lang;
  driveCode: string;
}): ReactElement {
  const { href, answer, ready, onClick } = usePdfLink(pdfPath(driveCode));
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

/**
 * The action of the card of a complete application on "My applications": "Download the
 * application <drive name>" with the behaviour of ApplicationPdfLink. The status of the card is
 * empty until an answer (no note on each card); its id holds the drive code, so each card has its
 * own.
 */
export function ApplicationPdfAction({
  lang,
  driveCode,
  href: pdfHref,
  name,
}: {
  lang: Lang;
  driveCode: string;
  /** The href of the action download of the API: the PDF route (no language part). */
  href: string;
  /** The drive name, for the accessible name of the link. */
  name: string;
}): ReactElement {
  const { href, answer, ready, onClick } = usePdfLink(pdfHref);
  const noteId = `rb-app-pdf-${driveCode}`;
  return (
    <div className="rb-card-foot">
      <a
        className="rb-btn rb-btn-primary"
        href={href}
        onClick={onClick}
        aria-describedby={noteId}
        {...(ready ? { 'data-ready': 'true' } : {})}
      >
        <Icon name="download" />
        {t(lang, 'applications.action.download')}
        <span className="rb-sr"> {name}</span>
      </a>
      <p id={noteId} className="rb-small" role="status">
        {answer === '' || answer === null ? '' : t(lang, pdfNoteKey(answer))}
      </p>
    </div>
  );
}
