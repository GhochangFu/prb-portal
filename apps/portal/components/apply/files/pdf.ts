// pdf.js of our own origin (R1-153 part 2, P9). The script loads at the first PDF, not with the
// page. It draws on a canvas: no iframe, no object, no layer with links or scripts, so nothing of
// the PDF runs. The appearance of a signature or a filled field is a part of the picture.
import type { PDFDocumentProxy, PDFWorker } from 'pdfjs-dist';
import { PDFJS_VERSION } from './pdfjs-version';

type PdfJs = typeof import('pdfjs-dist');

/** A canvas with more pixels is empty on some phones. */
const MAX_CANVAS_PIXELS = 16_000_000;
const MAX_IMAGE_PIXELS = 40_000_000;
const BASE = `/pdfjs/${PDFJS_VERSION}/`;

/** The name of the error when pdf.js itself did not load (a new try can help). */
const PDFJS_MISSING = 'PdfJsMissing';

export interface OpenPdf {
  pages: number;
  /** Draws the page (from 1) with the width in CSS pixels. */
  draw: (page: number, canvas: HTMLCanvasElement, cssWidth: number) => Promise<void>;
  close: () => void;
}

let library: Promise<{ pdfjs: PdfJs; worker: PDFWorker }> | undefined;

function loadLibrary(): Promise<{ pdfjs: PdfJs; worker: PDFWorker }> {
  library ??= (async () => {
    // Not a part of the bundle: the file is in public/pdfjs (scripts/copy-pdfjs.mjs).
    const url = `${window.location.origin}${BASE}pdf.min.mjs`;
    const pdfjs = (await import(
      /* webpackIgnore: true */ /* turbopackIgnore: true */ url
    )) as PdfJs;
    pdfjs.GlobalWorkerOptions.workerSrc = `${BASE}pdf.worker.min.mjs`;
    // 1 worker for all PDFs of the page.
    return { pdfjs, worker: pdfjs.PDFWorker.create({ name: 'prb-pdf' }) };
  })().catch(() => {
    // The next PDF tries again.
    library = undefined;
    const missing = new Error('pdf.js did not load');
    missing.name = PDFJS_MISSING;
    throw missing;
  });
  return library;
}

/** Fails when the file is not a PDF that opens with no password. */
export async function openPdf(blob: Blob): Promise<OpenPdf> {
  const { pdfjs, worker } = await loadLibrary();
  const task = pdfjs.getDocument({
    data: new Uint8Array(await blob.arrayBuffer()),
    worker,
    cMapUrl: `${BASE}cmaps/`,
    standardFontDataUrl: `${BASE}standard_fonts/`,
    wasmUrl: `${BASE}wasm/`,
    useWasm: false,
    enableXfa: false,
    maxImageSize: MAX_IMAGE_PIXELS,
    verbosity: pdfjs.VerbosityLevel.ERRORS,
  });
  let file: PDFDocumentProxy;
  try {
    file = await task.promise;
  } catch (error) {
    void task.destroy();
    throw error;
  }
  return {
    pages: file.numPages,
    async draw(page, canvas, cssWidth) {
      const source = await file.getPage(page);
      const natural = source.getViewport({ scale: 1 });
      const wanted = (cssWidth * Math.min(window.devicePixelRatio, 3)) / natural.width;
      const most = Math.sqrt(MAX_CANVAS_PIXELS / (natural.width * natural.height));
      const viewport = source.getViewport({ scale: Math.min(wanted, most) });
      canvas.width = Math.max(1, Math.floor(viewport.width));
      canvas.height = Math.max(1, Math.floor(viewport.height));
      await source.render({ canvas, viewport, annotationMode: pdfjs.AnnotationMode.ENABLE })
        .promise;
      source.cleanup();
    },
    close() {
      void task.destroy();
    },
  };
}
