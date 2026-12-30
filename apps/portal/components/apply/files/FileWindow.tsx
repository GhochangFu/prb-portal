'use client';
// The larger view of a file (R1-153 part 2): a native dialog as RulesWindow, with zoom, the pages of
// a PDF, "Download" and "Close". The browser keeps the focus in the window and gives it back to the
// button of the row. The file comes from the memory of the page: the window loads nothing.
import { formatNumber, Icon, t, type Lang } from '@prb/ui';
import {
  useEffect,
  useId,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactElement,
  type ReactNode,
} from 'react';
import { FilePicture, useBlobUrl } from './FilePicture';
import type { LoadedFile } from './memory';

const BAD = { again: { status: 'failed' }, none: { status: 'unreadable' } } as const;
const ZOOMS = [1, 1.5, 2, 3] as const;

export interface FileWindowProps {
  lang: Lang;
  title: string;
  /** The name of the downloaded file. */
  fileName: string;
  /** undefined: the file loads. */
  file: LoadedFile | undefined;
  onRetry: () => void;
  onClose: () => void;
}

/** The width of the stage, also after a turn of the phone. */
function useStageWidth(): [(node: HTMLDivElement | null) => void, number] {
  const [stage, setStage] = useState<HTMLDivElement | null>(null);
  const [width, setWidth] = useState(0);
  useEffect(() => {
    if (stage === null) return;
    const read = (): void => {
      setWidth(Math.max(stage.clientWidth - 16, 200));
    };
    read();
    window.addEventListener('resize', read);
    return () => {
      window.removeEventListener('resize', read);
    };
  }, [stage]);
  return [setStage, width];
}

export function FileWindow(props: FileWindowProps): ReactElement {
  const { lang, title, fileName, onRetry, onClose } = props;
  const dialogRef = useRef<HTMLDialogElement>(null);
  const closed = useRef(false);
  const titleId = useId();
  const [stageRef, stageWidth] = useStageWidth();
  const [zoom, setZoom] = useState(0);
  const [page, setPage] = useState(1);
  const [pages, setPages] = useState(1);
  const [error, setError] = useState<'again' | 'none' | undefined>(undefined);
  const file: LoadedFile | undefined = error === undefined ? props.file : BAD[error];
  const url = useBlobUrl(props.file?.status === 'ready' ? props.file.blob : undefined);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (dialog === null) return;
    if (!dialog.open) dialog.showModal();
    return () => {
      if (dialog.open) dialog.close();
    };
  }, []);

  // The dialog closes first: the browser gives the focus back to the button that opened it.
  const close = (): void => {
    if (closed.current) return;
    closed.current = true;
    const dialog = dialogRef.current;
    if (dialog?.open === true) dialog.close();
    onClose();
  };

  // Tab after the last control and Shift+Tab before the first one stay in the window.
  const onKeyDown = (event: KeyboardEvent<HTMLDialogElement>): void => {
    if (event.key !== 'Tab') return;
    const controls = Array.from(
      dialogRef.current?.querySelectorAll<HTMLElement>('button, a[href], [tabindex="0"]') ?? [],
    );
    const first = controls[0];
    const last = controls[controls.length - 1];
    const active = document.activeElement;
    if (first === undefined || last === undefined) return;
    if (event.shiftKey ? active === first : active === last) {
      event.preventDefault();
      (event.shiftKey ? last : first).focus();
    }
  };

  const pageText = t(lang, 'upload.preview.page', {
    page: formatNumber(page, lang),
    pages: formatNumber(pages, lang),
  });
  // aria-disabled, not disabled: the button keeps the focus at the last page and the last zoom.
  const control = (name: string, content: ReactNode, off: boolean, run: () => void) => (
    <button
      type="button"
      className="rb-btn rb-btn-secondary rb-btn-sm"
      aria-label={name}
      aria-disabled={off}
      onClick={() => {
        if (!off) run();
      }}
    >
      {content}
    </button>
  );

  let body: ReactNode;
  if (file === undefined) body = <p>{t(lang, 'upload.preview.loading')}</p>;
  else if (file.status === 'unreadable') body = <p>{t(lang, 'upload.preview.none')}</p>;
  else if (file.status === 'failed') {
    body = (
      <>
        <p>{t(lang, 'upload.preview.failed')}</p>
        <button
          type="button"
          className="rb-btn rb-btn-secondary rb-btn-sm"
          onClick={() => {
            setError(undefined);
            onRetry();
          }}
        >
          {t(lang, 'upload.tryAgain')}
        </button>
      </>
    );
  } else if (stageWidth > 0) {
    body = (
      <FilePicture
        file={file}
        page={page}
        width={Math.round(stageWidth * (ZOOMS[zoom] ?? 1))}
        label={file.kind === 'pdf' ? `${title}. ${pageText}` : title}
        onPages={setPages}
        onError={(again) => {
          setError(again ? 'again' : 'none');
        }}
      />
    );
  }

  return (
    <dialog
      ref={dialogRef}
      className="rb-modal rb-filewin"
      aria-labelledby={titleId}
      onKeyDown={onKeyDown}
      onCancel={(event) => {
        event.preventDefault();
        close();
      }}
      onClose={() => {
        // As RulesWindow: in StrictMode the dialog is open again before this event runs.
        if (dialogRef.current?.open === true) return;
        close();
      }}
    >
      <div className="rb-modal-head">
        <h2 id={titleId}>{title}</h2>
        <button
          type="button"
          className="rb-modal-close"
          aria-label={t(lang, 'modal.close')}
          onClick={close}
        >
          <Icon name="close" />
        </button>
      </div>
      <div className="rb-filewin-bar">
        {file?.status === 'ready' ? (
          <>
            {control(t(lang, 'upload.crop.zoomOut'), '−', zoom === 0, () => {
              setZoom(zoom - 1);
            })}
            {control(t(lang, 'upload.crop.zoomIn'), '+', zoom === ZOOMS.length - 1, () => {
              setZoom(zoom + 1);
            })}
            {file.kind === 'pdf' && pages > 1 ? (
              <>
                {control(t(lang, 'upload.preview.previous'), '‹', page === 1, () => {
                  setPage(page - 1);
                })}
                <span role="status">{pageText}</span>
                {control(t(lang, 'upload.preview.next'), '›', page === pages, () => {
                  setPage(page + 1);
                })}
              </>
            ) : null}
          </>
        ) : null}
        {url === undefined ? null : (
          <a className="rb-btn rb-btn-tertiary rb-btn-sm" href={url} download={fileName}>
            <Icon name="download" />
            {t(lang, 'upload.docs.download')}
          </a>
        )}
      </div>
      <div
        ref={stageRef}
        className="rb-filewin-stage"
        role="region"
        aria-labelledby={titleId}
        tabIndex={0}
      >
        {body}
      </div>
    </dialog>
  );
}
