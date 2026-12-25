// @vitest-environment jsdom
// R1-85: the upload of a document on the edit page. A change that makes a document necessary shows
// its upload row; with no file the page sends no OTP and no save. The API client, the PUT and
// next/navigation are mocks. The values are invented.
import type { DraftDocument, DraftView } from '@prb/application/form';
import { cleanup, fireEvent, render, waitFor } from '@testing-library/react';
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
  requestEditOtp: vi.fn(),
  verifyEditOtp: vi.fn(),
  saveEdit: vi.fn(),
  requestEditUploadLink: vi.fn(),
  confirmEditUpload: vi.fn(),
  requestUploadLink: vi.fn(),
  confirmUpload: vi.fn(),
}));
vi.mock('../components/apply/upload/put.js', () => ({ putFile: vi.fn() }));

const client = await import('../lib/candidate-api.client.js');
const put = await import('../components/apply/upload/put.js');
const { ApplyLive } = await import('../components/apply/ApplyLive.js');
const { EditForm } = await import('../components/apply/edit/EditForm.js');
type EditView = import('../lib/edit-view.js').EditView;

const requestEditOtp = vi.mocked(client.requestEditOtp);
const verifyEditOtp = vi.mocked(client.verifyEditOtp);
const saveEdit = vi.mocked(client.saveEdit);
const requestLink = vi.mocked(client.requestEditUploadLink);
const confirmLink = vi.mocked(client.confirmEditUpload);
const putFile = vi.mocked(put.putFile);

const CODE = 'wbp_cons_2024';
const SLOT = 'document.caste_cert';
const LIMITS = {
  contentTypes: ['application/pdf'],
  minBytes: 102400,
  maxBytes: 307200,
  widthPx: null,
  heightPx: null,
};
const DOCUMENTS: DraftDocument[] = [
  {
    slot: 'document.madhyamik_admit',
    label: { en: 'Madhyamik admit card', bn: 'মাধ্যমিক প্রবেশপত্র' },
    needed: true,
    requiredIf: null,
    limits: LIMITS,
  },
  {
    slot: SLOT,
    label: { en: 'Caste certificate', bn: 'জাতি শংসাপত্র' },
    needed: false,
    requiredIf: { op: 'in', field: 'category', values: ['C', 'T', 'O'] },
    limits: LIMITS,
  },
];
const UPLOAD = {
  slot: SLOT,
  sizeBytes: 204800,
  contentType: 'application/pdf',
  checkedAt: '2024-04-10T06:30:00.000Z',
};
const LINK = {
  uploadId: 'a'.repeat(26),
  slot: SLOT,
  method: 'PUT' as const,
  url: 'http://127.0.0.1:9000/b/k',
  headers: { 'Content-Type': 'application/pdf' },
  expiresAt: '2024-04-10T06:35:00.000Z',
};

function editView(changes: Partial<EditView> = {}): EditView {
  const base = draftView(CODE);
  const view: DraftView = {
    ...base,
    state: 'submitted',
    applicationNo: 'TE24000001',
    submittedAt: '2024-03-10T06:30:00.000Z',
    paymentState: 'not_required',
    place: 'Barasat',
    values: { ...base.values, category: 'G', class_x_year: 2011 },
    documents: DOCUMENTS,
  };
  return {
    applicationNo: 'TE24000001',
    version: 1,
    window: 'open',
    held: false,
    cancelled: false,
    editsUsed: 0,
    editsLeft: 1,
    opensAt: '2024-04-08T00:00:00+05:30',
    closesAt: '2024-04-14T23:59:59+05:30',
    maxEdits: 1,
    fields: ['category', 'class_x_year'],
    categoryChanges: [{ from: 'G', to: ['O'] }],
    uploads: [],
    view,
    ...changes,
  };
}

function page(edit: EditView, lang: 'en' | 'bn' = 'en') {
  return createElement(ApplyLive, null, createElement(EditForm, { lang, edit }));
}

function choose(container: HTMLElement, category: string): void {
  const select = container.querySelector<HTMLSelectElement>('select[name="category"]');
  if (select !== null) {
    fireEvent.change(select, { target: { value: category } });
    return;
  }
  const radio = container.querySelector(`input[name="category"][value="${category}"]`);
  if (radio === null) throw new Error('no category');
  fireEvent.click(radio);
}

const table = (container: HTMLElement) =>
  container.querySelector('#rb-edit-form table.rb-doctable');
const rows = (container: HTMLElement) =>
  Array.from(table(container)?.querySelectorAll('tbody th') ?? [], (head) => head.textContent);

function button(container: HTMLElement, text: string): HTMLButtonElement {
  const found = [...container.querySelectorAll('button')].find(
    (item) => item.textContent.trim() === text,
  );
  if (found === undefined) throw new Error(`no button ${text}`);
  return found;
}

function chooseFile(container: HTMLElement): void {
  const input = container.querySelector<HTMLInputElement>(`input[name="${SLOT}"]`);
  if (input === null) throw new Error('no chooser');
  const file = new File([new Uint8Array(204800)], 'my-cert.pdf', { type: 'application/pdf' });
  fireEvent.change(input, { target: { files: [file] } });
}

beforeEach(() => {
  requestEditOtp.mockResolvedValue({
    ok: true,
    value: { expiresInSeconds: 600, resendAfterSeconds: 60 },
  });
  requestLink.mockResolvedValue({ status: 'ok', link: LINK });
  putFile.mockResolvedValue('ok');
  confirmLink.mockResolvedValue({ status: 'ok', version: 1 });
});

afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});

describe('the upload of a document on the edit page', () => {
  it('TC-R1-85-22 the row shows only while the change needs the document', () => {
    const { container } = render(page(editView()));
    expect(table(container)).toBeNull();
    choose(container, 'O');
    // A document of the submitted application has no row.
    expect(rows(container)).toEqual(['Caste certificate']);
    expect(container.textContent).toContain(
      'This change needs a document. Upload it, then save your changes.',
    );
    expect(table(container)?.textContent).toContain('Not uploaded');
    choose(container, 'G');
    expect(table(container)).toBeNull();
  });

  it('TC-R1-85-22 a file of the view shows as uploaded, with no download before the save', () => {
    const { container } = render(page(editView({ uploads: [UPLOAD] })));
    expect(table(container)).toBeNull();
    choose(container, 'O');
    const text = table(container)?.textContent ?? '';
    expect(text).toContain('Uploaded');
    expect(text).toContain('Replace');
    expect(text).not.toContain('Download');
  });

  it.each([
    ['en', 'Send OTP', 'Add: Caste certificate'],
    ['bn', 'ওটিপি পাঠান', 'যোগ করুন: জাতি শংসাপত্র'],
  ] as const)(
    'TC-R1-85-22 (%s) with no file Send OTP sends nothing and links to the row',
    async (lang, send, message) => {
      const { container } = render(page(editView(), lang));
      choose(container, 'O');
      fireEvent.click(button(container, send));
      const link = container.querySelector<HTMLAnchorElement>('.rb-errsum a');
      expect(link?.textContent).toBe(message);
      expect(link?.getAttribute('href')).toBe(`#rb-upload-${SLOT}`);
      expect(requestEditOtp).not.toHaveBeenCalled();
      const summary = container.querySelector('.rb-errsum');
      expect(document.activeElement).toBe(summary);
      // A second press puts the focus on the summary again.
      link?.focus();
      fireEvent.click(button(container, send));
      await waitFor(() => {
        expect(document.activeElement).toBe(container.querySelector('.rb-errsum'));
      });
      // The change is gone: the error is gone.
      choose(container, 'G');
      expect(container.querySelector('.rb-errsum')).toBeNull();
    },
  );

  it('TC-R1-85-22 with no file Save changes sends nothing', async () => {
    const { container } = render(page(editView()));
    fireEvent.click(button(container, 'Send OTP'));
    await waitFor(() => {
      expect(container.querySelectorAll('.rb-otp input')).toHaveLength(12);
    });
    for (const box of container.querySelectorAll<HTMLInputElement>('.rb-otp input'))
      box.value = '1';
    choose(container, 'O');
    fireEvent.click(button(container, 'Save changes'));
    await waitFor(() => {
      expect(container.querySelector('.rb-errsum a')?.textContent).toBe('Add: Caste certificate');
    });
    expect(verifyEditOtp).not.toHaveBeenCalled();
    expect(saveEdit).not.toHaveBeenCalled();
  });

  it('TC-R1-85-23 the upload sends the version and the changes of the page; then Send OTP works', async () => {
    const { container } = render(page(editView()));
    choose(container, 'O');
    fireEvent.click(button(container, 'Send OTP'));
    chooseFile(container);
    await waitFor(() => {
      expect(table(container)?.textContent).toContain('Uploaded');
    });
    const [code, edit, file] = requestLink.mock.calls[0] ?? [];
    expect([code, edit]).toEqual([CODE, { version: 1, changes: { category: 'O' } }]);
    expect(file).toMatchObject({ slot: SLOT, contentType: 'application/pdf', sizeBytes: 204800 });
    expect(JSON.stringify(requestLink.mock.calls)).not.toContain('my-cert');
    expect(confirmLink).toHaveBeenCalledWith(CODE, LINK.uploadId, 1);
    expect(client.requestUploadLink).not.toHaveBeenCalled();
    expect(client.confirmUpload).not.toHaveBeenCalled();
    expect(router.refresh).toHaveBeenCalled();
    // The error of the missing file is gone, and the OTP can go.
    expect(container.querySelector('.rb-errsum')).toBeNull();
    fireEvent.click(button(container, 'Send OTP'));
    await waitFor(() => {
      expect(requestEditOtp).toHaveBeenCalledTimes(1);
    });
  });

  it('TC-R1-85-23 application_changed and a closed window show the notice and load the view', async () => {
    const cases = [
      ['application_changed', 'Your application changed in another window.'],
      ['edit_window_closed', 'You cannot edit this application.'],
    ] as const;
    for (const [code, text] of cases) {
      const refused = {
        status: 'answer' as const,
        answer: { status: 409, code },
        issues: [],
      };
      for (const step of ['link', 'confirm'] as const) {
        router.refresh.mockReset();
        if (step === 'link') requestLink.mockResolvedValueOnce(refused);
        else confirmLink.mockResolvedValueOnce(refused);
        const { container } = render(page(editView()));
        choose(container, 'O');
        chooseFile(container);
        await waitFor(() => {
          expect(container.querySelector('#rb-edit-notice')?.textContent).toContain(text);
        });
        expect(document.activeElement?.id).toBe('rb-edit-notice');
        expect(router.refresh).toHaveBeenCalledTimes(1);
        expect(container.textContent).not.toContain(code);
        cleanup();
      }
    }
  });

  it('TC-R1-85-23 another refusal of the edit shows its text in the row; a wrong answer is marked', async () => {
    requestLink.mockResolvedValueOnce({
      status: 'answer',
      answer: { status: 422, code: 'draft_invalid' },
      issues: [
        {
          path: 'values.class_x_year',
          fieldId: 'class_x_year',
          code: 'below_min',
          params: { min: 1970 },
        },
      ],
    });
    const { container } = render(page(editView()));
    choose(container, 'O');
    chooseFile(container);
    await waitFor(() => {
      expect(table(container)?.textContent).toContain('Check the marked answers.');
    });
    expect(container.querySelector('.rb-errsum a')?.getAttribute('href')).toContain('class_x_year');
    expect(router.refresh).not.toHaveBeenCalled();
    expect(container.textContent).not.toContain('draft_invalid');
  });

  it('TC-R1-85-23 a refusal of the file and of the storage shows its text, never the code', async () => {
    const cases = [
      [{ status: 'refused', code: 'too_many_uploads' }, 'too_many_uploads'],
      [{ status: 'refused', code: 'document_not_needed' }, 'document_not_needed'],
      [{ status: 'unavailable' }, 'storage_unavailable'],
      [{ status: 'network' }, 'network'],
      [{ status: 'failed' }, 'failed'],
    ] as const;
    for (const lang of ['en', 'bn'] as const) {
      const { uploadErrorText } = await import('../components/apply/upload/messages.js');
      for (const [result, code] of cases) {
        requestLink.mockResolvedValueOnce(result);
        const { container } = render(page(editView(), lang));
        choose(container, 'O');
        chooseFile(container);
        const text = uploadErrorText(lang, code, { title: '', limits: LIMITS });
        await waitFor(() => {
          expect(table(container)?.querySelector('.rb-error-msg')?.textContent).toBe(text);
        });
        cleanup();
      }
    }
  });

  /** Fills the 12 boxes after an accepted "Send OTP". */
  const typeCodes = async (container: HTMLElement): Promise<void> => {
    await waitFor(() => {
      expect(container.querySelectorAll('.rb-otp input')).toHaveLength(12);
    });
    for (const box of container.querySelectorAll<HTMLInputElement>('.rb-otp input'))
      box.value = '1';
  };

  /** A PUT that ends when the test says so. */
  const heldPut = (): ((result: 'ok' | 'failed') => void) => {
    let end: (result: 'ok' | 'failed') => void = () => undefined;
    putFile.mockReturnValueOnce(
      new Promise((resolve) => {
        end = resolve;
      }),
    );
    return (result) => {
      end(result);
    };
  };

  it.each([
    ['en', 'Send OTP', 'Save changes', 'Wait until this file is uploaded: Caste certificate'],
    [
      'bn',
      'ওটিপি পাঠান',
      'পরিবর্তন সংরক্ষণ করুন',
      'এই ফাইলটির আপলোড শেষ হওয়া পর্যন্ত অপেক্ষা করুন: জাতি শংসাপত্র',
    ],
  ] as const)(
    'TC-R1-85-26 (%s) Save changes sends nothing while a new file replaces the old one',
    async (lang, sendText, saveText, message) => {
      verifyEditOtp.mockResolvedValue({ ok: true, value: { verificationToken: 'v'.repeat(43) } });
      saveEdit.mockResolvedValue({ ok: true, value: { version: 2 } } as never);
      const { container } = render(page(editView({ uploads: [UPLOAD] }), lang));
      choose(container, 'O');
      fireEvent.click(button(container, sendText));
      await typeCodes(container);
      const end = heldPut();
      chooseFile(container);
      await waitFor(() => {
        expect(putFile).toHaveBeenCalledTimes(1);
      });
      fireEvent.click(button(container, saveText));
      const link = container.querySelector<HTMLAnchorElement>('.rb-errsum a');
      expect(link?.textContent).toBe(message);
      expect(link?.getAttribute('href')).toBe(`#rb-upload-${SLOT}`);
      expect(verifyEditOtp).not.toHaveBeenCalled();
      expect(saveEdit).not.toHaveBeenCalled();
      // The new file is there: the text goes, and the save works.
      end('ok');
      await waitFor(() => {
        expect(container.querySelector('.rb-errsum')).toBeNull();
      });
      expect(confirmLink).toHaveBeenCalledTimes(1);
      fireEvent.click(button(container, saveText));
      await waitFor(() => {
        expect(saveEdit).toHaveBeenCalledTimes(1);
      });
    },
  );

  it('TC-R1-85-26 a change that no longer needs the file does not wait for its upload', async () => {
    verifyEditOtp.mockResolvedValue({ ok: true, value: { verificationToken: 'v'.repeat(43) } });
    saveEdit.mockResolvedValue({ ok: true, value: { version: 2 } } as never);
    const { container } = render(page(editView({ uploads: [UPLOAD] })));
    choose(container, 'O');
    fireEvent.click(button(container, 'Send OTP'));
    await typeCodes(container);
    heldPut();
    chooseFile(container);
    await waitFor(() => {
      expect(putFile).toHaveBeenCalledTimes(1);
    });
    choose(container, 'G');
    const year = container.querySelector<HTMLInputElement>('[name="class_x_year"]');
    if (year === null) throw new Error('no year');
    fireEvent.change(year, { target: { value: '2012' } });
    fireEvent.click(button(container, 'Save changes'));
    await waitFor(() => {
      expect(saveEdit).toHaveBeenCalledTimes(1);
    });
  });

  it('TC-R1-85-26 no new file can come in while a save runs', async () => {
    type Verified = Awaited<ReturnType<typeof client.verifyEditOtp>>;
    let refuse: (result: Verified) => void = () => undefined;
    verifyEditOtp.mockReturnValueOnce(
      new Promise((resolve) => {
        refuse = resolve;
      }),
    );
    const { container } = render(page(editView({ uploads: [UPLOAD] })));
    choose(container, 'O');
    fireEvent.click(button(container, 'Send OTP'));
    await typeCodes(container);
    fireEvent.click(button(container, 'Save changes'));
    const chooser = () => container.querySelector<HTMLInputElement>(`input[name="${SLOT}"]`);
    await waitFor(() => {
      expect(chooser()?.disabled).toBe(true);
    });
    // A file window that was open before the save gives nothing.
    chooseFile(container);
    expect(requestLink).not.toHaveBeenCalled();
    // A refused save: the chooser works again.
    refuse({
      ok: false,
      answer: { status: 422, code: 'otp_invalid' },
      issues: [],
    });
    await waitFor(() => {
      expect(chooser()?.disabled).toBe(false);
    });
  });

  it('TC-R1-85-27 the upload of 1 of 2 missing files does not move the focus', async () => {
    const second = {
      ...(DOCUMENTS[1] as DraftDocument),
      slot: 'document.income_cert',
      label: { en: 'Income certificate', bn: 'আয়ের শংসাপত্র' },
    };
    const edit = editView();
    const two = { ...edit, view: { ...edit.view, documents: [...DOCUMENTS, second] } };
    const { container } = render(page(two));
    choose(container, 'O');
    fireEvent.click(button(container, 'Send OTP'));
    expect(container.querySelectorAll('.rb-errsum a')).toHaveLength(2);
    const other = container.querySelector<HTMLInputElement>('input[name="document.income_cert"]');
    other?.focus();
    expect(document.activeElement).toBe(other);
    chooseFile(container);
    await waitFor(() => {
      expect(table(container)?.textContent).toContain('Uploaded');
    });
    expect(document.activeElement).toBe(other);
    // The next press shows only the file that is still missing.
    fireEvent.click(button(container, 'Send OTP'));
    const links = [...container.querySelectorAll('.rb-errsum a')].map((link) => link.textContent);
    expect(links).toEqual(['Add: Income certificate']);
    expect(requestEditOtp).not.toHaveBeenCalled();
  });
});
