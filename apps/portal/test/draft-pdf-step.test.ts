// @vitest-environment jsdom
// The draft PDF on the last step (R1-153 part 3, TC 73 and 74): open, tick, submit; a change of the
// place; a PDF that is slow, that fails or that does not load. The calls of the API are mocks.
import type { DraftView } from '@prb/application/form';
import type { Lang } from '@prb/ui';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { createElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { declaredBoth, draftView } from './apply-fixtures.js';

const router = vi.hoisted(() => ({ refresh: vi.fn(), push: vi.fn(), replace: vi.fn() }));
vi.mock('next/navigation', () => ({
  useRouter: () => router,
  redirect: () => undefined,
  notFound: () => undefined,
}));
vi.mock('../lib/candidate-api.client.js', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  submitApplication: vi.fn(),
  askDraftPdf: vi.fn(),
  readDraftPdf: vi.fn(),
  openDraftPdf: vi.fn(),
  confirmDraftPdf: vi.fn(),
  loadStoredFile: vi.fn(),
}));

const client = await import('../lib/candidate-api.client.js');
const { ApplyLive } = await import('../components/apply/ApplyLive.js');
const { PreviewStep } = await import('../components/apply/preview/PreviewStep.js');
const actual = await vi.importActual<typeof client>('../lib/candidate-api.client.js');

const ask = vi.mocked(client.askDraftPdf);
const read = vi.mocked(client.readDraftPdf);
const open = vi.mocked(client.openDraftPdf);
const confirm = vi.mocked(client.confirmDraftPdf);
const load = vi.mocked(client.loadStoredFile);
const submitApplication = vi.mocked(client.submitApplication);

const BASE = {
  id: 'a'.repeat(26),
  state: 'requested',
  fallbackAllowed: false,
  opened: false,
  confirmed: false,
} as const;
const LINK = 'https://files.example.test/draft?signature=1';
const PDF = new Blob(['%PDF-1.7\n'], { type: 'application/pdf' });
const T = {
  en: {
    make: 'Make the draft PDF',
    open: 'Open the draft PDF',
    tick: 'I checked the draft',
    pageTick: 'I checked my answers on this page',
    waiting: 'The draft PDF is in work. This takes a few seconds.',
    slow: 'The draft PDF takes more time than usual. You can wait on this page.',
    failed: 'The draft PDF cannot be made now.',
    again: 'Try again',
    changed: 'Something changed after the draft PDF. Make a new draft PDF and check it.',
    error: 'Open the draft PDF, check it and tick the box below it.',
    noLoad: 'The draft PDF did not open. Try again, or use Download.',
    submit: 'Submit application',
  },
  bn: {
    make: 'খসড়া পিডিএফ তৈরি করুন',
    open: 'খসড়া পিডিএফ খুলুন',
    tick: 'আমি খসড়াটি যাচাই করেছি',
    submit: 'আবেদন জমা দিন',
  },
} as const;

function viewOf(changes: Partial<DraftView> = {}): DraftView {
  const view = draftView('wbp_cons_2024');
  return {
    ...view,
    sections: view.sections.map(({ id }) => ({ id, state: 'complete' as const })),
    declarations: declaredBoth(),
    draftPdf: { fallback: true },
    ...changes,
  };
}

function show(lang: Lang = 'en', view = viewOf()) {
  return render(
    createElement(ApplyLive, null, createElement(PreviewStep, { lang, view, step: 5, total: 5 })),
  );
}

function fill(place = 'Kolkata'): void {
  for (const box of document.querySelectorAll<HTMLInputElement>('input[name="checklist"]')) {
    fireEvent.click(box);
  }
  fireEvent.click(document.querySelector('#preview-declaration') as HTMLElement);
  type(place);
}
const type = (place: string): void => {
  fireEvent.input(document.querySelector('#preview-place') as HTMLElement, {
    target: { value: place },
  });
};
const button = (name: string): HTMLElement => screen.getByRole('button', { name });
const tick = (name: string): HTMLInputElement => screen.getByRole('checkbox', { name });

beforeEach(() => {
  Element.prototype.scrollIntoView = vi.fn();
  HTMLDialogElement.prototype.showModal = function () {
    this.open = true;
  };
  HTMLDialogElement.prototype.close = function () {
    this.open = false;
  };
  URL.createObjectURL = vi.fn(() => 'blob:x');
  URL.revokeObjectURL = vi.fn();
  open.mockResolvedValue(LINK);
  load.mockResolvedValue(PDF);
  submitApplication.mockResolvedValue({ status: 'failed' });
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.resetAllMocks();
});

describe('the draft PDF on the last step', () => {
  it.each(['en', 'bn'] as const)(
    'TC-R1-153-73 the submit is closed until the draft is open and ticked (%s)',
    async (lang) => {
      const text = T[lang];
      ask.mockResolvedValue({ status: 'ok', draft: { ...BASE, state: 'made' } });
      confirm.mockResolvedValue({
        ...BASE,
        state: 'made',
        opened: true,
        confirmed: true,
      });
      show(lang);
      fill();
      fireEvent.click(button(text.submit));
      await waitFor(() => {
        expect(document.querySelector('.rb-errsum a')?.getAttribute('href')).toBe('#preview-draft');
      });
      expect(submitApplication).not.toHaveBeenCalled();

      fireEvent.click(button(text.make));
      await screen.findByRole('button', { name: text.open });
      expect(ask).toHaveBeenCalledWith('wbp_cons_2024', {
        version: viewOf().version,
        place: 'Kolkata',
        language: lang,
      });
      expect(tick(text.tick).disabled).toBe(true);
      fireEvent.click(button(text.open));
      await waitFor(() => {
        expect(document.querySelector('dialog[open]')).not.toBeNull();
      });
      expect(load).toHaveBeenCalledWith(LINK);
      await waitFor(() => {
        expect(tick(text.tick).disabled).toBe(false);
      });
      fireEvent.click(button(text.submit));
      expect(submitApplication).not.toHaveBeenCalled();

      fireEvent.click(tick(text.tick));
      await waitFor(() => {
        expect(tick(text.tick).checked).toBe(true);
      });
      expect(confirm).toHaveBeenCalledWith('wbp_cons_2024', BASE.id, 'pdf');
      fireEvent.click(button(text.submit));
      await waitFor(() => {
        expect(submitApplication).toHaveBeenCalledTimes(1);
      });
    },
  );

  it('TC-R1-153-73 a change of the place closes the tick and the submit again', async () => {
    const made = { ...BASE, state: 'made', opened: true, confirmed: true } as const;
    ask.mockResolvedValue({ status: 'ok', draft: made });
    confirm.mockResolvedValue(made);
    show();
    fill();
    fireEvent.click(button(T.en.make));
    fireEvent.click(await screen.findByRole('checkbox', { name: T.en.tick }));
    await waitFor(() => {
      expect(tick(T.en.tick).checked).toBe(true);
    });
    type('Howrah');
    expect(screen.queryByRole('checkbox', { name: T.en.tick })).toBeNull();
    expect(screen.getByText(T.en.changed)).toBeTruthy();
    fireEvent.click(button(T.en.submit));
    expect((await screen.findAllByText(T.en.error)).length).toBeGreaterThan(0);
    expect(submitApplication).not.toHaveBeenCalled();
  });

  it('TC-R1-153-73 a place that is not good asks for no draft', async () => {
    show();
    fireEvent.click(button(T.en.make));
    await waitFor(() => {
      expect(document.querySelector('.rb-errsum a')?.getAttribute('href')).toBe('#preview-place');
    });
    expect(ask).not.toHaveBeenCalled();
  });

  it('TC-R1-153-73 a refusal of the server at the submit closes the tick again', async () => {
    const made = { ...BASE, state: 'made', opened: true, confirmed: true } as const;
    ask.mockResolvedValue({ status: 'ok', draft: made });
    submitApplication.mockResolvedValue({ status: 'refused', code: 'draft_pdf_not_confirmed' });
    show();
    fill();
    fireEvent.click(button(T.en.make));
    fireEvent.click(await screen.findByRole('checkbox', { name: T.en.tick }));
    fireEvent.click(button(T.en.submit));
    expect((await screen.findAllByText(T.en.changed)).length).toBeGreaterThan(0);
    expect(screen.queryByRole('checkbox', { name: T.en.tick })).toBeNull();
  });

  it('TC-R1-153-73 no draft PDF in the view: the step is as before', async () => {
    const view = viewOf();
    delete view.draftPdf;
    show('en', view);
    expect(screen.queryByRole('button', { name: T.en.make })).toBeNull();
    fill();
    fireEvent.click(button(T.en.submit));
    await waitFor(() => {
      expect(submitApplication).toHaveBeenCalledTimes(1);
    });
  });

  it('TC-R1-153-74 a slow draft: the text, then the way out, and the PDF when it comes', async () => {
    vi.useFakeTimers();
    ask.mockResolvedValue({ status: 'ok', draft: BASE });
    read.mockResolvedValue(BASE);
    show();
    type('Kolkata');
    fireEvent.click(button(T.en.make));
    await act(() => vi.advanceTimersByTimeAsync(10));
    expect(screen.getByText(T.en.waiting)).toBeTruthy();
    await act(() => vi.advanceTimersByTimeAsync(30_000));
    expect(read.mock.calls.length).toBeLessThanOrEqual(15);
    expect(screen.getByText(T.en.slow)).toBeTruthy();
    const before = read.mock.calls.length;
    await act(() => vi.advanceTimersByTimeAsync(20_000));
    expect(read.mock.calls.length - before).toBeLessThanOrEqual(4);

    read.mockResolvedValue({ ...BASE, fallbackAllowed: true });
    await act(() => vi.advanceTimersByTimeAsync(6_000));
    expect(tick(T.en.pageTick).disabled).toBe(false);
    read.mockResolvedValue({ ...BASE, state: 'made' });
    await act(() => vi.advanceTimersByTimeAsync(6_000));
    expect(button(T.en.open)).toBeTruthy();
    expect(screen.queryByRole('checkbox', { name: T.en.pageTick })).toBeNull();
    const last = read.mock.calls.length;
    await act(() => vi.advanceTimersByTimeAsync(20_000));
    expect(read.mock.calls.length).toBe(last);
  });

  it('TC-R1-153-74 a failed draft: a text, "Try again" and the way out', async () => {
    ask.mockResolvedValue({
      status: 'ok',
      draft: { ...BASE, state: 'failed', fallbackAllowed: true },
    });
    confirm.mockResolvedValue({ ...BASE, state: 'failed', confirmed: true });
    show();
    fill();
    fireEvent.click(button(T.en.make));
    await screen.findByText(T.en.failed);
    fireEvent.click(tick(T.en.pageTick));
    await waitFor(() => {
      expect(tick(T.en.pageTick).checked).toBe(true);
    });
    expect(confirm).toHaveBeenCalledWith('wbp_cons_2024', BASE.id, 'preview');
    fireEvent.click(button(T.en.submit));
    await waitFor(() => {
      expect(submitApplication).toHaveBeenCalledTimes(1);
    });
    fireEvent.click(button(T.en.again));
    expect(ask).toHaveBeenCalledTimes(2);
  });

  it('TC-R1-153-112 a draft that is replaced while it waits: a new one can be made', async () => {
    vi.useFakeTimers();
    ask.mockResolvedValue({ status: 'ok', draft: BASE });
    read.mockResolvedValue('gone');
    show();
    type('Kolkata');
    fireEvent.click(button(T.en.make));
    await act(() => vi.advanceTimersByTimeAsync(10));
    await act(() => vi.advanceTimersByTimeAsync(3_000));
    expect(screen.getByText(T.en.changed)).toBeTruthy();
    expect(button(T.en.make)).toBeTruthy();
    const calls = read.mock.calls.length;
    await act(() => vi.advanceTimersByTimeAsync(20_000));
    expect(read.mock.calls.length).toBe(calls);
  });

  it.each([T.en.open, 'Download'])(
    'TC-R1-153-112 a draft that the server removed: "%s" gives way to a new draft',
    async (name) => {
      ask.mockResolvedValue({ status: 'ok', draft: { ...BASE, state: 'made' } });
      open.mockResolvedValue(undefined);
      read.mockResolvedValue('gone');
      show();
      type('Kolkata');
      fireEvent.click(button(T.en.make));
      fireEvent.click(await screen.findByRole('button', { name }));
      expect(await screen.findByText(T.en.changed)).toBeTruthy();
      expect(button(T.en.make)).toBeTruthy();
    },
  );

  it('TC-R1-153-112 no link and the draft is still there: the box says so and stays', async () => {
    const made = { ...BASE, state: 'made' as const };
    ask.mockResolvedValue({ status: 'ok', draft: made });
    open.mockResolvedValue(undefined);
    read.mockResolvedValue(made);
    show();
    type('Kolkata');
    fireEvent.click(button(T.en.make));
    fireEvent.click(await screen.findByRole('button', { name: T.en.open }));
    expect(await screen.findByText(T.en.noLoad)).toBeTruthy();
    expect(button(T.en.open)).toBeTruthy();
  });

  it.each(['gone', 'still there'] as const)(
    'TC-R1-153-112 the server refuses the tick, and the draft is %s',
    async (after) => {
      const draft = { ...BASE, state: 'made' as const, opened: true };
      ask.mockResolvedValue({ status: 'ok', draft });
      confirm.mockResolvedValue(undefined);
      read.mockResolvedValue(after === 'gone' ? 'gone' : draft);
      show();
      type('Kolkata');
      fireEvent.click(button(T.en.make));
      fireEvent.click(await screen.findByRole('checkbox', { name: T.en.tick }));
      if (after === 'gone') {
        expect(await screen.findByText(T.en.changed)).toBeTruthy();
        expect(button(T.en.make)).toBeTruthy();
        return;
      }
      await waitFor(() => {
        expect(read).toHaveBeenCalled();
        expect(tick(T.en.tick).checked).toBe(false);
      });
      expect(button(T.en.open)).toBeTruthy();
    },
  );

  it('TC-R1-153-113 a place that changes during the request makes the draft old', async () => {
    let answer: (result: Awaited<ReturnType<typeof ask>>) => void = () => undefined;
    ask.mockReturnValue(new Promise((resolve) => (answer = resolve)));
    show();
    type('Howra');
    fireEvent.click(button(T.en.make));
    await waitFor(() => {
      expect(ask).toHaveBeenCalledTimes(1);
    });
    type('Howrah');
    await act(async () => {
      answer({ status: 'ok', draft: { ...BASE, state: 'made' } });
      await Promise.resolve();
    });
    expect(await screen.findByText(T.en.changed)).toBeTruthy();
    expect(screen.queryByRole('button', { name: T.en.open })).toBeNull();
  });

  it('TC-R1-153-74 required: a failed draft has no way out', async () => {
    ask.mockResolvedValue({ status: 'ok', draft: { ...BASE, state: 'failed' } });
    show('en', viewOf({ draftPdf: { fallback: false } }));
    type('Kolkata');
    fireEvent.click(button(T.en.make));
    await screen.findByText(T.en.failed);
    expect(screen.queryByRole('checkbox', { name: T.en.pageTick })).toBeNull();
    expect(button(T.en.again)).toBeTruthy();
  });

  it('TC-R1-153-74 a PDF that does not load: "Download" goes to the link of the store', async () => {
    ask.mockResolvedValue({ status: 'ok', draft: { ...BASE, state: 'made' } });
    load.mockResolvedValue(undefined);
    show();
    type('Kolkata');
    fireEvent.click(button(T.en.make));
    fireEvent.click(await screen.findByRole('button', { name: T.en.open }));
    await screen.findByText(T.en.noLoad);
    expect(document.querySelector('dialog[open]')).toBeNull();
    expect(tick(T.en.tick).disabled).toBe(true);
    const assign = vi.fn();
    vi.stubGlobal('location', { href: window.location.href, assign });
    fireEvent.click(button('Download'));
    await waitFor(() => {
      expect(assign).toHaveBeenCalledWith(LINK);
    });
    vi.unstubAllGlobals();
    expect(tick(T.en.tick).disabled).toBe(false);
  });
});

describe('the calls of the draft PDF', () => {
  const PATH = '/candidate/v1/drives/wbp_cons_2024/application/draft-pdf';
  const BODY = { version: 3, place: 'Kolkata', language: 'en' } as const;
  const answer = (status: number, body: unknown) =>
    new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
  const mock = vi.fn<typeof fetch>();
  beforeEach(() => {
    vi.stubGlobal('fetch', mock);
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('TC-R1-153-74 ask: the state, the refusals of the submit, and each other answer', async () => {
    mock.mockResolvedValueOnce(answer(200, { ...BASE, more: 1 }));
    expect(await actual.askDraftPdf('wbp_cons_2024', BODY)).toEqual({ status: 'ok', draft: BASE });
    expect(mock.mock.calls[0]?.[0]).toBe(PATH);
    expect(mock.mock.calls[0]?.[1]?.body).toBe(JSON.stringify(BODY));
    for (const [status, body, expected] of [
      [401, {}, { status: 'unauthorized' }],
      [409, { error: 'draft_changed' }, { status: 'refused', code: 'draft_changed' }],
      [409, { error: 'application_submitted' }, { status: 'refused', code: 'draft_changed' }],
      [
        409,
        { error: 'upload_incomplete', slots: ['photo'] },
        { status: 'upload_incomplete', slots: ['photo'] },
      ],
      [422, { error: 'place_required' }, { status: 'refused', code: 'place_required' }],
      [503, { error: 'drive_unavailable' }, { status: 'unavailable' }],
      [200, { ...BASE, state: 'other' }, { status: 'failed' }],
      [500, {}, { status: 'failed' }],
    ] as const) {
      mock.mockResolvedValueOnce(answer(status, body));
      expect(await actual.askDraftPdf('wbp_cons_2024', BODY), String(status)).toEqual(expected);
    }
    mock.mockRejectedValueOnce(new Error('offline'));
    expect(await actual.askDraftPdf('wbp_cons_2024', BODY)).toEqual({ status: 'failed' });
  });

  it('TC-R1-153-74 read, open and confirm: the answer, or undefined', async () => {
    mock.mockResolvedValueOnce(answer(200, BASE));
    expect(await actual.readDraftPdf('wbp_cons_2024', BASE.id)).toEqual(BASE);
    mock.mockResolvedValueOnce(answer(200, { url: LINK, expiresAt: '' }));
    expect(await actual.openDraftPdf('wbp_cons_2024', BASE.id)).toBe(LINK);
    mock.mockResolvedValueOnce(answer(200, { ...BASE, confirmed: true }));
    expect(await actual.confirmDraftPdf('wbp_cons_2024', BASE.id, 'pdf')).toEqual({
      ...BASE,
      confirmed: true,
    });
    expect(mock.mock.calls.map(([url]) => url)).toEqual([
      `${PATH}/${BASE.id}`,
      `${PATH}/${BASE.id}/open`,
      `${PATH}/${BASE.id}/confirm`,
    ]);
    mock.mockResolvedValueOnce(answer(404, { error: 'draft_pdf_not_found' }));
    expect(await actual.readDraftPdf('wbp_cons_2024', BASE.id)).toBe('gone');
    for (const call of ['readDraftPdf', 'openDraftPdf'] as const) {
      mock.mockResolvedValueOnce(answer(409, { error: 'draft_pdf_not_ready' }));
      expect(await actual[call]('wbp_cons_2024', BASE.id)).toBeUndefined();
    }
  });
});
