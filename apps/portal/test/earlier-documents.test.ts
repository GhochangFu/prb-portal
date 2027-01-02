// @vitest-environment jsdom
// R1-172 in the portal: the box of a document of an earlier application on the upload step (test
// drive `cert_test`). The API client and next/navigation are mocks. The candidate is invented.
import type { DraftView } from '@prb/application/form';
import { act, cleanup, fireEvent, render, waitFor, within } from '@testing-library/react';
import { createElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { certificateView, detailsOf } from './certificates-view.js';

const router = vi.hoisted(() => ({ refresh: vi.fn(), push: vi.fn(), replace: vi.fn() }));
vi.mock('next/navigation', () => ({ useRouter: () => router }));
vi.mock('../lib/candidate-api.client.js', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  saveDraftSection: vi.fn(),
  requestUploadLink: vi.fn(),
  confirmUpload: vi.fn(),
  loadFileLink: vi.fn(),
  loadStoredFile: vi.fn(),
  loadEarlierDocuments: vi.fn(),
  loadEarlierLink: vi.fn(),
  applyEarlierDocument: vi.fn(),
}));

const client = await import('../lib/candidate-api.client.js');
const { ApplyLive } = await import('../components/apply/ApplyLive.js');
const { UploadStep } = await import('../components/apply/upload/UploadStep.js');
const { ReadOnlyFiles } = await import('../components/apply/upload/ReadOnlyFiles.js');

const save = vi.mocked(client.saveDraftSection);
const load = vi.mocked(client.loadEarlierDocuments);
const link = vi.mocked(client.loadEarlierLink);
const use = vi.mocked(client.applyEarlierDocument);

const OBC = 'document.obc_certificate';
const RENEWED = 'document.obc_renewed_certificate';
const MADHYAMIK = 'document.madhyamik';
const NO = 'TT260000001';
const COPIED = detailsOf('obc', '2026-05-12');

const offerOf = (slot: string, details: Record<string, unknown> = {}, applicationNo = NO) => ({
  slot,
  applicationNo,
  contentType: 'image/jpeg',
  details,
});
const BOTH = [offerOf(MADHYAMIK), offerOf(OBC, COPIED)];

const step = (view: DraftView, lang: 'en' | 'bn' = 'en') =>
  createElement(ApplyLive, null, createElement(UploadStep, { lang, view }));
const draft = () => certificateView('OBC');

function row(container: HTMLElement, slot: string): HTMLElement {
  const input = container.querySelector(`input[name="${slot}"]`);
  const found = input?.closest('tr');
  if (found === null || found === undefined) throw new Error(`no row of ${slot}`);
  return found;
}
const press = (container: HTMLElement, slot: string, name: RegExp): void => {
  fireEvent.click(within(row(container, slot)).getByRole('button', { name }));
};
const valueOf = (container: HTMLElement, id: string) =>
  container.querySelector<HTMLInputElement>(`[id="${id}"]`)?.value;
const type = (container: HTMLElement, id: string, value: string): void => {
  const input = container.querySelector(`[id="${id}"]`);
  if (input === null) throw new Error(`no field ${id}`);
  fireEvent.change(input, { target: { value } });
};
/** The page with the offers of an OBC candidate. */
async function shown(offers = BOTH, view = draft()) {
  load.mockResolvedValue(offers);
  const page = render(step(view));
  await waitFor(() => {
    expect(page.container.querySelectorAll('[data-earlier]')).toHaveLength(offers.length);
  });
  return page;
}

beforeEach(() => {
  vi.clearAllMocks();
  load.mockResolvedValue([]);
});
afterEach(cleanup);

describe('R1-172 the box of an earlier document', () => {
  it('TC-R1-172-33 no offer: the page is as before, and a view that is not open asks nothing', async () => {
    const { container } = render(step(draft()));
    await waitFor(() => {
      expect(load).toHaveBeenCalledTimes(1);
    });
    expect(container.querySelector('[data-earlier]')).toBeNull();
    expect(container.textContent).not.toContain('earlier');
    expect(row(container, OBC).textContent).toContain('Not uploaded');
    expect(row(container, OBC).textContent).toContain('Choose file');
    cleanup();
    load.mockClear();
    const view = certificateView('OBC', {}, { submitted: true });
    render(createElement(ReadOnlyFiles, { lang: 'en', view }));
    expect(load).not.toHaveBeenCalled();
  });

  it('TC-R1-172-33 each needed document has a file: no request', () => {
    render(step(certificateView('OBC', COPIED, { files: [OBC, MADHYAMIK] })));
    expect(load).not.toHaveBeenCalled();
  });

  it('TC-R1-172-34 the text, the details and the buttons, in English and Bengali', async () => {
    const { container } = await shown();
    const text = row(container, OBC).textContent;
    expect(text).toContain(`You uploaded this document for application ${NO}.`);
    expect(text).toContain('No. TEST/obc/1 | 12-05-2026 | Test Office');
    expect(text).toContain('Upload a new one');
    expect(within(row(container, OBC)).getByRole('button', { name: /^View OBC/ })).toBeTruthy();
    expect(row(container, MADHYAMIK).querySelector('.rb-earlier-details')).toBeNull();
    expect(row(container, OBC).querySelectorAll('input[type="file"]')).toHaveLength(1);
    cleanup();
    const bengali = render(step(draft(), 'bn')).container;
    await waitFor(() => {
      expect(row(bengali, OBC).textContent).toContain('আগেরটি ব্যবহার করুন');
    });
    expect(row(bengali, OBC).textContent).toContain('নং TEST/obc/1 | ১২-০৫-২০২৬ | Test Office');
  });

  it('TC-R1-172-34, 45 use: the version, the copied details, the file, the focus and the next save', async () => {
    const { container, rerender } = await shown();
    const next = certificateView('OBC', COPIED, { version: 3, files: [OBC] });
    use.mockResolvedValue({ status: 'ok', view: next });
    within(row(container, OBC))
      .getByRole('button', { name: /^Use the earlier one/ })
      .focus();
    press(container, OBC, /^Use the earlier one/);
    await waitFor(() => {
      expect(row(container, OBC).textContent).toContain('Uploaded');
    });
    expect(use).toHaveBeenCalledExactlyOnceWith('cert_test', OBC, {
      version: 2,
      applicationNo: NO,
    });
    expect(save).not.toHaveBeenCalled();
    expect(valueOf(container, 'obc_no')).toBe('TEST/obc/1');
    expect(valueOf(container, 'obc_date-year')).toBe('2026');
    expect(row(container, OBC).contains(document.activeElement)).toBe(true);
    await waitFor(() => {
      expect(container.querySelector('#rb-apply-live')?.textContent).toBe(
        'The earlier document is added. Check the details.',
      );
    });
    // The offers load again for the other documents.
    await waitFor(() => {
      expect(load).toHaveBeenCalledTimes(2);
    });
    // The old view of the server comes late: the copied details stay.
    rerender(step(draft()));
    expect(valueOf(container, 'obc_no')).toBe('TEST/obc/1');
    save.mockResolvedValue({ status: 'saved', view: next, step: null } as never);
    type(container, 'obc_authority', 'Other Office');
    fireEvent.click(within(container).getByRole('button', { name: /Save draft/ }));
    await waitFor(() => {
      expect(save).toHaveBeenCalledTimes(1);
    });
    expect(save.mock.calls[0]?.[2]).toEqual({
      version: 3,
      values: { ...COPIED, obc_authority: 'Other Office' },
    });
  });

  it('TC-R1-172-37 an old certificate: the renewed one shows at once, and its offer loads', async () => {
    const old = detailsOf('obc', '2025-05-12');
    const { container } = await shown([offerOf(OBC, old)]);
    expect(container.querySelector(`input[name="${RENEWED}"]`)).toBeNull();
    load.mockResolvedValue([offerOf(RENEWED, detailsOf('obc_renewed', '2026-02-01'))]);
    use.mockResolvedValue({
      status: 'ok',
      view: certificateView('OBC', old, { version: 3, files: [OBC] }),
    });
    press(container, OBC, /^Use the earlier one/);
    await waitFor(() => {
      expect(row(container, RENEWED).textContent).toContain('Use the earlier one');
    });
  });

  it('TC-R1-172-36 typed details of another document stay: a good, a wrong and a late value', async () => {
    const old = detailsOf('obc', '2025-05-12');
    const view = certificateView('OBC', old, { files: [MADHYAMIK] });
    const { container } = await shown([offerOf(OBC, COPIED)], view);
    type(container, 'obc_renewed_no', 'TYPED/1');
    type(container, 'obc_renewed_date-day', '99');
    type(container, 'obc_renewed_date-month', '01');
    type(container, 'obc_renewed_date-year', '2026');
    type(container, 'obc_no', 'GOES AWAY');
    const savedView = certificateView('OBC', { ...old, obc_no: 'GOES AWAY' }, { version: 3 });
    save.mockResolvedValue({ status: 'saved', view: savedView, step: null } as never);
    let answer: (value: Awaited<ReturnType<typeof use>>) => void = () => undefined;
    use.mockReturnValue(
      new Promise((resolve) => {
        answer = resolve;
      }),
    );
    press(container, OBC, /^Use the earlier one/);
    await waitFor(() => {
      expect(use).toHaveBeenCalledTimes(1);
    });
    expect(use.mock.calls[0]?.[2]).toEqual({ version: 3, applicationNo: NO });
    type(container, 'obc_renewed_authority', 'Late Office');
    const copied = { ...detailsOf('obc', '2025-06-13'), obc_renewed_no: 'TYPED/1' };
    await act(async () => {
      answer({
        status: 'ok',
        view: certificateView('OBC', copied, { version: 4, files: [MADHYAMIK, OBC] }),
      });
      await Promise.resolve();
    });
    expect(valueOf(container, 'obc_no')).toBe('TEST/obc/1');
    expect(valueOf(container, 'obc_date-month')).toMatch(/^0?6$/);
    expect(valueOf(container, 'obc_renewed_no')).toBe('TYPED/1');
    expect(valueOf(container, 'obc_renewed_date-day')).toBe('99');
    expect(valueOf(container, 'obc_renewed_authority')).toBe('Late Office');
  });

  it('TC-R1-172-36 the save of the typed details fails: no copy', async () => {
    const { container } = await shown();
    type(container, 'obc_no', 'TYPED/1');
    save.mockResolvedValue({ status: 'unavailable' });
    press(container, OBC, /^Use the earlier one/);
    await waitFor(() => {
      expect(
        container.querySelector('.rb-notice-danger [role="alert"], [role="alert"]'),
      ).toBeTruthy();
    });
    expect(use).not.toHaveBeenCalled();
    expect(valueOf(container, 'obc_no')).toBe('TYPED/1');
    await waitFor(() => {
      expect(
        within(row(container, OBC))
          .getByRole('button', { name: /^Use the earlier one/ })
          .getAttribute('aria-disabled'),
      ).toBe('false');
    });
  });

  it.each([
    [{ status: 'gone' }, 'The earlier document is not available now. Upload a new one.', false, 1],
    [
      { status: 'refused', code: 'earlier_document_changed' },
      'You have a newer application with this document. Check it again.',
      true,
      2,
    ],
    [{ status: 'refused', code: 'draft_changed' }, 'changed in another window', true, 2],
    [{ status: 'refused', code: 'application_submitted' }, /\S/, true, 1],
    [{ status: 'refused', code: 'too_many_uploads' }, 'Too many uploads', true, 1],
    [{ status: 'unavailable' }, /\S/, true, 1],
    [{ status: 'network' }, /\S/, true, 1],
    [{ status: 'failed' }, /\S/, true, 1],
  ] as const)('TC-R1-172-46 the answer %j', async (result, text, stays, loads) => {
    const { container } = await shown();
    use.mockResolvedValue(result);
    const button = within(row(container, OBC)).getByRole('button', { name: /^Use the earlier/ });
    button.focus();
    fireEvent.click(button);
    // 2 presses: 1 request.
    fireEvent.click(button);
    await waitFor(() => {
      expect(row(container, OBC).querySelector('.rb-error-msg')?.textContent).toMatch(text);
    });
    expect(use).toHaveBeenCalledTimes(1);
    expect(row(container, OBC).hasAttribute('data-earlier')).toBe(stays);
    expect(row(container, MADHYAMIK).hasAttribute('data-earlier')).toBe(true);
    expect(row(container, OBC).contains(document.activeElement)).toBe(true);
    await waitFor(() => {
      expect(load).toHaveBeenCalledTimes(loads);
    });
  });

  it('TC-R1-174-33 an earlier PDF that needs a password: its own text, and the box goes away', async () => {
    const { container } = await shown();
    use.mockResolvedValue({ status: 'password_protected' });
    const button = within(row(container, OBC)).getByRole('button', { name: /^Use the earlier/ });
    button.focus();
    fireEvent.click(button);
    const text = 'This PDF has a password. Upload a copy that opens without a password.';
    await waitFor(() => {
      expect(row(container, OBC).querySelector('.rb-error-msg')?.textContent).toBe(text);
    });
    await waitFor(() => {
      expect(document.querySelector('#rb-apply-live')?.textContent).toBe(text);
    });
    expect(row(container, OBC).hasAttribute('data-earlier')).toBe(false);
    expect(row(container, OBC).contains(document.activeElement)).toBe(true);
  });

  it('TC-R1-174-33 the client reads the code of the 422', async () => {
    const real = await vi.importActual<typeof client>('../lib/candidate-api.client.js');
    const fetched = vi.fn();
    vi.stubGlobal('fetch', fetched);
    try {
      for (const [body, status] of [
        [{ error: 'file_invalid', code: 'password_protected', params: {} }, 'password_protected'],
        [{ error: 'file_invalid', code: 'checksum_mismatch', params: {} }, 'gone'],
        [{ error: 'draft_too_large', code: 'password_protected' }, 'gone'],
        [[], 'gone'],
      ] as const) {
        fetched.mockResolvedValueOnce(Response.json(body, { status: 422 }));
        const sent = { version: 1, applicationNo: NO };
        expect(await real.applyEarlierDocument('cert_test', OBC, sent)).toEqual({ status });
      }
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('TC-R1-172-51 a new view or an empty load takes the box away: the row keeps the focus', async () => {
    const { container, rerender } = await shown();
    const button = () =>
      within(row(container, OBC)).getByRole('button', { name: /^Use the earlier/ });
    button().focus();
    // The answer was lost, and the next view of the server has the file.
    rerender(step(certificateView('OBC', COPIED, { version: 3, files: [OBC] })));
    expect(row(container, OBC).textContent).toContain('Uploaded');
    expect(row(container, OBC).contains(document.activeElement)).toBe(true);
    cleanup();

    const second = await shown();
    load.mockResolvedValue([]);
    use.mockResolvedValue({ status: 'refused', code: 'earlier_document_changed' });
    const other = within(row(second.container, OBC)).getByRole('button', { name: /^Use/ });
    other.focus();
    fireEvent.click(other);
    await waitFor(() => {
      expect(second.container.querySelector('[data-earlier]')).toBeNull();
    });
    expect(row(second.container, OBC).contains(document.activeElement)).toBe(true);
  });

  it('TC-R1-172-44 the window closed before the press: the page loads again', async () => {
    const { container } = await shown();
    use.mockResolvedValue({ status: 'refused', code: 'drive_not_open' });
    press(container, OBC, /^Use the earlier one/);
    await waitFor(() => {
      expect(router.refresh).toHaveBeenCalledTimes(1);
    });
  });

  it('TC-R1-172-46 a failed file, then the earlier one: the error goes away', async () => {
    const { container } = await shown();
    const input = row(container, OBC).querySelector('input');
    if (input === null) throw new Error('no chooser');
    fireEvent.change(input, {
      target: { files: [new File(['x'], 'a.txt', { type: 'text/plain' })] },
    });
    expect(row(container, OBC).querySelector('.rb-error-msg')).toBeTruthy();
    expect(row(container, OBC).textContent).toContain('Use the earlier one');
    use.mockResolvedValue({
      status: 'ok',
      view: certificateView('OBC', COPIED, { version: 3, files: [OBC] }),
    });
    press(container, OBC, /^Use the earlier one/);
    await waitFor(() => {
      expect(row(container, OBC).textContent).toContain('Uploaded');
    });
    expect(row(container, OBC).querySelector('.rb-error-msg')).toBeNull();
  });

  it('TC-R1-172-34 View: the file of the application of the box; another number shows no file', async () => {
    HTMLDialogElement.prototype.showModal = function open() {
      this.open = true;
    };
    HTMLDialogElement.prototype.close = function close() {
      this.open = false;
    };
    const { container } = await shown();
    const stored = vi.mocked(client.loadStoredFile);
    link.mockResolvedValue({ url: 'http://127.0.0.1:9000/b/k', applicationNo: NO });
    stored.mockResolvedValue(undefined);
    press(container, OBC, /^View/);
    await waitFor(() => {
      expect(container.querySelector('dialog')?.textContent).toContain('Try again');
    });
    expect(link).toHaveBeenCalledExactlyOnceWith('cert_test', OBC);
    expect(stored).toHaveBeenCalledTimes(1);
    link.mockResolvedValue({ url: 'http://127.0.0.1:9000/b/k', applicationNo: 'TT260000002' });
    fireEvent.click(within(container).getByRole('button', { name: 'Try again' }));
    await waitFor(() => {
      expect(container.querySelector('dialog')).toBeNull();
    });
    expect(stored).toHaveBeenCalledTimes(1);
    expect(row(container, OBC).textContent).toContain('You have a newer application');
    link.mockResolvedValue('gone');
    press(container, OBC, /^View/);
    await waitFor(() => {
      expect(row(container, OBC).textContent).toContain('not available now');
    });
    expect(row(container, OBC).hasAttribute('data-earlier')).toBe(false);
  });
});
