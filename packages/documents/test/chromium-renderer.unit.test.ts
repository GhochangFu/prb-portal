// The Chromium renderer with a fake launcher: no browser starts (the group `apps` of CI).
import type { Browser } from 'playwright-core';
import { describe, expect, it } from 'vitest';
import { createChromiumRenderer } from '../src/chromium-renderer.js';
import { PdfRenderError } from '../src/renderer.js';

type RouteHandler = (route: FakeRoute) => unknown;

interface FakeRoute {
  request(): { url(): string };
  continue(): Promise<void>;
  abort(): Promise<void>;
}

interface FakeWorld {
  launches: unknown[];
  contexts: { options: unknown; closed: boolean; handlers: RouteHandler[] }[];
  pdfOptions: unknown[];
  browsers: { closed: boolean }[];
  /** The behaviour of the next page calls. */
  setContent: (html: string) => Promise<void>;
  pdf: () => Promise<Buffer>;
  /** The launcher rejects this many more times. */
  launchFailures: number;
}

const PDF_BYTES = Buffer.from('%PDF-1.7\n%%EOF\n', 'latin1');

function fakeWorld(): {
  world: FakeWorld;
  launch: (options: {
    executablePath?: string;
    headless: true;
    args: string[];
  }) => Promise<Browser>;
} {
  const world: FakeWorld = {
    launches: [],
    contexts: [],
    pdfOptions: [],
    browsers: [],
    setContent: () => Promise.resolve(),
    pdf: () => Promise.resolve(PDF_BYTES),
    launchFailures: 0,
  };
  const launch = (options: {
    executablePath?: string;
    headless: true;
    args: string[];
  }): Promise<Browser> => {
    world.launches.push(options);
    if (world.launchFailures > 0) {
      world.launchFailures -= 1;
      return Promise.reject(new Error('spawn /opt/chrome ENOENT'));
    }
    const state = { closed: false };
    world.browsers.push(state);
    const browser = {
      isConnected: () => !state.closed,
      close: () => {
        state.closed = true;
        return Promise.resolve();
      },
      newContext: (contextOptions: unknown) => {
        const context = { options: contextOptions, closed: false, handlers: [] as RouteHandler[] };
        world.contexts.push(context);
        return Promise.resolve({
          route: (_url: unknown, handler: RouteHandler) => {
            context.handlers.push(handler);
            return Promise.resolve();
          },
          newPage: () =>
            Promise.resolve({
              setContent: (html: string) => world.setContent(html),
              pdf: (pdfOptions: unknown) => {
                world.pdfOptions.push(pdfOptions);
                return world.pdf();
              },
            }),
          close: () => {
            context.closed = true;
            return Promise.resolve();
          },
        });
      },
    };
    return Promise.resolve(browser as unknown as Browser);
  };
  return { world, launch };
}

function fakeRoute(url: string, calls: string[]): FakeRoute {
  return {
    request: () => ({ url: () => url }),
    continue: () => {
      calls.push(`continue ${url}`);
      return Promise.resolve();
    },
    abort: () => {
      calls.push(`abort ${url}`);
      return Promise.resolve();
    },
  };
}

describe('createChromiumRenderer', () => {
  it('TC-R1-17-21 the renderer uses 1 browser and a new context for each render', async () => {
    const { world, launch } = fakeWorld();
    const renderer = createChromiumRenderer({ executablePath: '/opt/chrome/chrome', launch });
    const [first, second] = await Promise.all([
      renderer.render('<p>1</p>'),
      renderer.render('<p>2</p>'),
    ]);
    const third = await renderer.render('<p>3</p>');
    for (const pdf of [first, second, third]) {
      expect(Buffer.from(pdf).equals(PDF_BYTES)).toBe(true);
    }
    expect(world.launches).toEqual([
      {
        executablePath: '/opt/chrome/chrome',
        headless: true,
        args: ['--disable-gpu', '--font-render-hinting=none'],
      },
    ]);
    expect(world.contexts.map((context) => context.options)).toEqual([
      { javaScriptEnabled: false, offline: true },
      { javaScriptEnabled: false, offline: true },
      { javaScriptEnabled: false, offline: true },
    ]);
    // A tagged PDF with an outline (the a11y review of R1-17): the structure tree and /Lang.
    const options = { format: 'A4', printBackground: true, tagged: true, outline: true };
    expect(world.pdfOptions).toEqual([options, options, options]);
    expect(world.contexts.every((context) => context.closed)).toBe(true);
    await renderer.close();
    expect(world.browsers.map((browser) => browser.closed)).toEqual([true]);
  });

  it('TC-R1-17-21 the renderer starts with no executable path when none is given', async () => {
    const { world, launch } = fakeWorld();
    const renderer = createChromiumRenderer({ launch });
    await renderer.render('<p>1</p>');
    expect(world.launches).toEqual([
      { headless: true, args: ['--disable-gpu', '--font-render-hinting=none'] },
    ]);
    await renderer.close();
    // A second close does nothing.
    await renderer.close();
  });

  it('TC-R1-17-22 the route aborts each request that is not a data URL', async () => {
    const { world, launch } = fakeWorld();
    const renderer = createChromiumRenderer({ launch });
    await renderer.render('<p>1</p>');
    const handler = world.contexts[0]?.handlers[0];
    expect(handler).toBeDefined();
    const calls: string[] = [];
    for (const url of [
      'http://127.0.0.1:9/a.png',
      'https://x.example/a.css',
      'file:///etc/passwd',
      'data:image/jpeg;base64,AAAA',
    ]) {
      await handler?.(fakeRoute(url, calls));
    }
    expect(calls).toEqual([
      'abort http://127.0.0.1:9/a.png',
      'abort https://x.example/a.css',
      'abort file:///etc/passwd',
      'continue data:image/jpeg;base64,AAAA',
    ]);
    await renderer.close();
  });

  it('TC-R1-17-21 a slow render gives render_timeout and closes its context', async () => {
    const { world, launch } = fakeWorld();
    const renderer = createChromiumRenderer({ launch, timeoutMs: 50 });
    world.setContent = () => new Promise<void>(() => undefined);
    const error: unknown = await renderer.render('<p>slow</p>').catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(PdfRenderError);
    expect((error as PdfRenderError).code).toBe('render_timeout');
    expect(world.contexts[0]?.closed).toBe(true);

    world.setContent = () => Promise.resolve();
    await expect(renderer.render('<p>fast</p>')).resolves.toBeInstanceOf(Uint8Array);
    expect(world.launches).toHaveLength(1);
    await renderer.close();
  });

  it('TC-R1-17-21 a Playwright TimeoutError gives render_timeout', async () => {
    const { world, launch } = fakeWorld();
    const renderer = createChromiumRenderer({ launch });
    world.setContent = () => {
      const timeout = new Error('Timeout 30000ms exceeded. <p>ANANYA</p>');
      timeout.name = 'TimeoutError';
      return Promise.reject(timeout);
    };
    const error: unknown = await renderer.render('<p>x</p>').catch((caught: unknown) => caught);
    expect((error as PdfRenderError).code).toBe('render_timeout');
    expect(String(error)).not.toContain('ANANYA');
    expect(world.contexts[0]?.closed).toBe(true);
    await renderer.close();
  });

  it('TC-R1-17-56 an error of the browser gives render_failed with no text of it', async () => {
    const { world, launch } = fakeWorld();
    const renderer = createChromiumRenderer({ launch });
    world.pdf = () => Promise.reject(new Error('<html>ANANYA documents/drive_a/x</html>'));
    const error: unknown = await renderer.render('<p>x</p>').catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(PdfRenderError);
    const renderError = error as PdfRenderError;
    expect(renderError.code).toBe('render_failed');
    expect(renderError.message).toBe('render_failed');
    expect(renderError.cause).toBeUndefined();
    for (const text of [String(renderError), renderError.stack ?? '']) {
      expect(text).not.toContain('ANANYA');
      // The stack names the source folder packages/documents/: check the key of the message.
      expect(text).not.toContain('documents/drive_a');
    }
    expect(world.contexts[0]?.closed).toBe(true);
    await renderer.close();
  });

  it('TC-R1-17-21 a browser that does not start gives renderer_unavailable', async () => {
    const { world, launch } = fakeWorld();
    world.launchFailures = 2;
    const renderer = createChromiumRenderer({ launch });
    for (let attempt = 0; attempt < 2; attempt += 1) {
      const error: unknown = await renderer.render('<p>x</p>').catch((caught: unknown) => caught);
      expect(error).toBeInstanceOf(PdfRenderError);
      expect((error as PdfRenderError).code).toBe('renderer_unavailable');
      expect((error as PdfRenderError).cause).toBeUndefined();
      expect(String(error)).not.toContain('ENOENT');
    }
    await expect(renderer.render('<p>x</p>')).resolves.toBeInstanceOf(Uint8Array);
    expect(world.launches).toHaveLength(3);

    await renderer.close();
    expect(world.browsers[0]?.closed).toBe(true);
    await expect(renderer.render('<p>y</p>')).resolves.toBeInstanceOf(Uint8Array);
    expect(world.launches).toHaveLength(4);
    await renderer.close();
  });

  it('TC-R1-17-21 a browser that is not connected is started again', async () => {
    const { world, launch } = fakeWorld();
    const renderer = createChromiumRenderer({ launch });
    await renderer.render('<p>1</p>');
    const first = world.browsers[0];
    if (first !== undefined) first.closed = true;
    await renderer.render('<p>2</p>');
    expect(world.launches).toHaveLength(2);
    await renderer.close();
    expect(world.browsers.map((browser) => browser.closed)).toEqual([true, true]);
  });
});
