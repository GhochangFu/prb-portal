// @vitest-environment jsdom
// R1-153 part 2: the preview of an uploaded document. The memory of the page loads each file 1 time
// with 1 short link and at most 2 loads at a time; the picture after an upload comes from the file
// of the browser; a failure never takes "Download" away. pdf.js is a mock here (the browser tests
// run it).
import { J } from '@prb/files/test-support';
import type { DraftView } from '@prb/application/form';
import { act, cleanup, fireEvent, render, waitFor } from '@testing-library/react';
import { createElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import portal from '../package.json' with { type: 'json' };
import { certificateView } from './certificates-view.js';

const router = vi.hoisted(() => ({ refresh: vi.fn(), push: vi.fn(), replace: vi.fn() }));
vi.mock('next/navigation', () => ({ useRouter: () => router }));
vi.mock('../lib/candidate-api.client.js', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  requestUploadLink: vi.fn(),
  confirmUpload: vi.fn(),
  loadFileLink: vi.fn(),
}));
vi.mock('../components/apply/upload/put.js', () => ({ putFile: vi.fn() }));
vi.mock('../components/apply/files/pdf.js', () => ({ openPdf: vi.fn() }));

const client = await import('../lib/candidate-api.client.js');
const put = await import('../components/apply/upload/put.js');
const { openPdf } = await import('../components/apply/files/pdf.js');
const { createFileMemory, fileKeyOf } = await import('../components/apply/files/memory.js');
const { fetchFile, readFile, MAX_PICTURE_PIXELS } =
  await import('../components/apply/files/load.js');
const { ApplyLive } = await import('../components/apply/ApplyLive.js');
const { DocumentTable } = await import('../components/apply/upload/DocumentTable.js');

const loadFileLink = vi.mocked(client.loadFileLink);
const JPEG = J(60, 40, 110_000) as Uint8Array<ArrayBuffer>;
const jpegBlob = () => new Blob([JPEG], { type: 'image/jpeg' });
const SLOT = 'document.madhyamik';
const CHECKED = '2026-12-10T06:30:00.000Z';

type Entry = { isIntersecting: boolean; target: Element };
const observers: { callback: (entries: Entry[]) => void; targets: Set<Element> }[] = [];

/** Each row that waits comes on the screen. */
function scrollAll(): void {
  act(() => {
    for (const { callback, targets } of observers) {
      callback([...targets].map((target) => ({ isIntersecting: true, target })));
    }
  });
}

/** The view of cert_test with the checked Madhyamik document. */
function viewWithFile(): DraftView {
  const view = certificateView('G');
  const document = view.documents.find((item) => item.slot === SLOT);
  if (document === undefined) throw new Error('no document');
  return {
    ...view,
    documents: [document],
    files: [
      {
        slot: SLOT,
        label: document.label,
        required: true,
        state: 'checked',
        sizeBytes: JPEG.length,
        contentType: 'image/jpeg',
        checkedAt: CHECKED,
        limits: document.limits,
      },
    ],
  };
}

const show = (view: DraftView, editable = false) =>
  render(
    createElement(ApplyLive, null, createElement(DocumentTable, { lang: 'en', view, editable })),
  );
const picture = (root: HTMLElement): Element | null => root.querySelector('.rb-docthumb img');

beforeEach(() => {
  observers.length = 0;
  vi.stubGlobal(
    'IntersectionObserver',
    class {
      readonly targets = new Set<Element>();
      constructor(callback: (entries: Entry[]) => void) {
        observers.push({ callback, targets: this.targets });
      }
      observe(target: Element): void {
        this.targets.add(target);
      }
      disconnect(): void {
        this.targets.clear();
      }
    },
  );
  URL.createObjectURL = vi.fn(() => `blob:test/${String(Math.random())}`);
  URL.revokeObjectURL = vi.fn();
  HTMLDialogElement.prototype.showModal = function (this: HTMLDialogElement) {
    this.setAttribute('open', '');
  };
  HTMLDialogElement.prototype.close = function (this: HTMLDialogElement) {
    this.removeAttribute('open');
  };
  loadFileLink.mockResolvedValue('http://127.0.0.1:9000/b/k?X-Amz-Signature=x');
  vi.stubGlobal(
    'fetch',
    vi.fn(() => Promise.resolve(new Response(JPEG))),
  );
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

describe('the memory of the page', () => {
  it('TC-R1-153-40 has at most 2 loads at the same time and 1 load for each file', async () => {
    const memory = createFileMemory();
    const ends: (() => void)[] = [];
    let running = 0;
    let most = 0;
    const load = vi.fn(async () => {
      running += 1;
      most = Math.max(most, running);
      await new Promise<void>((resolve) => ends.push(resolve));
      running -= 1;
      return { status: 'ready' as const, kind: 'jpeg' as const, blob: jpegBlob() };
    });
    const all = Array.from({ length: 10 }, (_, n) => memory.get(`file-${String(n)}`, load));
    // The same file again, before its load ended.
    const again = memory.get('file-0', load);
    while (ends.length > 0 || running > 0) {
      ends.shift()?.();
      await new Promise((resolve) => setTimeout(resolve, 0));
    }
    const files = await Promise.all(all);
    expect(most).toBe(2);
    expect(load).toHaveBeenCalledTimes(10);
    expect(await again).toBe(files[0]);
    expect(await memory.get('file-9', load)).toBe(files[9]);
    expect(load).toHaveBeenCalledTimes(10);
  });

  it('TC-R1-153-41 a failed load is not kept, and the next loads run', async () => {
    const memory = createFileMemory();
    const bad = vi.fn(() => Promise.reject(new Error('x')));
    expect(await memory.get('a', bad)).toEqual({ status: 'failed' });
    expect(await memory.get('b', bad)).toEqual({ status: 'failed' });
    const good = { status: 'ready' as const, kind: 'jpeg' as const, blob: jpegBlob() };
    expect(await memory.get('a', () => Promise.resolve(good))).toBe(good);
  });

  it('TC-R1-153-114 a new file of a row replaces the old one', async () => {
    const memory = createFileMemory();
    const file = () => ({ status: 'ready' as const, kind: 'jpeg' as const, blob: jpegBlob() });
    const [old, other, next] = [file(), file(), file()];
    memory.put(fileKeyOf('drive_a', 'photo', '1'), Promise.resolve(old));
    memory.put(fileKeyOf('drive_a', 'photo_2', '1'), Promise.resolve(other));
    memory.put(fileKeyOf('drive_a', 'photo', '2'), Promise.resolve(next));
    const load = vi.fn(() => Promise.resolve(file()));
    expect(await memory.get(fileKeyOf('drive_a', 'photo_2', '1'), load)).toBe(other);
    expect(await memory.get(fileKeyOf('drive_a', 'photo', '2'), load)).toBe(next);
    expect(load).not.toHaveBeenCalled();
    expect(await memory.get(fileKeyOf('drive_a', 'photo', '1'), load)).not.toBe(old);
  });
});

describe('pdf.js', () => {
  it('TC-R1-153-45 the folder of the files has the version of the package', async () => {
    const { PDFJS_VERSION } = await import('../components/apply/files/pdfjs-version.js');
    expect(PDFJS_VERSION).toBe(portal.dependencies['pdfjs-dist']);
  });
});

describe('the load of a file', () => {
  it('TC-R1-153-41 takes a JPEG or a PDF by its bytes, and refuses a file that is not safe to show', async () => {
    expect(await readFile(jpegBlob())).toMatchObject({ status: 'ready', kind: 'jpeg' });
    const pdf = await readFile(new Blob(['%PDF-1.4\n%%EOF'], { type: 'text/html' }));
    expect(pdf).toMatchObject({ status: 'ready', kind: 'pdf' });
    // The type of the bytes, never the type that the store says.
    expect(pdf.status === 'ready' ? pdf.blob.type : '').toBe('application/pdf');
    expect(await readFile(new Blob(['<html>'], { type: 'image/jpeg' }))).toEqual({
      status: 'unreadable',
    });
    const big = JPEG.slice();
    const at = big.findIndex(
      (byte, n) => byte === 0xff && [0xc0, 0xc1, 0xc2].includes(big[n + 1] ?? 0),
    );
    big.set([0x27, 0x10, 0x27, 0x10], at + 5); // 10,000 x 10,000 px
    expect(10_000 * 10_000).toBeGreaterThan(MAX_PICTURE_PIXELS);
    expect(await readFile(new Blob([big]))).toEqual({ status: 'unreadable' });
  });

  it('TC-R1-153-41 a link that is too old, a file above its limit and no link give no file', async () => {
    const calls = vi.mocked(fetch);
    calls.mockResolvedValueOnce(new Response('expired', { status: 403 }));
    expect(await fetchFile('d', SLOT, 500_000)).toEqual({ status: 'failed' });
    expect(await fetchFile('d', SLOT, 1000)).toEqual({ status: 'unreadable' });
    loadFileLink.mockResolvedValueOnce(undefined);
    expect(await fetchFile('d', SLOT, 500_000)).toEqual({ status: 'failed' });
    // No cookie and no address of the page goes to the store, and no cache keeps the file.
    expect(calls.mock.calls[0]?.[1]).toMatchObject({
      credentials: 'omit',
      cache: 'no-store',
      referrerPolicy: 'no-referrer',
    });
  });
});

describe('the row of a document', () => {
  it('TC-R1-153-40 loads the file when the row comes on the screen, and the larger view uses the memory', async () => {
    const page = show(viewWithFile());
    await act(() => Promise.resolve());
    expect(loadFileLink).not.toHaveBeenCalled();
    scrollAll();
    await waitFor(() => {
      expect(picture(page.container)).not.toBeNull();
    });
    expect(loadFileLink).toHaveBeenCalledTimes(1);
    const open = page.getByRole('button', { name: /^Show a larger view of / });
    fireEvent.click(open);
    const dialog = await page.findByRole('dialog');
    await waitFor(() => {
      expect(dialog.querySelector('img')).not.toBeNull();
    });
    expect(loadFileLink).toHaveBeenCalledTimes(1);
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(dialog.querySelector('a[download]')).not.toBeNull();
    expect(dialog.querySelector('iframe, object, embed')).toBeNull();
    fireEvent.click(page.getByRole('button', { name: 'Close' }));
    expect(page.queryByRole('dialog')).toBeNull();
  });

  it('TC-R1-153-41 a failed load says so, keeps "Download" and permits a new try', async () => {
    vi.mocked(fetch).mockRejectedValueOnce(new TypeError('network'));
    const page = show(viewWithFile());
    scrollAll();
    const again = await page.findByRole('button', { name: /^Try again/ });
    expect(page.container.textContent).toContain('The preview did not load.');
    expect(page.getByRole('button', { name: /^Download/ })).toBeTruthy();
    fireEvent.click(again);
    await waitFor(() => {
      expect(picture(page.container)).not.toBeNull();
    });
  });

  it('TC-R1-153-41 a PDF that pdf.js cannot read has no preview and no new try', async () => {
    vi.mocked(fetch).mockResolvedValue(new Response('%PDF-1.4 broken'));
    vi.mocked(openPdf).mockRejectedValue(new Error('InvalidPDFException'));
    const page = show(viewWithFile());
    scrollAll();
    await waitFor(() => {
      expect(page.container.textContent).toContain('There is no preview of this file.');
    });
    expect(page.queryByRole('button', { name: /^Try again/ })).toBeNull();
    expect(page.getByRole('button', { name: /^Download/ })).toBeTruthy();
  });

  it('TC-R1-153-42 the picture after an upload is the file of the browser: no link and no load', async () => {
    const view = viewWithFile();
    vi.mocked(client.requestUploadLink).mockResolvedValue({
      status: 'ok',
      link: {
        uploadId: 'a'.repeat(26),
        slot: SLOT,
        method: 'PUT',
        url: 'http://127.0.0.1:9000/b/k',
        headers: {},
        expiresAt: CHECKED,
      },
    });
    vi.mocked(put.putFile).mockResolvedValue('ok');
    vi.mocked(client.confirmUpload).mockResolvedValue({ status: 'ok', view });
    const missing: DraftView = {
      ...view,
      files: view.files.map((file) => ({
        ...file,
        state: 'missing',
        sizeBytes: null,
        contentType: null,
        checkedAt: null,
      })),
    };
    const page = show(missing, true);
    const input = page.container.querySelector<HTMLInputElement>('input[type="file"]');
    if (input === null) throw new Error('no input');
    fireEvent.change(input, {
      target: { files: [new File([JPEG], 'card.jpg', { type: 'image/jpeg' })] },
    });
    scrollAll();
    await waitFor(() => {
      scrollAll();
      expect(picture(page.container)).not.toBeNull();
    });
    // A return to the page with the same file: the memory still has it.
    page.rerender(
      createElement(
        ApplyLive,
        null,
        createElement(DocumentTable, { key: 'again', lang: 'en', view, editable: false }),
      ),
    );
    await waitFor(() => {
      scrollAll();
      expect(picture(page.container)).not.toBeNull();
    });
    expect(loadFileLink).not.toHaveBeenCalled();
    expect(fetch).not.toHaveBeenCalled();
  });
});
