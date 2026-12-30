'use client';
// The picture of a loaded file (R1-153 part 2): an img of a blob: address for a JPEG, a canvas of
// pdf.js for a page of a PDF. Each draw makes a new canvas and shows it when it is ready, so the old
// page stays until then and no canvas has 2 draws at the same time.
import { useEffect, useRef, useState, type ReactElement } from 'react';
import type { LoadedFile } from './memory';
import { openPdf, type OpenPdf } from './pdf';

export type ReadyFile = Extract<LoadedFile, { status: 'ready' }>;

export interface FilePictureProps {
  file: ReadyFile;
  /** The page of a PDF, from 1. */
  page: number;
  /** The width in CSS pixels. */
  width: number;
  /** '' when the text next to it says the same. */
  label: string;
  onPages?: ((pages: number) => void) | undefined;
  /** The browser cannot show the file. `again`: a new try can help. */
  onError: (again: boolean) => void;
}

/** The blob: address of the file while the part shows. */
export function useBlobUrl(blob: Blob | undefined): string | undefined {
  const [url, setUrl] = useState<string | undefined>(undefined);
  useEffect(() => {
    if (blob === undefined) return;
    const next = URL.createObjectURL(blob);
    setUrl(next);
    return () => {
      URL.revokeObjectURL(next);
      setUrl(undefined);
    };
  }, [blob]);
  return url;
}

function JpegPicture({ file, width, label, onError }: FilePictureProps): ReactElement | null {
  const url = useBlobUrl(file.blob);
  if (url === undefined) return null;
  return (
    <img
      src={url}
      alt={label}
      width={width}
      decoding="async"
      data-ready=""
      onError={() => {
        onError(false);
      }}
    />
  );
}

function PdfPicture(props: FilePictureProps): ReactElement {
  const { file, page, width, label } = props;
  const box = useRef<HTMLSpanElement>(null);
  const [pdf, setPdf] = useState<OpenPdf | undefined>(undefined);
  // The latest functions of the host: a new function draws nothing again.
  const host = useRef(props);
  useEffect(() => {
    host.current = props;
  });
  useEffect(() => {
    let live = true;
    let opened: OpenPdf | undefined;
    openPdf(file.blob).then(
      (next) => {
        opened = next;
        if (!live) {
          next.close();
          return;
        }
        host.current.onPages?.(next.pages);
        setPdf(next);
      },
      (error: unknown) => {
        if (live) host.current.onError(error instanceof Error && error.name === 'PdfJsMissing');
      },
    );
    return () => {
      live = false;
      opened?.close();
      setPdf(undefined);
    };
  }, [file]);
  useEffect(() => {
    if (pdf === undefined) return;
    let live = true;
    const canvas = document.createElement('canvas');
    pdf.draw(page, canvas, width).then(
      () => {
        if (!live) return;
        if (label === '') canvas.setAttribute('aria-hidden', 'true');
        else {
          canvas.setAttribute('role', 'img');
          canvas.setAttribute('aria-label', label);
        }
        // A property of the style object: the CSP permits it.
        canvas.style.width = `${String(width)}px`;
        canvas.dataset.ready = '';
        box.current?.replaceChildren(canvas);
      },
      () => {
        if (live) host.current.onError(false);
      },
    );
    return () => {
      live = false;
    };
  }, [pdf, page, width, label]);
  return <span ref={box} className="rb-pdfpage" />;
}

export function FilePicture(props: FilePictureProps): ReactElement | null {
  return props.file.kind === 'pdf' ? <PdfPicture {...props} /> : <JpegPicture {...props} />;
}
