// @vitest-environment jsdom
// The upload step in jsdom (R1-15): the check of "Save and continue", the upload of a document and
// of a cropped photo with the calls of the API as mocks, the errors and "Try again", 1 run for 2
// presses, the keyboard of the crop dialog, and the read-only files of a closed drive. jsdom has
// no canvas, no createImageBitmap and no showModal: the tests give small fakes. The browser tests
// (e2e/profile/drives/upload-*.spec.ts) use the real ones.
import {
  DECLARATION_TEXTS,
  type DraftDocument,
  type DraftFile,
  type DraftView,
} from '@prb/application/form';
import { cleanup, fireEvent, render, waitFor } from '@testing-library/react';
import { t } from '@prb/ui';
import { createElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { draftView } from './apply-fixtures.js';

const router = vi.hoisted(() => ({ refresh: vi.fn(), push: vi.fn(), replace: vi.fn() }));
vi.mock('next/navigation', () => ({
  useRouter: () => router,
  redirect: (url: string) => {
    throw new Error(`redirect ${url}`);
  },
  notFound: () => {
    throw new Error('not found');
  },
}));
vi.mock('../lib/candidate-api.client.js', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  requestUploadLink: vi.fn(),
  confirmUpload: vi.fn(),
  loadFileLink: vi.fn(),
}));
vi.mock('../components/apply/upload/put.js', () => ({ putFile: vi.fn() }));

const client = await import('../lib/candidate-api.client.js');
const put = await import('../components/apply/upload/put.js');
const { ApplyLive } = await import('../components/apply/ApplyLive.js');
const { UploadStep } = await import('../components/apply/upload/UploadStep.js');
const { CropDialog } = await import('../components/apply/upload/CropDialog.js');
const { ReadOnlyFiles } = await import('../components/apply/upload/ReadOnlyFiles.js');
const { ApplyScreen } = await import('../components/apply/ApplyScreen.js');
const { specOf, kindOf } = await import('../components/apply/upload/slot.js');

const requestUploadLink = vi.mocked(client.requestUploadLink);
const confirmUpload = vi.mocked(client.confirmUpload);
const loadFileLink = vi.mocked(client.loadFileLink);
const putFile = vi.mocked(put.putFile);

const CODE = 'wbp_cons_2024';
const LINK = {
  uploadId: 'a'.repeat(26),
  slot: 'photo',
  method: 'PUT' as const,
  url: 'http://127.0.0.1:9000/b/k',
  headers: { 'Content-Type': 'image/jpeg' },
  expiresAt: '2024-03-10T06:35:00.000Z',
};
const DOCUMENT: DraftFile = {
  slot: 'document.madhyamik_admit',
  label: { en: 'Madhyamik admit card', bn: 'মাধ্যমিক প্রবেশপত্র' },
  required: true,
  state: 'missing',
  sizeBytes: null,
  contentType: null,
  checkedAt: null,
  limits: {
    contentTypes: ['application/pdf'],
    minBytes: 102400,
    maxBytes: 307200,
    widthPx: null,
    heightPx: null,
  },
};

// The document as a row of the document table (R1-60, X9): needed for each applicant.
const DOCUMENT_ROW: DraftDocument = {
  slot: DOCUMENT.slot,
  label: DOCUMENT.label,
  needed: true,
  requiredIf: null,
  limits: DOCUMENT.limits,
};
// The 2 upload declarations at the current text version (R1-60, X9: "all saved").
const BOTH = {
  photo: {
    textKey: DECLARATION_TEXTS.photo.textKey,
    textVersion: DECLARATION_TEXTS.photo.textVersion,
    lang: 'en' as const,
    tickedAt: '2024-03-10T06:30:00.000Z',
  },
  signature: {
    textKey: DECLARATION_TEXTS.signature.textKey,
    textVersion: DECLARATION_TEXTS.signature.textVersion,
    lang: 'en' as const,
    tickedAt: '2024-03-10T06:30:00.000Z',
  },
};
const OPEN_PHOTO = 'Open the photo rules and samples, then tick the declaration.';
const OPEN_SIGNATURE = 'Open the signature rules and samples, then tick the declaration.';

// The size of each JPEG of the fake canvas, by quality.
let jpegSize: (quality: number) => number = () => 20000;
let assign: ReturnType<typeof vi.fn>;
let createUrl: ReturnType<typeof vi.spyOn>;

function withDocument(changes: Partial<DraftView> = {}): DraftView {
  const view = draftView(CODE, changes);
  return { ...view, files: [...view.files, DOCUMENT], documents: [DOCUMENT_ROW], ...changes };
}

function checkedView(version: number, slots: readonly string[]): DraftView {
  const view = withDocument({ version });
  return {
    ...view,
    files: view.files.map((file) =>
      slots.includes(file.slot)
        ? { ...file, state: 'checked', sizeBytes: 20000, contentType: 'image/jpeg' }
        : file,
    ),
  };
}

function show(view: DraftView) {
  return render(createElement(ApplyLive, null, createElement(UploadStep, { lang: 'en', view })));
}

function box(container: HTMLElement, slot: string): HTMLElement {
  const found = container.querySelector<HTMLElement>(`[id="rb-upload-${slot}"]`);
  if (found === null) throw new Error(`no field ${slot}`);
  return found;
}

// The upload part of a slot: the FileUpload of a picture card, the row of a document (R1-60 P16).
function upload(container: HTMLElement, slot: string): HTMLElement {
  const found =
    box(container, slot).closest('tr') ?? box(container, slot).querySelector('.rb-upload');
  if (!(found instanceof HTMLElement)) throw new Error(`no upload ${slot}`);
  return found;
}

// The state of the upload part: data-state of FileUpload; for a document row, from its content.
function stateOf(container: HTMLElement, slot: string): string | null {
  const part = upload(container, slot);
  if (part.tagName !== 'TR') return part.getAttribute('data-state');
  if (part.querySelector('progress') !== null) return 'uploading';
  if (part.querySelector('.rb-error-msg') !== null) return 'error';
  if (part.textContent.includes('Uploaded')) return 'done';
  return 'empty';
}

function choose(container: HTMLElement, slot: string, file: File): void {
  const input = box(container, slot).querySelector('input[type="file"]');
  if (input === null) throw new Error(`no input ${slot}`);
  fireEvent.change(input, { target: { files: [file] } });
}

function pdf(bytes: number, name = 'a.pdf'): File {
  return new File([new Uint8Array(bytes)], name, { type: 'application/pdf' });
}

function png(): File {
  return new File([new Uint8Array(2048)], 'me.png', { type: 'image/png' });
}

function live(): string {
  return document.getElementById('rb-apply-live')?.textContent ?? '';
}

function chooserOf(container: HTMLElement, slot: string): HTMLInputElement {
  const input = box(container, slot).querySelector<HTMLInputElement>('input[type="file"]');
  if (input === null) throw new Error(`no input ${slot}`);
  return input;
}

beforeEach(() => {
  router.refresh.mockReset();
  HTMLDialogElement.prototype.showModal = function (this: HTMLDialogElement) {
    this.setAttribute('open', '');
  };
  HTMLDialogElement.prototype.close = function (this: HTMLDialogElement) {
    this.removeAttribute('open');
  };
  const context = (canvas: HTMLCanvasElement) => ({
    canvas,
    fillStyle: '',
    imageSmoothingEnabled: false,
    imageSmoothingQuality: 'low',
    fillRect: vi.fn(),
    drawImage: vi.fn(),
  });
  HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement) {
    return context(this);
  } as unknown as HTMLCanvasElement['getContext'];
  HTMLCanvasElement.prototype.toBlob = function (
    this: HTMLCanvasElement,
    callback: BlobCallback,
    type?: string,
    quality?: number,
  ) {
    callback(new Blob([new Uint8Array(jpegSize(quality ?? 0))], { type: type ?? '' }));
  };
  HTMLElement.prototype.setPointerCapture = vi.fn();
  jpegSize = () => 20000;
  vi.stubGlobal(
    'createImageBitmap',
    vi.fn(() => Promise.resolve({ width: 1000, height: 1000, close: vi.fn() })),
  );
  // Only the 2 static functions of URL; afterEach gives back the real ones.
  createUrl = vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:test');
  vi.spyOn(URL, 'revokeObjectURL').mockReturnValue(undefined);
  assign = vi.fn();
  vi.stubGlobal('location', { assign });
  loadFileLink.mockResolvedValue('http://127.0.0.1:9000/b/k?X-Amz-Signature=x');
  requestUploadLink.mockResolvedValue({ status: 'ok', link: LINK });
  putFile.mockImplementation((_link, _blob, onProgress) => {
    onProgress(40);
    onProgress(100);
    return Promise.resolve('ok');
  });
  confirmUpload.mockImplementation((_code, _id, version) =>
    Promise.resolve({ status: 'ok', view: checkedView(version + 1, ['photo']) }),
  );
});

afterEach(() => {
  cleanup();
  vi.resetAllMocks();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('the upload step', () => {
  it('TC-R1-15-68 (step) "Save and continue" names each missing file and links to its field', async () => {
    const view = show(withDocument());
    const form = view.container.querySelector('form');
    if (form === null) throw new Error('no form');
    fireEvent.submit(form);
    const links = Array.from(view.container.querySelectorAll('.rb-errsum a'));
    // R1-60 (X9): the title of the signature card, and the 2 declarations after their files.
    expect(links.map((link) => [link.textContent, link.getAttribute('href')])).toEqual([
      ['Add: Photograph', '#rb-upload-photo'],
      [OPEN_PHOTO, '#rb-upload-photo-rules'],
      ['Add: Full signature in longhand', '#rb-upload-signature'],
      [OPEN_SIGNATURE, '#rb-upload-signature-rules'],
      ['Add: Madhyamik admit card', '#rb-upload-document.madhyamik_admit'],
    ]);
    // The link puts the focus on the chooser of the field.
    fireEvent.click(links[2] as Element);
    expect(document.activeElement).toBe(
      box(view.container, 'signature').querySelector('input[type="file"]'),
    );
    expect(
      view.getByRole('heading', { level: 2, name: 'Photo, signature and documents' }),
    ).toBeTruthy();
    // Each file checked: the page goes to the preview step (R1-16 Task 9), no error.
    cleanup();
    const done = show({
      ...checkedView(4, ['photo', 'signature', DOCUMENT.slot]),
      declarations: BOTH,
    });
    const doneForm = done.container.querySelector('form');
    if (doneForm === null) throw new Error('no form');
    fireEvent.submit(doneForm);
    expect(router.push).toHaveBeenCalledWith('/drives/wbp_cons_2024/apply?section=preview');
    expect(done.container.querySelector('.rb-errsum')).toBeNull();
    for (const slot of ['photo', 'signature', DOCUMENT.slot]) {
      const field = upload(done.container, slot);
      expect(stateOf(done.container, slot)).toBe('done');
      expect(field.textContent).toContain('Replace');
      expect(field.textContent).not.toContain('Remove');
    }
    // The previews of the photo and the signature load through a read link.
    await waitFor(() => {
      expect(done.container.querySelectorAll('img.rb-file-preview')).toHaveLength(2);
    });
    expect(loadFileLink.mock.calls.map((call) => call[1])).toEqual(['photo', 'signature']);
    const img = done.container.querySelector('img.rb-file-preview');
    expect([
      img?.getAttribute('width'),
      img?.getAttribute('height'),
      img?.getAttribute('alt'),
    ]).toEqual(['138', '177', 'Photograph that you uploaded']);
  });

  it('TC-R1-15-64 (step) a wrong source shows the text at once and sends no request', async () => {
    const view = show(withDocument());
    choose(view.container, 'photo', new File([new Uint8Array(10)], 'a.gif', { type: 'image/gif' }));
    await waitFor(() => {
      expect(upload(view.container, 'photo').textContent).toContain('Choose a JPEG or PNG image.');
    });
    choose(view.container, DOCUMENT.slot, pdf(99 * 1024));
    expect(upload(view.container, DOCUMENT.slot).textContent).toContain(
      'The Madhyamik admit card must be 100 KB to 300 KB. Your file is 99 KB.',
    );
    expect(stateOf(view.container, DOCUMENT.slot)).toBe('error');
    // A source that is too small, and a picture that the browser cannot read.
    vi.stubGlobal(
      'createImageBitmap',
      vi.fn(() => Promise.resolve({ width: 100, height: 100, close: vi.fn() })),
    );
    choose(view.container, 'signature', png());
    await waitFor(() => {
      expect(upload(view.container, 'signature').textContent).toContain(
        'This picture is too small. Choose a larger picture.',
      );
    });
    vi.stubGlobal(
      'createImageBitmap',
      vi.fn(() => Promise.reject(new Error('bad'))),
    );
    choose(view.container, 'photo', png());
    await waitFor(() => {
      expect(upload(view.container, 'photo').textContent).toContain(
        'We cannot read this file. Choose another file.',
      );
    });
    // No "Try again" for a check of the browser, and no request.
    expect(view.queryByRole('button', { name: /^Try again/ })).toBeNull();
    expect(requestUploadLink).not.toHaveBeenCalled();
    expect(putFile).not.toHaveBeenCalled();
  });

  it('TC-R1-15-65 (step) a document goes up; the check of the server shows in the field', async () => {
    confirmUpload.mockResolvedValueOnce({
      status: 'invalid',
      code: 'wrong_type',
      params: { expected: 'application/pdf' },
    });
    const view = show(withDocument({ version: 4 }));
    choose(view.container, DOCUMENT.slot, pdf(204800));
    await waitFor(() => {
      expect(upload(view.container, DOCUMENT.slot).textContent).toContain(
        'This file is not a PDF.',
      );
    });
    expect(requestUploadLink).toHaveBeenCalledTimes(1);
    const body = requestUploadLink.mock.calls[0]?.[1];
    expect(body?.slot).toBe(DOCUMENT.slot);
    expect(body?.contentType).toBe('application/pdf');
    expect(body?.sizeBytes).toBe(204800);
    expect(body?.sha256).toMatch(/^[A-Za-z0-9+/]{43}=$/);
    expect(confirmUpload).toHaveBeenCalledWith(CODE, LINK.uploadId, 4);
    expect(stateOf(view.container, DOCUMENT.slot)).toBe('error');
    // "Try again" sends the file again with a new link; then the field is done.
    fireEvent.click(view.getByRole('button', { name: 'Try again: Madhyamik admit card' }));
    await waitFor(() => {
      expect(stateOf(view.container, DOCUMENT.slot)).toBe('done');
    });
    expect(requestUploadLink).toHaveBeenCalledTimes(2);
    expect(router.refresh).toHaveBeenCalledTimes(1);
    // R1-60 P18: the row shows the name of the file that the browser gave.
    expect(upload(view.container, DOCUMENT.slot).textContent).toContain('a.pdf, 200 KB');
  });

  it('TC-R1-15-63 (step) each failure of the link, the PUT and the confirm has its text', async () => {
    const view = show(withDocument({ version: 2 }));
    const text = () => upload(view.container, DOCUMENT.slot).textContent;
    const cases: [() => void, string, boolean][] = [
      [
        () => putFile.mockResolvedValueOnce('failed'),
        'The upload stopped. Check your connection and try again.',
        true,
      ],
      [
        () =>
          requestUploadLink.mockResolvedValueOnce({
            status: 'invalid',
            code: 'too_large',
            params: { sizeBytes: 307201 },
          }),
        'The Madhyamik admit card must be 100 KB to 300 KB. Your file is 300.1 KB.',
        true,
      ],
      [
        () =>
          requestUploadLink.mockResolvedValueOnce({ status: 'refused', code: 'too_many_uploads' }),
        'Too many uploads in 1 hour. Wait some time, at most 1 hour, and try again. The files that you already uploaded are saved.',
        true,
      ],
      [
        () =>
          requestUploadLink.mockResolvedValueOnce({ status: 'refused', code: 'drive_not_open' }),
        'This advertisement is not open for applications.',
        false,
      ],
      [
        () => requestUploadLink.mockResolvedValueOnce({ status: 'unavailable' }),
        'The file store does not answer now. Try again in a few minutes.',
        true,
      ],
      [
        () => requestUploadLink.mockResolvedValueOnce({ status: 'failed' }),
        'The upload failed. Try again.',
        true,
      ],
      [
        () => requestUploadLink.mockResolvedValueOnce({ status: 'network' }),
        'The upload stopped. Check your connection and try again.',
        true,
      ],
      [
        () => confirmUpload.mockResolvedValueOnce({ status: 'refused', code: 'draft_changed' }),
        'Your application changed in another window. Open it again.',
        false,
      ],
      [
        () => confirmUpload.mockResolvedValueOnce({ status: 'refused', code: 'upload_expired' }),
        'The upload time is over. Try again.',
        true,
      ],
      [
        () => confirmUpload.mockResolvedValueOnce({ status: 'unavailable' }),
        'The file store does not answer now. Try again in a few minutes.',
        true,
      ],
      [
        () => confirmUpload.mockResolvedValueOnce({ status: 'failed' }),
        'The upload failed. Try again.',
        true,
      ],
      [
        () => confirmUpload.mockResolvedValueOnce({ status: 'network' }),
        'The upload stopped. Check your connection and try again.',
        true,
      ],
    ];
    for (const [given, message, retry] of cases) {
      given();
      choose(view.container, DOCUMENT.slot, pdf(204800));
      await waitFor(() => {
        expect(text()).toContain(message);
      });
      expect(view.queryByRole('button', { name: /^Try again/ }) !== null, message).toBe(retry);
    }
    // draft_changed and drive_not_open read the page again.
    expect(router.refresh).toHaveBeenCalledTimes(2);
    // No session: the log-in page.
    requestUploadLink.mockResolvedValueOnce({ status: 'unauthorized' });
    choose(view.container, DOCUMENT.slot, pdf(204800));
    await waitFor(() => {
      expect(assign).toHaveBeenCalledWith('/log-in?returnTo=%2Fdrives%2Fwbp_cons_2024%2Fapply');
    });
    // The page goes away, so the field stays in its state: a new page for the confirm.
    cleanup();
    const again = show(withDocument({ version: 2 }));
    confirmUpload.mockResolvedValueOnce({ status: 'unauthorized' });
    choose(again.container, DOCUMENT.slot, pdf(204800));
    await waitFor(() => {
      expect(assign).toHaveBeenCalledTimes(2);
    });
  });

  it('TC-R1-97-71 (submitted) an upload after the submit: the text follows the edit window of the drive', async () => {
    const editWindow = {
      opensAt: '2024-04-08T00:00:00+05:30',
      closesAt: '2024-04-14T23:59:59+05:30',
      maxEdits: 1,
      fields: ['class_x_year'],
    };
    for (const [edit, key] of [
      [null, 'submit.locked'],
      [editWindow, 'submit.lockedEdit'],
    ] as const) {
      const view = show(withDocument({ version: 2, editWindow: edit }));
      requestUploadLink.mockResolvedValue({ status: 'refused', code: 'application_submitted' });
      choose(view.container, DOCUMENT.slot, pdf(204800));
      await waitFor(() => {
        expect(upload(view.container, DOCUMENT.slot).textContent).toContain(t('en', key));
      });
      choose(view.container, 'photo', png());
      fireEvent.click(await view.findByRole('button', { name: t('en', 'upload.crop.usePhoto') }));
      await waitFor(() => {
        expect(upload(view.container, 'photo').textContent).toContain(t('en', key));
      });
      cleanup();
    }
  });

  it('TC-R1-15-62 (step) 2 presses give 1 upload; the confirms go one after the other with the new version', async () => {
    const answers: ((value: 'ok') => void)[] = [];
    putFile.mockImplementation((_link, _blob, onProgress) => {
      onProgress(10);
      return new Promise((resolve) => answers.push(resolve));
    });
    const view = show(withDocument({ version: 4 }));
    // The photo: crop, then 2 presses of the confirm button.
    choose(view.container, 'photo', png());
    const dialog = await waitFor(() => {
      const found = view.container.querySelector('dialog');
      expect(found?.hasAttribute('open')).toBe(true);
      return found as HTMLDialogElement;
    });
    const use = view.getByRole('button', { name: 'Use this photo' });
    fireEvent.click(use);
    fireEvent.click(use);
    expect(dialog.hasAttribute('open')).toBe(false);
    await waitFor(() => {
      expect(view.getByRole('progressbar', { name: 'Uploading Photograph' })).toBeTruthy();
    });
    await waitFor(() => {
      expect(view.getByRole('progressbar').getAttribute('value')).toBe('10');
    });
    // The document waits for the photo.
    choose(view.container, DOCUMENT.slot, pdf(204800));
    await waitFor(() => {
      expect(answers).toHaveLength(1);
    });
    answers[0]?.('ok');
    await waitFor(() => {
      expect(answers).toHaveLength(2);
    });
    answers[1]?.('ok');
    await waitFor(() => {
      expect(stateOf(view.container, DOCUMENT.slot)).toBe('done');
    });
    expect(requestUploadLink).toHaveBeenCalledTimes(2);
    expect(requestUploadLink.mock.calls[0]?.[1].contentType).toBe('image/jpeg');
    expect(requestUploadLink.mock.calls[0]?.[1].sizeBytes).toBe(20000);
    expect(confirmUpload.mock.calls.map((call) => call[2])).toEqual([4, 5]);
    expect(stateOf(view.container, 'photo')).toBe('done');
    expect(view.container.querySelector('img.rb-file-preview')?.getAttribute('src')).toBe(
      'blob:test',
    );
    // After the confirmed crop, the focus goes back to the choose button ("Replace" now).
    await waitFor(() => {
      expect(document.activeElement).toBe(
        box(view.container, 'photo').querySelector('input[type="file"]'),
      );
    });
    // A JPEG that does not fit the limits: the text, no request.
    requestUploadLink.mockClear();
    jpegSize = () => 9000;
    choose(view.container, 'signature', png());
    await waitFor(() => view.getByRole('button', { name: 'Use this signature' }));
    fireEvent.click(view.getByRole('button', { name: 'Use this signature' }));
    await waitFor(() => {
      expect(upload(view.container, 'signature').textContent).toContain(
        'The Full signature in longhand must be 10 KB to 30 KB. Your file is 8.8 KB.',
      );
    });
    expect(requestUploadLink).not.toHaveBeenCalled();
  });

  it('TC-R1-15-62 (step) a field that waits in the queue shows the upload state at once and has no chooser', async () => {
    const answers: ((value: 'ok') => void)[] = [];
    putFile.mockImplementation((_link, _blob, onProgress) => {
      onProgress(10);
      return new Promise((resolve) => answers.push(resolve));
    });
    const view = show(withDocument({ version: 4 }));
    // The document goes first and waits in its PUT.
    choose(view.container, DOCUMENT.slot, pdf(204800));
    await waitFor(() => {
      expect(answers).toHaveLength(1);
    });
    // The photo waits in the queue: it shows the state uploading and no chooser at once.
    choose(view.container, 'photo', png());
    await waitFor(() => view.getByRole('button', { name: 'Use this photo' }));
    fireEvent.click(view.getByRole('button', { name: 'Use this photo' }));
    await waitFor(() => {
      expect(stateOf(view.container, 'photo')).toBe('uploading');
    });
    expect(box(view.container, 'photo').querySelector('input[type="file"]')).toBeNull();
    expect(requestUploadLink).toHaveBeenCalledTimes(1);
    // The preview shows the crop that was accepted for the upload: 1 blob URL.
    expect(createUrl).toHaveBeenCalledTimes(1);
    answers[0]?.('ok');
    await waitFor(() => {
      expect(answers).toHaveLength(2);
    });
    answers[1]?.('ok');
    await waitFor(() => {
      expect(stateOf(view.container, 'photo')).toBe('done');
    });
    expect(createUrl).toHaveBeenCalledTimes(1);
    expect(requestUploadLink.mock.calls.map((call) => call[1].slot)).toEqual([
      DOCUMENT.slot,
      'photo',
    ]);
  });

  it('TC-R1-15-68 (step) gate D1: a missing file shows its error at the field too; an upload keeps the focus', async () => {
    const view = show(withDocument());
    const form = view.container.querySelector('form');
    if (form === null) throw new Error('no form');
    fireEvent.submit(form);
    for (const [slot, title] of [
      ['photo', 'Photograph'],
      ['signature', 'Full signature in longhand'],
      [DOCUMENT.slot, 'Madhyamik admit card'],
    ] as const) {
      const field = upload(view.container, slot);
      expect(stateOf(view.container, slot)).toBe('error');
      const message = field.querySelector('.rb-error-msg');
      expect(message?.textContent).toBe(`Add: ${title}`);
      const input = chooserOf(view.container, slot);
      expect(input.getAttribute('aria-invalid')).toBe('true');
      expect(input.getAttribute('aria-describedby')?.split(' ')).toContain(message?.id);
    }
    // The document is uploaded: its error at the field goes. The summary is the result of the
    // last "Save and continue": it does not change, so it does not take the focus again.
    const chooser = chooserOf(view.container, DOCUMENT.slot);
    chooser.focus();
    choose(view.container, DOCUMENT.slot, pdf(204800));
    await waitFor(() => {
      expect(stateOf(view.container, DOCUMENT.slot)).toBe('done');
    });
    expect(upload(view.container, DOCUMENT.slot).querySelector('.rb-error-msg')).toBeNull();
    expect(chooserOf(view.container, DOCUMENT.slot).hasAttribute('aria-invalid')).toBe(false);
    // The focus comes back to the chooser a moment after the state is "done".
    await waitFor(() => {
      expect(document.activeElement).toBe(chooserOf(view.container, DOCUMENT.slot));
    });
    expect(
      Array.from(view.container.querySelectorAll('.rb-errsum a')).map((a) => a.textContent),
    ).toEqual([
      'Add: Photograph',
      OPEN_PHOTO,
      'Add: Full signature in longhand',
      OPEN_SIGNATURE,
      'Add: Madhyamik admit card',
    ]);
    expect(stateOf(view.container, 'photo')).toBe('error');
    // The next "Save and continue" shows the files that are still missing.
    fireEvent.submit(form);
    expect(
      Array.from(view.container.querySelectorAll('.rb-errsum a')).map((a) => a.textContent),
    ).toEqual(['Add: Photograph', OPEN_PHOTO, 'Add: Full signature in longhand', OPEN_SIGNATURE]);
  });

  it('TC-R1-15-65 (step) gate D2: the focus stays in the field during a document upload and comes back to the chooser', async () => {
    let finish: (value: 'ok') => void = () => undefined;
    putFile.mockImplementation((_link, _blob, onProgress) => {
      onProgress(10);
      return new Promise((resolve) => {
        finish = resolve;
      });
    });
    const view = show(withDocument({ version: 4 }));
    const field = box(view.container, DOCUMENT.slot);
    chooserOf(view.container, DOCUMENT.slot).focus();
    choose(view.container, DOCUMENT.slot, pdf(204800));
    await waitFor(() => {
      expect(stateOf(view.container, DOCUMENT.slot)).toBe('uploading');
    });
    // No chooser while the file goes up: the field box has the focus, not the body.
    await waitFor(() => {
      expect(document.activeElement).toBe(field);
    });
    await waitFor(() => {
      expect(putFile).toHaveBeenCalledTimes(1);
    });
    finish('ok');
    await waitFor(() => {
      expect(stateOf(view.container, DOCUMENT.slot)).toBe('done');
    });
    await waitFor(() => {
      expect(document.activeElement).toBe(chooserOf(view.container, DOCUMENT.slot));
    });
  });

  it('TC-R1-15-63 (step) gate D2: after Try again the focus stays in the field and comes back to the chooser', async () => {
    confirmUpload.mockResolvedValueOnce({ status: 'network' });
    const view = show(withDocument({ version: 4 }));
    const field = box(view.container, DOCUMENT.slot);
    choose(view.container, DOCUMENT.slot, pdf(204800));
    const retry = await waitFor(() =>
      view.getByRole('button', { name: 'Try again: Madhyamik admit card' }),
    );
    let finish: (value: 'ok') => void = () => undefined;
    putFile.mockImplementation((_link, _blob, onProgress) => {
      onProgress(10);
      return new Promise((resolve) => {
        finish = resolve;
      });
    });
    retry.focus();
    fireEvent.click(retry);
    await waitFor(() => {
      expect(stateOf(view.container, DOCUMENT.slot)).toBe('uploading');
    });
    await waitFor(() => {
      expect(document.activeElement).toBe(field);
    });
    // The PUT of the retry has started.
    await waitFor(() => {
      expect(putFile).toHaveBeenCalledTimes(2);
    });
    finish('ok');
    await waitFor(() => {
      expect(stateOf(view.container, DOCUMENT.slot)).toBe('done');
    });
    await waitFor(() => {
      expect(document.activeElement).toBe(chooserOf(view.container, DOCUMENT.slot));
    });
  });

  it('TC-R1-15-63 (step) gate D3: each upload error is announced, as a success is', async () => {
    const view = show(withDocument({ version: 4 }));
    // A check of the browser.
    choose(view.container, DOCUMENT.slot, pdf(99 * 1024));
    await waitFor(() => {
      expect(live()).toBe('The Madhyamik admit card must be 100 KB to 300 KB. Your file is 99 KB.');
    });
    // A failure of the server.
    confirmUpload.mockResolvedValueOnce({ status: 'network' });
    choose(view.container, DOCUMENT.slot, pdf(204800));
    await waitFor(() => {
      expect(live()).toBe('The upload stopped. Check your connection and try again.');
    });
    // A source that the browser refuses (photo).
    choose(view.container, 'photo', new File([new Uint8Array(10)], 'a.gif', { type: 'image/gif' }));
    await waitFor(() => {
      expect(live()).toBe('Choose a JPEG or PNG image.');
    });
    // The success.
    fireEvent.click(view.getByRole('button', { name: 'Try again: Madhyamik admit card' }));
    await waitFor(() => {
      expect(live()).toBe('Madhyamik admit card is saved, 200 KB');
    });
  });

  it('TC-R1-15-63 (step) owner fix 2c: a failed upload or a refused file clears the crop preview', async () => {
    putFile.mockResolvedValueOnce('failed');
    const view = show(withDocument({ version: 4 }));
    const preview = () => box(view.container, 'photo').querySelector('img.rb-file-preview');
    choose(view.container, 'photo', png());
    await waitFor(() => view.getByRole('button', { name: 'Use this photo' }));
    fireEvent.click(view.getByRole('button', { name: 'Use this photo' }));
    await waitFor(() => {
      expect(upload(view.container, 'photo').textContent).toContain(
        'The upload stopped. Check your connection and try again.',
      );
    });
    // No picture of the failed upload next to the error.
    expect(preview()).toBeNull();
    // A crop that goes up: its preview shows.
    choose(view.container, 'photo', png());
    await waitFor(() => view.getByRole('button', { name: 'Use this photo' }));
    fireEvent.click(view.getByRole('button', { name: 'Use this photo' }));
    await waitFor(() => {
      expect(stateOf(view.container, 'photo')).toBe('done');
    });
    expect(preview()?.getAttribute('src')).toBe('blob:test');
    // A refused file: the crop preview goes (the draft of this test has no checked photo).
    choose(view.container, 'photo', new File([new Uint8Array(10)], 'a.gif', { type: 'image/gif' }));
    await waitFor(() => {
      expect(upload(view.container, 'photo').textContent).toContain('Choose a JPEG or PNG image.');
    });
    expect(preview()).toBeNull();
  });

  it('TC-R1-15-62 (step) owner fix 2d: while a crop is prepared a new choice is not taken and says why', async () => {
    const PREPARING = 'Preparing the Photograph. Wait until it is ready, then choose again.';
    const status = () =>
      box(view.container, 'photo').querySelector('.rb-upload-preparing')?.textContent ?? null;
    // The source of the first choice is read slowly.
    const first = { width: 1000, height: 1000, close: vi.fn() };
    let readBitmap: (bitmap: typeof first) => void = () => undefined;
    const read = vi.fn(
      () =>
        new Promise<typeof first>((resolve) => {
          readBitmap = resolve;
        }),
    );
    vi.stubGlobal('createImageBitmap', read);
    const view = show(withDocument({ version: 4 }));
    choose(view.container, 'photo', png());
    await waitFor(() => {
      expect(status()).toBe(PREPARING);
    });
    // A second choice while the first is read: not taken, and the field says why.
    choose(view.container, 'photo', png());
    await waitFor(() => {
      expect(live()).toBe(PREPARING);
    });
    expect(read).toHaveBeenCalledTimes(1);
    readBitmap(first);
    await waitFor(() => view.getByRole('button', { name: 'Use this photo' }));
    // The JPEG is made slowly: the choice is blocked until the end of the confirm.
    const blobs: (() => void)[] = [];
    HTMLCanvasElement.prototype.toBlob = function (
      this: HTMLCanvasElement,
      callback: BlobCallback,
      type?: string,
      quality?: number,
    ) {
      blobs.push(() => {
        callback(new Blob([new Uint8Array(jpegSize(quality ?? 0))], { type: type ?? '' }));
      });
    };
    fireEvent.click(view.getByRole('button', { name: 'Use this photo' }));
    await waitFor(() => {
      expect(blobs).toHaveLength(1);
    });
    expect(status()).toBe(PREPARING);
    choose(view.container, 'photo', png());
    await waitFor(() => {
      expect(live()).toBe(PREPARING);
    });
    expect(read).toHaveBeenCalledTimes(1);
    expect(view.container.querySelector('dialog')).toBeNull();
    blobs[0]?.();
    await waitFor(() => {
      expect(stateOf(view.container, 'photo')).toBe('done');
    });
    expect(status()).toBeNull();
    expect(requestUploadLink).toHaveBeenCalledTimes(1);
    expect(first.close).toHaveBeenCalledTimes(1);
    // After the confirm a new choice is taken again.
    vi.stubGlobal(
      'createImageBitmap',
      vi.fn(() => Promise.resolve({ width: 1000, height: 1000, close: vi.fn() })),
    );
    choose(view.container, 'photo', png());
    await waitFor(() => view.getByRole('button', { name: 'Use this photo' }));
  });
});

describe('the crop dialog', () => {
  function dialogWith(
    onConfirm = vi.fn(),
    onCancel = vi.fn(),
    kind: 'photo' | 'signature' = 'photo',
  ) {
    const view = render(
      createElement(CropDialog, {
        lang: 'en',
        kind,
        source: { width: 1000, height: 1000 } as unknown as ImageBitmap,
        target: { widthPx: 138, heightPx: 177 },
        onConfirm,
        onCancel,
      }),
    );
    const dialog = view.container.querySelector('dialog');
    const canvas = view.container.querySelector('canvas');
    if (dialog === null || canvas === null) throw new Error('no dialog');
    return { view, dialog, canvas, onConfirm, onCancel };
  }

  it('TC-R1-15-61 (dialog) the keys move and zoom the picture; Enter uses the crop area', () => {
    const { view, dialog, canvas, onConfirm } = dialogWith();
    expect(dialog.hasAttribute('open')).toBe(true);
    expect(document.activeElement).toBe(canvas);
    expect([canvas.getAttribute('width'), canvas.getAttribute('height')]).toEqual(['276', '354']);
    // The canvas is the keyboard crop control: a name, and the keys in its description.
    expect(view.getByRole('dialog', { name: 'Crop the photo' })).toBe(dialog);
    expect(canvas.getAttribute('role')).toBe('application');
    expect(canvas.getAttribute('aria-label')).toBe('Crop area');
    const keys = document.getElementById(canvas.getAttribute('aria-describedby') ?? '');
    expect(keys?.textContent).toBe(
      'Use the arrow keys to move the picture, + and - to zoom, [ and ] to rotate, 0 to reset, and Enter to use it.',
    );
    const help = document.getElementById(dialog.getAttribute('aria-describedby') ?? '');
    expect(help?.textContent).toBe(
      'Move and zoom the picture until your face fits inside the oval and the frame.',
    );
    expect(view.container.querySelector('[style]')).toBeNull();
    fireEvent.keyDown(dialog, { key: '+' });
    fireEvent.keyDown(dialog, { key: '+' });
    fireEvent.keyDown(dialog, { key: '-' });
    fireEvent.keyDown(dialog, { key: 'ArrowLeft' });
    fireEvent.keyDown(dialog, { key: 'ArrowUp', shiftKey: true });
    fireEvent.keyDown(dialog, { key: 'x' });
    // Enter on a button presses the button, not the confirm.
    fireEvent.keyDown(view.getByRole('button', { name: 'Zoom in' }), { key: 'Enter' });
    expect(onConfirm).not.toHaveBeenCalled();
    fireEvent.keyDown(canvas, { key: 'Enter' });
    expect(onConfirm).toHaveBeenCalledTimes(1);
    // The 2nd argument is the picture of the crop: the source (no rotation).
    expect(onConfirm.mock.calls[0]).toHaveLength(2);
    expect(onConfirm.mock.calls[0]?.[1]).toEqual({ width: 1000, height: 1000 });
    const crop = onConfirm.mock.calls[0]?.[0] as { x: number; y: number; zoom: number };
    expect(crop.zoom).toBeCloseTo(1.25, 9);
    // The area of zoom 1.25 is 623.7 × 800 px in the middle; left by 1 %, up by 10 %.
    const w = (1000 * 138) / 177 / 1.25;
    expect(crop.x).toBeCloseTo((1000 - w) / 2 + 10, 6);
    expect(crop.y).toBeCloseTo(100 + 100, 6);
    expect(dialog.hasAttribute('open')).toBe(false);
    // A second answer does nothing.
    fireEvent.keyDown(canvas, { key: 'Enter' });
    expect(onConfirm).toHaveBeenCalledTimes(1);
  });

  it('TC-R1-15-61 (dialog) Escape and Cancel close it; the pointer moves the picture; the buttons zoom', () => {
    const first = dialogWith();
    fireEvent(first.dialog, new Event('cancel', { cancelable: true }));
    expect(first.onCancel).toHaveBeenCalledTimes(1);
    expect(first.dialog.hasAttribute('open')).toBe(false);
    cleanup();
    const second = dialogWith(vi.fn(), vi.fn(), 'signature');
    expect(second.view.getByRole('dialog', { name: 'Crop the signature' })).toBe(second.dialog);
    expect(
      document.getElementById(second.dialog.getAttribute('aria-describedby') ?? '')?.textContent,
    ).toBe(
      'Move and zoom the picture until your whole signature fills the frame. Do not cut the tails or tops of letters.',
    );
    expect(second.view.getByRole('button', { name: 'Use this signature' })).toBeTruthy();
    second.canvas.getBoundingClientRect = () =>
      ({ width: 276, height: 354, top: 0, left: 0, right: 276, bottom: 354 }) as DOMRect;
    fireEvent.click(second.view.getByRole('button', { name: 'Zoom in' }));
    fireEvent.click(second.view.getByRole('button', { name: 'Zoom in' }));
    fireEvent.click(second.view.getByRole('button', { name: 'Zoom out' }));
    fireEvent.pointerDown(second.canvas, { pointerId: 1, clientX: 100, clientY: 100 });
    fireEvent.pointerMove(second.canvas, { pointerId: 2, clientX: 0, clientY: 0 });
    fireEvent.pointerMove(second.canvas, { pointerId: 1, clientX: 90, clientY: 100 });
    fireEvent.pointerUp(second.canvas, { pointerId: 1 });
    fireEvent.pointerMove(second.canvas, { pointerId: 1, clientX: 0, clientY: 0 });
    fireEvent.click(second.view.getByRole('button', { name: 'Cancel' }));
    expect(second.onCancel).toHaveBeenCalledTimes(1);
    fireEvent.click(second.view.getByRole('button', { name: 'Use this signature', hidden: true }));
    expect(second.onConfirm).not.toHaveBeenCalled();
  });

  it('TC-R1-15-61 (step) after Escape the focus goes back to the chooser', async () => {
    const view = show(withDocument());
    choose(view.container, 'photo', png());
    const dialog = await waitFor(() => {
      const found = view.container.querySelector('dialog');
      expect(found).not.toBeNull();
      return found as HTMLDialogElement;
    });
    fireEvent(dialog, new Event('cancel', { cancelable: true }));
    await waitFor(() => {
      expect(view.container.querySelector('dialog')).toBeNull();
    });
    await waitFor(() => {
      expect(document.activeElement).toBe(
        box(view.container, 'photo').querySelector('input[type="file"]'),
      );
    });
    expect(requestUploadLink).not.toHaveBeenCalled();
  });
});

describe('the files of the page', () => {
  it('TC-R1-15-70 (page) a closed drive shows the checked files with no control', async () => {
    const view = checkedView(4, ['photo', 'signature', DOCUMENT.slot]);
    const page = render(
      createElement(ApplyScreen, {
        lang: 'en',
        view: { ...view, window: 'closed' },
        sectionParam: 'uploads',
      }),
    );
    const files = page.container.querySelector('.rb-files');
    // R1-60 (X9): a document is a row of the document table, with "Download".
    const table = page.container.querySelector('table.rb-doctable');
    expect(table?.textContent).toContain('Madhyamik admit card');
    expect(table?.textContent).toContain('20 KB');
    await waitFor(() => {
      expect(files?.querySelectorAll('img')).toHaveLength(2);
    });
    expect(page.container.querySelector('input')).toBeNull();
    expect(page.container.querySelector('form')).toBeNull();
    // The only buttons: "See the rules and samples" (R1-60), the picture (R1-153; its name is an
    // aria-label) and "Download" (W10).
    expect(
      [...page.container.querySelectorAll('button')]
        .map((button) => button.textContent.replace(/\s+/g, ' ').trim())
        // The button of the stepper on a phone (R1-59).
        .filter((text) => text !== 'All steps'),
    ).toEqual([
      'See the rules and samples',
      'See the rules and samples',
      '',
      'Download Madhyamik admit card',
    ]);
    expect(page.container.querySelector('[aria-current="step"] .rb-hstep-name')?.textContent).toBe(
      'Photo, signature and documents',
    );
    cleanup();
    // No checked file, no declaration and no document: no part.
    const none = render(createElement(ReadOnlyFiles, { lang: 'en', view: draftView(CODE) }));
    expect(none.container.innerHTML).toBe('');
  });

  it('TC-R1-15-68 (page) an open drive shows the upload step at ?section=uploads; the step state follows the files', () => {
    const shown = (view: DraftView) => {
      const page = render(
        createElement(ApplyScreen, { lang: 'en', view, sectionParam: 'uploads' }),
      );
      // The upload step is the 4th step; the last step is the locked preview step (R1-59).
      const state = page.container.querySelectorAll('.rb-hstep-state')[3]?.textContent;
      const form = page.container.querySelector('#rb-apply-form');
      cleanup();
      return { state, form };
    };
    const none = shown(withDocument());
    // The current upload step with no checked file is in progress (R1-59 planner decision P2).
    expect(none.state).toBe('In progress');
    expect(none.form).not.toBeNull();
    expect(shown(checkedView(2, ['photo'])).state).toBe('In progress');
    // R1-60 P19 (X8): all files checked and no declaration is still in progress.
    const files = checkedView(2, ['photo', 'signature', DOCUMENT.slot]);
    expect(shown(files).state).toBe('In progress');
    const tick = (id: 'photo' | 'signature') => ({
      textKey: `upload.declaration.${id}`,
      textVersion: 1,
      lang: 'en' as const,
      tickedAt: '2024-03-10T06:30:00.000Z',
    });
    expect(
      shown({ ...files, declarations: { photo: tick('photo'), signature: tick('signature') } })
        .state,
    ).toBe('Completed');
  });

  it('TC-R1-15-59 (spec) the rules of a slot in each language', () => {
    const photo = draftView(CODE).files[0];
    if (photo === undefined) throw new Error('no photo');
    expect(specOf(photo.limits, 'en')).toEqual([
      'JPEG image',
      '10 KB to 50 KB',
      '138 × 177 pixels',
    ]);
    expect(specOf(photo.limits, 'bn').join(' ')).toMatch(/১০/);
    expect(
      specOf({ ...DOCUMENT.limits, contentTypes: ['application/pdf', 'image/jpeg', 'x/y'] }, 'en'),
    ).toEqual(['PDF file, JPEG image', '100 KB to 300 KB']);
    expect(specOf({ ...DOCUMENT.limits, contentTypes: ['x/y'] }, 'en')).toEqual([
      '100 KB to 300 KB',
    ]);
    expect([kindOf('photo'), kindOf('signature'), kindOf('document.a'), kindOf('x')]).toEqual([
      'photo',
      'signature',
      'document',
      'document',
    ]);
  });
});
