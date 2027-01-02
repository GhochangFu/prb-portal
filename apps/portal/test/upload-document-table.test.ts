// @vitest-environment jsdom
// The document table of the upload step (R1-60, revamp §8.6): each document of the drive with the
// "Needed because" text, the file rules, the status and the action; the file name of this page or
// the generated name after a reload; "Download" with a new short link at each click (P17). The
// calls of the API are mocks, as in upload-step.test.ts.
import type { DraftDocument, DraftFile, DraftView, SlotLimits } from '@prb/application/form';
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
  requestUploadLink: vi.fn(),
  confirmUpload: vi.fn(),
  loadFileLink: vi.fn(),
}));
vi.mock('../components/apply/upload/put.js', () => ({ putFile: vi.fn() }));

const client = await import('../lib/candidate-api.client.js');
const put = await import('../components/apply/upload/put.js');
const { ApplyLive } = await import('../components/apply/ApplyLive.js');
const { DocumentTable } = await import('../components/apply/upload/DocumentTable.js');
const { fileRulesText, chipsOf, cautionOf, cropCautionOf } =
  await import('../components/apply/upload/file-rules.js');
const { shownFileName } = await import('../components/apply/upload/file-name.js');

const requestUploadLink = vi.mocked(client.requestUploadLink);
const confirmUpload = vi.mocked(client.confirmUpload);
const loadFileLink = vi.mocked(client.loadFileLink);
const putFile = vi.mocked(put.putFile);

const CODE = 'wbp_cons_2024';
const PDF_ONLY: SlotLimits = {
  contentTypes: ['application/pdf'],
  minBytes: 102400,
  maxBytes: 307200,
  widthPx: null,
  heightPx: null,
};
const PDF_JPEG: SlotLimits = {
  contentTypes: ['application/pdf', 'image/jpeg'],
  minBytes: 51200,
  maxBytes: 512000,
  widthPx: null,
  heightPx: null,
};
// The 4 documents of t_docs_2024 (e2e/profile/drives/upload-world.ts) for P1 (category G).
const DOCUMENTS: DraftDocument[] = [
  {
    slot: 'document.madhyamik_admit',
    label: { en: 'Madhyamik admit card', bn: 'মাধ্যমিক প্রবেশপত্র' },
    needed: true,
    requiredIf: null,
    limits: PDF_ONLY,
  },
  {
    slot: 'document.caste_cert',
    label: { en: 'Caste certificate', bn: 'জাতি শংসাপত্র' },
    needed: false,
    requiredIf: { op: 'in', field: 'category', values: ['C', 'T', 'O'] },
    limits: PDF_ONLY,
  },
  {
    slot: 'document.msp_cert',
    label: { en: 'MSP certificate', bn: 'এমএসপি শংসাপত্র' },
    needed: false,
    requiredIf: { op: 'is_true', field: 'msp' },
    limits: PDF_ONLY,
  },
  {
    slot: 'document.exsm_cert',
    label: {
      en: 'Ex-serviceman discharge certificate',
      bn: 'প্রাক্তন সেনাকর্মীর ডিসচার্জ শংসাপত্র',
    },
    needed: false,
    requiredIf: { op: 'eq', field: 'service_group', value: 'E' },
    limits: PDF_JPEG,
  },
];
const LINK = {
  uploadId: 'a'.repeat(26),
  slot: 'document.caste_cert',
  method: 'PUT' as const,
  url: 'http://127.0.0.1:9000/b/k',
  headers: { 'Content-Type': 'application/pdf' },
  expiresAt: '2024-03-10T06:35:00.000Z',
};
const READ_LINK = 'http://127.0.0.1:9000/b/files/k?X-Amz-Signature=x';

function fileOf(document: DraftDocument, changes: Partial<DraftFile> = {}): DraftFile {
  return {
    slot: document.slot,
    label: document.label,
    required: true,
    state: 'missing',
    sizeBytes: null,
    contentType: null,
    checkedAt: null,
    limits: document.limits,
    ...changes,
  };
}

const CHECKED = {
  state: 'checked' as const,
  sizeBytes: 204800,
  contentType: 'application/pdf',
  checkedAt: '2022-03-10T06:30:00.000Z',
};

/** The view of t_docs_2024 with the 4 documents; `needed` and `files` change for each slot. */
function docsView(
  needed: Readonly<Record<string, boolean>> = {},
  files: Readonly<Record<string, Partial<DraftFile>>> = {},
): DraftView {
  const base = draftView(CODE);
  const documents = DOCUMENTS.map((document) => ({
    ...document,
    needed: needed[document.slot] ?? document.needed,
  }));
  return {
    ...base,
    driveCode: CODE,
    documents,
    files: [...base.files, ...documents.map((document) => fileOf(document, files[document.slot]))],
  };
}

function show(view: DraftView, lang: 'en' | 'bn' = 'en', editable = true) {
  return render(
    createElement(ApplyLive, null, createElement(DocumentTable, { lang, view, editable })),
  );
}

function rowOf(container: HTMLElement, label: string): HTMLTableRowElement {
  const rows = Array.from(container.querySelectorAll<HTMLTableRowElement>('tbody tr'));
  const found = rows.find((row) => row.querySelector('th')?.textContent === label);
  if (found === undefined) throw new Error(`no row ${label}`);
  return found;
}

function cells(row: HTMLTableRowElement): string[] {
  return Array.from(row.querySelectorAll('td')).map((cell) => cell.textContent);
}

function pdf(bytes: number, name: string): File {
  return new File([new Uint8Array(bytes)], name, { type: 'application/pdf' });
}

let assign: ReturnType<typeof vi.fn>;
let spies: ReturnType<typeof vi.spyOn>[];

beforeEach(() => {
  router.refresh.mockReset();
  assign = vi.fn();
  vi.stubGlobal('location', { assign });
  loadFileLink.mockResolvedValue(READ_LINK);
  requestUploadLink.mockResolvedValue({ status: 'ok', link: LINK });
  putFile.mockImplementation((_link, _blob, onProgress) => {
    onProgress(100);
    return Promise.resolve('ok');
  });
  confirmUpload.mockImplementation((_code, _id, version) => {
    const view = docsView({ 'document.caste_cert': true }, { 'document.caste_cert': CHECKED });
    return Promise.resolve({ status: 'ok', view: { ...view, version: version + 1 } });
  });
  spies = (['log', 'info', 'warn', 'error', 'debug'] as const).map((name) =>
    vi.spyOn(console, name),
  );
});

afterEach(() => {
  cleanup();
  vi.resetAllMocks();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('the document table', () => {
  it('TC-R1-96-19 only a needed document with no file has the state missing', () => {
    const states = (container: HTMLElement): (string | null)[] =>
      Array.from(container.querySelectorAll('tbody tr'), (row) => row.getAttribute('data-state'));
    // The admit card is needed; the 3 others are not.
    const open = states(show(docsView()).container);
    expect(open[0]).toBe('missing');
    expect(open.slice(1)).not.toContain('missing');
    // A needed document with a file: the mark goes away. A needed one with no file has it.
    const caste = 'document.caste_cert';
    expect(states(show(docsView({ [caste]: true })).container)[1]).toBe('missing');
    const filled = states(show(docsView({ [caste]: true }, { [caste]: CHECKED })).container);
    expect(filled.slice(0, 2)).toEqual(['missing', null]);
    // The view with no chooser: the same mark, because the document is still missing.
    expect(states(show(docsView(), 'en', false).container)[0]).toBe('missing');
  });

  it('TC-R1-174-32 the password rule shows before the upload, where a PDF can be chosen', () => {
    const hint = 'The PDF must open without a password.';
    const caste = 'document.caste_cert';
    const view = docsView({ [caste]: true });
    // A document that allows only a JPEG: no rule for a PDF.
    const jpeg = view.documents.map((document) =>
      document.slot === caste
        ? { ...document, limits: { ...PDF_ONLY, contentTypes: ['image/jpeg'] } }
        : document,
    );
    const { container } = show({ ...view, documents: jpeg });
    const admit = rowOf(container, 'Madhyamik admit card');
    const rules = admit.querySelector('td[data-label="File rules"]');
    expect(rules?.textContent).toBe(`PDF, 100 KB to 300 KB ${hint}`);
    const input = admit.querySelector('input[type="file"]');
    expect(input?.getAttribute('aria-describedby')?.split(' ')).toContain(rules?.id);
    expect(rowOf(container, 'Caste certificate').textContent).not.toContain(hint);
    // Not needed: no chooser and no rule.
    expect(rowOf(container, 'MSP certificate').textContent).not.toContain(hint);
    cleanup();
    const bengali = show(docsView(), 'bn').container;
    expect(bengali.textContent).toContain('পিডিএফটি যেন পাসওয়ার্ড ছাড়া খোলে।');
  });

  it('TC-R1-60-37 (table) all documents show, with the reason', () => {
    const { container } = show(docsView());
    const table = container.querySelector('div.rb-doctable-wrap > table.rb-doctable');
    if (table === null) throw new Error('no table');
    expect(table.querySelector('caption')?.textContent).toBe('Documents');
    const heads = Array.from(table.querySelectorAll('thead th'));
    expect(heads.map((head) => [head.textContent, head.getAttribute('scope')])).toEqual([
      ['Document', 'col'],
      ['Needed because', 'col'],
      ['File rules', 'col'],
      ['Status', 'col'],
      ['Action', 'col'],
    ]);
    const rows = Array.from(table.querySelectorAll('tbody tr'));
    expect(rows.map((row) => row.querySelector('th[scope="row"]')?.textContent)).toEqual([
      'Madhyamik admit card',
      'Caste certificate',
      'MSP certificate',
      'Ex-serviceman discharge certificate',
    ]);
    const admit = rowOf(container, 'Madhyamik admit card');
    expect(cells(admit).slice(0, 3)).toEqual([
      'Needed for every applicant',
      'PDF, 100 KB to 300 KB The PDF must open without a password.',
      'Not uploaded',
    ]);
    expect(admit.querySelector('label.rb-btn.rb-btn-secondary.rb-btn-sm')?.textContent).toBe(
      'Choose file',
    );
    const input = admit.querySelector<HTMLInputElement>('input[type="file"].rb-sr');
    expect(input?.getAttribute('accept')).toBe('application/pdf');
    expect(
      admit.querySelector('[id="rb-upload-document.madhyamik_admit"]')?.getAttribute('tabindex'),
    ).toBe('-1');
    // The chooser is described by the row head and the rules cell.
    const ids = (input?.getAttribute('aria-describedby') ?? '').split(' ');
    const texts = ids.map((id) => document.getElementById(id)?.textContent);
    expect(texts).toContain('Madhyamik admit card');
    expect(texts).toContain('PDF, 100 KB to 300 KB The PDF must open without a password.');
    expect(cells(rowOf(container, 'Caste certificate'))).toEqual([
      'Category is OBC, SC or ST',
      'PDF, 100 KB to 300 KB',
      'Not needed',
      '',
    ]);
    expect(cells(rowOf(container, 'MSP certificate'))).toEqual([
      'Military service is Yes',
      'PDF, 100 KB to 300 KB',
      'Not needed',
      '',
    ]);
    expect(cells(rowOf(container, 'Ex-serviceman discharge certificate'))).toEqual([
      'Service group is Ex-serviceman',
      'PDF or JPEG, 50 KB to 500 KB',
      'Not needed',
      '',
    ]);
    // The data-label of each cell is its column name (the stacked rows on a phone).
    expect(Array.from(admit.querySelectorAll('td')).map((cell) => cell.dataset.label)).toEqual([
      'Needed because',
      'File rules',
      'Status',
      'Action',
    ]);
    // No table for a drive with no document.
    cleanup();
    const none = show({ ...docsView(), documents: [] });
    expect(none.container.querySelector('table')).toBeNull();
  });

  it('TC-R1-60-38 (table) the status follows the view', () => {
    const exsm = 'document.exsm_cert';
    const { container } = show(docsView({ [exsm]: true }));
    let row = rowOf(container, 'Ex-serviceman discharge certificate');
    expect(row.textContent).toContain('Not uploaded');
    expect(row.querySelector('label')?.textContent).toBe('Choose file');
    cleanup();
    const uploaded = show(docsView({ [exsm]: true }, { [exsm]: CHECKED }));
    row = rowOf(uploaded.container, 'Ex-serviceman discharge certificate');
    expect(row.textContent).toContain('Uploaded');
    expect(row.querySelector('td:last-child button')?.textContent).toBe(
      'Download Ex-serviceman discharge certificate',
    );
    expect(row.querySelector('label')?.textContent).toBe(
      'Replace Ex-serviceman discharge certificate',
    );
    cleanup();
    const left = show(docsView({ [exsm]: false }, { [exsm]: CHECKED }));
    row = rowOf(left.container, 'Ex-serviceman discharge certificate');
    expect(cells(row).slice(2)).toEqual(['Not needed', '']);
    expect(row.querySelector('button')).toBeNull();
    expect(row.querySelector('input')).toBeNull();
  });

  it('TC-R1-60-39 (table) the file name of this page and the generated name', async () => {
    const caste = 'document.caste_cert';
    const { container } = show(docsView({ [caste]: true }));
    const row = rowOf(container, 'Caste certificate');
    const input = row.querySelector('input[type="file"]');
    if (input === null) throw new Error('no input');
    fireEvent.change(input, { target: { files: [pdf(204800, 'caste.pdf')] } });
    await waitFor(() => {
      expect(rowOf(container, 'Caste certificate').textContent).toContain('Uploaded');
    });
    expect(rowOf(container, 'Caste certificate').textContent).toContain('caste.pdf, 200 KB');
    expect(JSON.stringify(requestUploadLink.mock.calls)).not.toContain('caste.pdf');
    expect(JSON.stringify(confirmUpload.mock.calls)).not.toContain('caste.pdf');
    expect(requestUploadLink.mock.calls[0]?.[1]).toMatchObject({
      slot: caste,
      contentType: 'application/pdf',
      sizeBytes: 204800,
    });
    // After a reload: the generated name from the title and the stored type.
    cleanup();
    const reloaded = show(docsView({ [caste]: true }, { [caste]: CHECKED }));
    expect(rowOf(reloaded.container, 'Caste certificate').textContent).toContain(
      'Caste certificate.pdf, 200 KB',
    );
    cleanup();
    const exsm = 'document.exsm_cert';
    const jpeg = show(
      docsView({ [exsm]: true }, { [exsm]: { ...CHECKED, contentType: 'image/jpeg' } }),
    );
    expect(rowOf(jpeg.container, 'Ex-serviceman discharge certificate').textContent).toContain(
      'Ex-serviceman discharge certificate.jpg, 200 KB',
    );
    expect(shownFileName('Caste certificate', 'application/pdf')).toBe('Caste certificate.pdf');
    expect(shownFileName('Caste certificate', 'image/jpeg')).toBe('Caste certificate.jpg');
    expect(shownFileName('Caste certificate', null)).toBe('Caste certificate');
    expect(fileRulesText(PDF_ONLY, 'en')).toBe('PDF, 100 KB to 300 KB');
    expect(fileRulesText(PDF_JPEG, 'en')).toBe('PDF or JPEG, 50 KB to 500 KB');
  });

  it('TC-R1-60-40 (table) Download asks for a link at the click', async () => {
    const caste = 'document.caste_cert';
    const { container, getByRole } = show(docsView({ [caste]: true }, { [caste]: CHECKED }));
    expect(loadFileLink).toHaveBeenCalledTimes(0);
    expect(container.innerHTML).not.toContain('X-Amz-');
    expect(container.innerHTML).not.toContain('files/');
    expect(container.innerHTML).not.toContain('http');
    const button = getByRole('button', { name: 'Download Caste certificate' });
    fireEvent.click(button);
    await waitFor(() => {
      expect(assign).toHaveBeenCalledWith(READ_LINK);
    });
    expect(loadFileLink).toHaveBeenCalledTimes(1);
    expect(loadFileLink).toHaveBeenCalledWith(CODE, caste);
    fireEvent.click(button);
    await waitFor(() => {
      expect(loadFileLink).toHaveBeenCalledTimes(2);
    });
    await waitFor(() => {
      expect(assign).toHaveBeenCalledTimes(2);
    });
  });

  it('TC-R1-60-41 (table) the photo and the signature are not rows', () => {
    const view = docsView();
    const photo = view.files.find((file) => file.slot === 'photo');
    expect(photo).toBeDefined();
    const { container } = show({
      ...view,
      files: view.files.map((file) =>
        file.slot === 'photo' || file.slot === 'signature'
          ? { ...file, ...CHECKED, contentType: 'image/jpeg' }
          : file,
      ),
    });
    expect(
      Array.from(container.querySelectorAll('tbody th')).map((head) => head.textContent),
    ).toEqual([
      'Madhyamik admit card',
      'Caste certificate',
      'MSP certificate',
      'Ex-serviceman discharge certificate',
    ]);
    expect(container.textContent).not.toContain('Photograph');
    expect(container.textContent).not.toContain('Signature');
  });

  it('TC-R1-60-42 (table) a failed download shows a clear text', async () => {
    loadFileLink.mockResolvedValue(undefined);
    const caste = 'document.caste_cert';
    const { container, getByRole } = show(docsView({ [caste]: true }, { [caste]: CHECKED }));
    const button = getByRole('button', { name: 'Download Caste certificate' });
    fireEvent.click(button);
    await waitFor(() => {
      expect(container.querySelectorAll('[role="alert"]')).toHaveLength(1);
    });
    expect(container.querySelector('[role="alert"]')?.textContent).toBe(
      'We could not get the file. Try again.',
    );
    expect(assign).toHaveBeenCalledTimes(0);
    expect((button as HTMLButtonElement).disabled).toBe(false);
    for (const text of ['404', '503', 'file_not_found']) {
      expect(container.textContent).not.toContain(text);
    }
    // A second failure: still 1 notice.
    fireEvent.click(button);
    await waitFor(() => {
      expect(loadFileLink).toHaveBeenCalledTimes(2);
    });
    expect(container.querySelectorAll('[role="alert"]')).toHaveLength(1);
  });

  it('TC-R1-60-08 (rules) the chips and the caution with the drive limits', () => {
    const photo: SlotLimits = {
      contentTypes: ['image/jpeg'],
      minBytes: 10240,
      maxBytes: 51200,
      widthPx: 138,
      heightPx: 177,
    };
    expect(chipsOf('photo', photo, 'en')).toEqual([
      'JPEG',
      '10 KB to 50 KB',
      '138 × 177 pixels',
      '3.5 cm × 4.5 cm',
    ]);
    expect(cautionOf('photo', photo, 'en')).toBe(
      'Check that your photo fits well inside the white box. If it does not, scan the photo again and upload it again. Keep the proportion: 138 × 177 pixels, or 3.5 cm × 4.5 cm.',
    );
    const other = { ...photo, minBytes: 20480, maxBytes: 40960, widthPx: 150, heightPx: 200 };
    expect(chipsOf('photo', other, 'en')).toEqual([
      'JPEG',
      '20 KB to 40 KB',
      '150 × 200 pixels',
      '3.5 cm × 4.5 cm',
    ]);
    expect(chipsOf('photo', photo, 'bn')[3]).toBe('৩.৫ সেমি × ৪.৫ সেমি');
  });

  it('TC-R1-60-13 (rules) the signature chips and caution', () => {
    const signature: SlotLimits = {
      contentTypes: ['image/jpeg'],
      minBytes: 10240,
      maxBytes: 30720,
      widthPx: 350,
      heightPx: 90,
    };
    expect(cautionOf('signature', signature, 'en')).toBe(
      'Check that your signature fits inside the white box. The tails of letters such as y, g and p, and the tops of letters such as T, E, B and P, must not be cut. If they are cut, scan the signature again and upload it again. Size 10 KB to 30 KB; 350 × 90 pixels, or 9.2 cm × 2.4 cm.',
    );
    const old = { ...signature, minBytes: 5120, maxBytes: 20480, heightPx: 63 };
    expect(chipsOf('signature', old, 'en')).toEqual([
      'JPEG',
      '5 KB to 20 KB',
      '350 × 63 pixels',
      '9.2 cm × 2.4 cm',
    ]);
    // The crop window has a frame, not the white box of the legacy text (lead review).
    expect(cropCautionOf('signature', signature, 'en')).toBe(
      'Check that your signature fits inside the frame. The tails of letters such as y, g and p, and the tops of letters such as T, E, B and P, must not be cut. If they are cut, scan the signature again and upload it again. Size 10 KB to 30 KB; 350 × 90 pixels, or 9.2 cm × 2.4 cm.',
    );
    expect(cropCautionOf('photo', { ...signature, widthPx: 138, heightPx: 177 }, 'en')).toBe(
      'Check that your photo fits well inside the frame. If it does not, scan the photo again and upload it again. Keep the proportion: 138 × 177 pixels, or 3.5 cm × 4.5 cm.',
    );
    for (const lang of ['en', 'bn'] as const) {
      for (const kind of ['photo', 'signature'] as const) {
        expect(cropCautionOf(kind, signature, lang)).not.toContain(
          lang === 'en' ? 'white box' : 'সাদা বাক্স',
        );
      }
    }
    const caution = cautionOf('signature', old, 'en');
    expect(caution).toContain('5 KB to 20 KB');
    expect(caution).toContain('350 × 63 pixels');
  });

  it('TC-R1-60-68 (table) the table renders and acts with no console call', async () => {
    const admit = 'document.madhyamik_admit';
    const caste = 'document.caste_cert';
    const view = docsView({ [caste]: true }, { [admit]: CHECKED });
    for (const lang of ['en', 'bn'] as const) {
      const { container } = show(view, lang);
      expect(container.querySelector('table')).not.toBeNull();
      fireEvent.click(container.querySelector('td:last-child button') as HTMLElement);
      await waitFor(() => {
        expect(assign).toHaveBeenCalled();
      });
      assign.mockClear();
      cleanup();
    }
    // Read-only: no input; Download stays for an uploaded needed row.
    const readOnly = show(view, 'en', false);
    expect(readOnly.container.querySelectorAll('input')).toHaveLength(0);
    expect(readOnly.getByRole('button', { name: 'Download Madhyamik admit card' })).toBeTruthy();
    expect(rowOf(readOnly.container, 'Caste certificate').textContent).toContain('Not uploaded');
    // Bengali: the heads and the texts are the bn values.
    cleanup();
    const bn = show(view, 'bn');
    expect(bn.container.querySelector('caption')?.textContent).toBe('নথি');
    expect(rowOf(bn.container, 'জাতি শংসাপত্র').textContent).not.toMatch(/[A-Za-z]/);
    for (const spy of spies) expect(spy).not.toHaveBeenCalled();
  });
});
