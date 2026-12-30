'use client';
// The small picture of an uploaded document (R1-153 part 2). It loads when the row comes on the
// screen: 1 short link and 1 load for each file, 2 at a time (memory.ts), or no load for a file that
// the candidate chose on this page (`local`). A press opens the larger view. A failure shows a text
// and changes nothing else: "Download", the upload, the save and the submit do not wait for it.
import { Icon, t, type Lang } from '@prb/ui';
import { useCallback, useEffect, useRef, useState, type ReactElement } from 'react';
import { useFileMemory } from './FileMemory';
import { FilePicture } from './FilePicture';
import { FileWindow } from './FileWindow';
import { fetchFile, readFile } from './load';
import { fileKeyOf, type LoadedFile } from './memory';

const THUMB_WIDTH = 64;

export interface DocumentPreviewProps {
  lang: Lang;
  driveCode: string;
  slot: string;
  title: string;
  /** The name of the file for a download from the larger view. */
  fileName: string;
  checkedAt: string | null;
  maxBytes: number;
  /** The file of the browser after an upload of this page. */
  local?: Blob | undefined;
}

function Preview(props: DocumentPreviewProps): ReactElement {
  const { lang, driveCode, slot, title, fileName, checkedAt, maxBytes, local } = props;
  const memory = useFileMemory();
  const box = useRef<HTMLDivElement>(null);
  const live = useRef(true);
  const [file, setFile] = useState<LoadedFile | undefined>(undefined);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    live.current = true;
    return () => {
      live.current = false;
    };
  }, []);

  const load = useCallback(() => {
    setFile(undefined);
    void (
      local === undefined
        ? memory.get(fileKeyOf(driveCode, slot, checkedAt), () =>
            fetchFile(driveCode, slot, maxBytes),
          )
        : readFile(local)
    ).then(
      (next) => {
        if (live.current) setFile(next);
      },
      () => {
        if (live.current) setFile({ status: 'failed' });
      },
    );
  }, [memory, driveCode, slot, checkedAt, maxBytes, local]);

  useEffect(() => {
    // An old browser with no observer: the file loads at a press.
    if (box.current === null || !('IntersectionObserver' in window)) return;
    const observer = new IntersectionObserver((entries) => {
      if (!entries.some((entry) => entry.isIntersecting)) return;
      observer.disconnect();
      load();
    });
    observer.observe(box.current);
    return () => {
      observer.disconnect();
    };
  }, [load]);

  const bad = file !== undefined && file.status !== 'ready' && !open;
  return (
    <div ref={box} className="rb-docthumb" tabIndex={-1} data-slot={slot}>
      {bad ? (
        <>
          <p className="rb-docthumb-none">
            {t(lang, file.status === 'failed' ? 'upload.preview.failed' : 'upload.preview.none')}
          </p>
          {file.status === 'failed' ? (
            <button
              type="button"
              className="rb-btn rb-btn-tertiary rb-btn-sm"
              aria-label={t(lang, 'upload.tryAgainNamed', { title })}
              onClick={load}
            >
              {t(lang, 'upload.tryAgain')}
            </button>
          ) : null}
        </>
      ) : (
        <button
          type="button"
          className="rb-docthumb-open"
          aria-label={t(lang, 'upload.preview.open', { title })}
          onClick={() => {
            if (file === undefined) load();
            setOpen(true);
          }}
        >
          {file?.status === 'ready' ? (
            <FilePicture
              file={file}
              page={1}
              width={THUMB_WIDTH}
              label=""
              onError={(again) => {
                setFile({ status: again ? 'failed' : 'unreadable' });
              }}
            />
          ) : (
            <Icon name="file" />
          )}
        </button>
      )}
      {open ? (
        <FileWindow
          lang={lang}
          title={title}
          fileName={fileName}
          file={file}
          onRetry={load}
          onClose={() => {
            setOpen(false);
            // The button goes when there is no preview: the row keeps the focus.
            if (file !== undefined && file.status !== 'ready') box.current?.focus();
          }}
        />
      ) : null}
    </div>
  );
}

// A number for each file of the browser.
const numbers = new WeakMap<Blob, number>();
let last = 0;

function numberOf(blob: Blob | undefined): number {
  if (blob === undefined) return 0;
  const known = numbers.get(blob);
  if (known !== undefined) return known;
  last += 1;
  numbers.set(blob, last);
  return last;
}

/** The state goes with the file: a new file of the slot mounts a new picture. */
export function DocumentPreview(props: DocumentPreviewProps): ReactElement {
  return <Preview key={`${props.checkedAt ?? ''}:${String(numberOf(props.local))}`} {...props} />;
}
