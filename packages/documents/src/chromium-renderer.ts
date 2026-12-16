// The PDF renderer with a headless Chromium of playwright-core (lead decision L1): 1 browser for
// the process, a new context for each render with no script and no network, and a route that
// aborts each request that is not a data URL. The renderer writes no file and no log line, and an
// error of the browser never goes out of it: its message can hold a part of the HTML.
import { chromium, type Browser } from 'playwright-core';
import { PdfRenderError, type PdfRenderer } from './renderer.js';

export interface ChromiumRendererOptions {
  /** PDF_CHROMIUM_PATH. Not given: the default Chromium of playwright-core. */
  executablePath?: string | undefined;
  /** The limit of 1 render in ms. Default 30000. */
  timeoutMs?: number | undefined;
  /** Tests only: the launcher. Default chromium.launch of playwright-core. */
  launch?: (options: {
    executablePath?: string;
    headless: true;
    args: string[];
  }) => Promise<Browser>;
}

/** The state of 1 render: the timer sets timedOut and closes the context. */
interface Run {
  timedOut: boolean;
  close: () => Promise<void>;
}

const DEFAULT_TIMEOUT_MS = 30_000;
const ARGS = ['--disable-gpu', '--font-render-hinting=none'];

/** A Playwright TimeoutError (its class is not read: a fake launcher gives plain errors). */
function isTimeout(error: unknown): boolean {
  return error instanceof Error && error.name === 'TimeoutError';
}

export function createChromiumRenderer(options: ChromiumRendererOptions = {}): PdfRenderer {
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const launch = options.launch ?? ((launchOptions) => chromium.launch(launchOptions));
  let starting: Promise<Browser> | undefined;

  function browser(): Promise<Browser> {
    if (starting === undefined) {
      const launchOptions = {
        ...(options.executablePath === undefined ? {} : { executablePath: options.executablePath }),
        headless: true as const,
        args: [...ARGS],
      };
      const started = launch(launchOptions).catch(() => {
        // The next render tries the start again.
        if (starting === started) starting = undefined;
        throw new PdfRenderError('renderer_unavailable');
      });
      starting = started;
    }
    return starting;
  }

  async function connected(): Promise<Browser> {
    const current = await browser();
    if (current.isConnected()) return current;
    if (starting !== undefined && (await starting.catch(() => undefined)) === current) {
      starting = undefined;
    }
    return browser();
  }

  async function print(current: Browser, html: string, run: Run): Promise<Uint8Array> {
    const context = await current.newContext({ javaScriptEnabled: false, offline: true });
    run.close = () => context.close().catch(() => undefined);
    try {
      if (run.timedOut) throw new PdfRenderError('render_timeout');
      await context.route('**/*', (route) =>
        route.request().url().startsWith('data:') ? route.continue() : route.abort(),
      );
      const page = await context.newPage();
      await page.setContent(html, { waitUntil: 'load', timeout: timeoutMs });
      // A tagged PDF (the structure tree, /MarkInfo and /Lang of the html element) with an outline
      // of the headings, for assistive technology (the a11y review of R1-17).
      const pdf = await page.pdf({
        format: 'A4',
        printBackground: true,
        tagged: true,
        outline: true,
      });
      return new Uint8Array(pdf);
    } finally {
      await run.close();
    }
  }

  return {
    async render(html: string): Promise<Uint8Array> {
      const current = await connected();
      const run: Run = { timedOut: false, close: () => Promise.resolve() };
      let timer: NodeJS.Timeout | undefined;
      const timeout = new Promise<never>((_resolve, reject) => {
        timer = setTimeout(() => {
          run.timedOut = true;
          // Closing the context also ends a setContent or a pdf call that waits.
          void run.close();
          reject(new PdfRenderError('render_timeout'));
        }, timeoutMs);
      });
      const work = print(current, html, run);
      try {
        return await Promise.race([work, timeout]);
      } catch (error) {
        if (error instanceof PdfRenderError) throw error;
        // A new error with no cause: the original message is never read.
        throw new PdfRenderError(isTimeout(error) ? 'render_timeout' : 'render_failed');
      } finally {
        clearTimeout(timer);
        // After a timeout the work can end later: its error is not read.
        work.catch(() => undefined);
      }
    },

    async close(): Promise<void> {
      const current = starting;
      starting = undefined;
      if (current === undefined) return;
      const opened = await current.catch(() => undefined);
      await opened?.close().catch(() => undefined);
    },
  };
}
