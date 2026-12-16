// The interface of a PDF renderer (design conflict DC3: a later item can add a renderer service).

export type PdfRenderErrorCode = 'render_timeout' | 'render_failed' | 'renderer_unavailable';

/** The message is the code: it never holds a part of the HTML. */
export class PdfRenderError extends Error {
  readonly code: PdfRenderErrorCode;

  constructor(code: PdfRenderErrorCode) {
    super(code);
    this.name = 'PdfRenderError';
    this.code = code;
  }
}

export interface PdfRenderer {
  /** Prints 1 HTML document to a PDF of A4 pages. Throws PdfRenderError. */
  render(html: string): Promise<Uint8Array>;
  close(): Promise<void>;
}
