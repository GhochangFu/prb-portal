'use client';
// The draft PDF before the final submit (R1-153 part 3): make it, open it, tick it. The way out
// (`fallbackAllowed` of the server): no PDF can be made, so the candidate confirms the answers on the
// page. The state is in useDraftPdf.
import { detailsSectionOf, type DraftView } from '@prb/application/form';
import { Icon, t, type Lang } from '@prb/ui';
import type { ReactElement } from 'react';
import { FileWindow } from '../files/FileWindow';
import { DRAFT_ID } from './notice';
import type { DraftPdf } from './useDraftPdf';

export interface DraftPdfBoxProps {
  lang: Lang;
  view: DraftView;
  pdf: DraftPdf;
  error: string | undefined;
  /** The step sends a request. */
  busy: boolean;
  onAsk: () => void;
}

export function DraftPdfBox(props: DraftPdfBoxProps): ReactElement {
  const { lang, view, pdf, error, busy, onAsk } = props;
  const { draft } = pdf;
  const title = t(lang, 'preview.draft.title');
  const errorId = `${DRAFT_ID}-error`;
  const made = draft?.state === 'made';
  const off = busy || pdf.busy;
  const wayOut = draft !== undefined && !made && (draft.fallbackAllowed || pdf.ticked);
  const button = (label: string, kind: string, run: () => void): ReactElement => (
    <button
      type="button"
      className={`rb-btn rb-btn-${kind}`}
      aria-disabled={off ? 'true' : undefined}
      onClick={() => {
        if (!off) run();
      }}
    >
      {label}
    </button>
  );
  let status = '';
  if (pdf.noLoad) status = t(lang, 'preview.draft.noLoad');
  else if (draft?.state === 'failed') status = t(lang, 'preview.draft.failed');
  else if (draft?.state === 'requested') {
    status = t(lang, pdf.slow ? 'preview.draft.slow' : 'preview.draft.waiting');
  } else if (pdf.old) status = t(lang, 'preview.draft.changed');

  return (
    <div
      id={DRAFT_ID}
      className="rb-draftpdf"
      role="group"
      aria-labelledby={`${DRAFT_ID}-title`}
      aria-describedby={error === undefined ? undefined : errorId}
      tabIndex={-1}
    >
      <h3 id={`${DRAFT_ID}-title`}>
        {title}
        <span className="rb-req" aria-hidden="true">
          *
        </span>
      </h3>
      <p className="rb-hint">{t(lang, 'preview.draft.lead')}</p>
      {detailsSectionOf(view) === null ? null : (
        <p className="rb-hint">{t(lang, 'preview.draft.details')}</p>
      )}
      {error === undefined ? null : (
        <p className="rb-error-msg" id={errorId}>
          <Icon name="alert" />
          {error}
        </p>
      )}
      <p role="status" className="rb-draftpdf-status">
        {status}
      </p>
      <div className="rb-draftpdf-actions">
        {draft === undefined ? button(t(lang, 'preview.draft.make'), 'secondary', onAsk) : null}
        {draft?.state === 'failed' ? button(t(lang, 'upload.tryAgain'), 'secondary', onAsk) : null}
        {made ? (
          <>
            {button(t(lang, 'preview.draft.open'), 'secondary', pdf.open)}
            {button(t(lang, 'upload.docs.download'), 'tertiary', pdf.download)}
          </>
        ) : null}
      </div>
      {wayOut ? <p>{t(lang, 'preview.draft.fallback')}</p> : null}
      {made || wayOut ? (
        <div className="rb-choices">
          <label className="rb-choice">
            <input
              type="checkbox"
              checked={pdf.ticked}
              disabled={made && !draft.opened}
              aria-invalid={error === undefined ? undefined : 'true'}
              onChange={(event) => {
                if (!off) pdf.tick(event.currentTarget.checked);
              }}
            />
            <span>{t(lang, made ? 'preview.draft.agree' : 'preview.draft.agreePage')}</span>
          </label>
        </div>
      ) : null}
      {pdf.file === undefined ? null : (
        <FileWindow
          lang={lang}
          title={title}
          fileName="application-draft.pdf"
          file={pdf.file}
          onRetry={pdf.open}
          onClose={pdf.close}
        />
      )}
    </div>
  );
}
