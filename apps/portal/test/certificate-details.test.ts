// @vitest-environment jsdom
// R1-153 part 1 in the portal: the details of a certificate show with its document on the upload
// page, in the preview check, in the read-only view and in the edit window (test drive `cert_test`).
// The API client and next/navigation are mocks. The candidate is invented.
import type { DraftView } from '@prb/application/form';
import { cleanup, fireEvent, render, waitFor } from '@testing-library/react';
import { createElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { certificateView, detailsOf, slotsOf } from './certificates-view.js';

const router = vi.hoisted(() => ({ refresh: vi.fn(), push: vi.fn(), replace: vi.fn() }));
vi.mock('next/navigation', () => ({ useRouter: () => router }));
vi.mock('../lib/candidate-api.client.js', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  saveDraftSection: vi.fn(),
  requestUploadLink: vi.fn(),
  confirmUpload: vi.fn(),
  loadFileLink: vi.fn(),
  saveEdit: vi.fn(),
  requestEditOtp: vi.fn(),
  verifyEditOtp: vi.fn(),
}));
vi.mock('../components/apply/upload/put.js', () => ({ putFile: vi.fn() }));

const client = await import('../lib/candidate-api.client.js');
const put = await import('../components/apply/upload/put.js');
const { ApplyLive } = await import('../components/apply/ApplyLive.js');
const { UploadStep } = await import('../components/apply/upload/UploadStep.js');
const { ReadOnlyFiles } = await import('../components/apply/upload/ReadOnlyFiles.js');
const { ReadOnlyAnswers } = await import('../components/apply/ReadOnlyAnswers.js');
const { PreviewGroups } = await import('../components/apply/preview/PreviewGroups.js');
const { EditPeriod } = await import('../components/apply/preview/EditPeriod.js');
const { EditForm } = await import('../components/apply/edit/EditForm.js');
const { currentSectionOf, previewOpenOf, stateOf, stepperStepsOf, stepPositionOf } =
  await import('../components/apply/steps.js');
const { submitNoticeOf } = await import('../components/apply/preview/notice.js');
const { browserDayOf } = await import('../lib/browser-day.js');
const { fieldErrorText } = await import('../components/apply/messages.js');
type EditView = import('../lib/edit-view.js').EditView;

const saveDraftSection = vi.mocked(client.saveDraftSection);
const requestUploadLink = vi.mocked(client.requestUploadLink);
const confirmUpload = vi.mocked(client.confirmUpload);
const saveEdit = vi.mocked(client.saveEdit);

const OBC = 'document.obc_certificate';
const RENEWED = 'document.obc_renewed_certificate';
const EWS = 'document.ews_certificate';
const LINK = {
  uploadId: 'a'.repeat(26),
  slot: RENEWED,
  method: 'PUT' as const,
  url: 'http://127.0.0.1:9000/b/k',
  headers: { 'Content-Type': 'application/pdf' },
  expiresAt: '2026-12-30T06:05:00.000Z',
};

const show = (view: DraftView, lang: 'en' | 'bn' = 'en') =>
  render(createElement(ApplyLive, null, createElement(UploadStep, { lang, view })));

/** The part of a document with its caption and its details. */
function group(container: HTMLElement, slot: string): HTMLElement {
  const found = container.querySelector<HTMLElement>(`[data-details="${slot}"]`);
  if (found === null) throw new Error(`no details of ${slot}`);
  return found;
}

function type(container: HTMLElement, id: string, value: string): void {
  const input = container.querySelector(`[id="${id}"]`);
  if (input === null) throw new Error(`no field ${id}`);
  fireEvent.change(input, { target: { value } });
}

function typeDate(container: HTMLElement, id: string, iso: string): void {
  const [year = '', month = '', day = ''] = iso.split('-');
  type(container, `${id}-day`, day);
  type(container, `${id}-month`, month);
  type(container, `${id}-year`, year);
}

function press(container: HTMLElement, text: string): void {
  const button = [...container.querySelectorAll('button')].find(
    (item) => item.textContent.trim() === text,
  );
  if (button === undefined) throw new Error(`no button ${text}`);
  fireEvent.click(button);
}

const allFiles = (view: DraftView) => slotsOf(view);
const heads = (container: HTMLElement) =>
  [...container.querySelectorAll('.rb-doctable tbody th')].map((head) => head.textContent);

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-30T06:00:00.000Z') });
  vi.mocked(client.loadFileLink).mockResolvedValue(undefined);
  saveDraftSection.mockImplementation((_code, _section, body) =>
    Promise.resolve({
      status: 'saved',
      view: certificateView('OBC', body.values as never, { version: body.version + 1 }),
    }),
  );
});

afterEach(() => {
  cleanup();
  vi.resetAllMocks();
  vi.useRealTimers();
});

describe('TC-R1-153-25 the details with their document', () => {
  it.each(['en', 'bn'] as const)('(%s) the caption and the 3 fields', (lang) => {
    const view = certificateView('EWS');
    const { container } = show(view, lang);
    const document = view.documents.find((item) => item.slot === EWS);
    const part = group(container, EWS);
    expect(part.textContent).toContain(document?.caption?.[lang]);
    for (const id of ['ews_no', 'ews_date', 'ews_authority']) {
      const label = view.form.fields.find((field) => field.id === id)?.label[lang] ?? '?';
      expect(part.textContent).toContain(label);
    }
    expect(part.querySelector('#ews_no')).not.toBeNull();
    expect(part.querySelector('#ews_date-day')).not.toBeNull();
  });

  it.each(['en', 'bn'] as const)(
    'TC-R1-169-05 (%s) the note shows only when the view has it',
    (lang) => {
      const note = { en: 'The certificate must show this.', bn: 'শংসাপত্রে এটি থাকতে হবে।' };
      const plain = certificateView('EWS');
      expect(group(show(plain, lang).container, EWS).textContent).not.toContain(note[lang]);
      cleanup();
      const documents = plain.documents.map((item) =>
        item.slot === EWS ? { ...item, note } : item,
      );
      const part = group(show({ ...plain, documents }, lang).container, EWS);
      expect(part.textContent).toContain(note[lang]);
      expect(part.querySelector('[id="rb-doc-note-document.ews_certificate"]')).not.toBeNull();
    },
  );

  it('a document with no details and no caption has no such part', () => {
    const { container } = show(certificateView('EWS'));
    expect(container.querySelector('[data-details="document.madhyamik"]')).toBeNull();
    expect(container.querySelector(`[data-details="${OBC}"]`)).toBeNull();
  });

  it('the details section is not a step, and the upload step waits for it', () => {
    const view = certificateView('EWS');
    const names = stepperStepsOf(view, 'uploads', 'en').map((step) => step.name);
    expect(names).toEqual([
      'Personal details',
      'Photo, signature and documents',
      'Preview and submit',
    ]);
    expect(stepPositionOf(view, 'uploads')).toEqual({ step: 2, total: 3 });
    expect(currentSectionOf(view, 'certificates')).toBe('uploads');
    expect(currentSectionOf(view, undefined)).toBe('uploads');
    const files = allFiles(view);
    const missing = certificateView('EWS', {}, { files });
    expect(stateOf(missing, 'uploads')).toBe('incomplete');
    expect(previewOpenOf(missing)).toBe(false);
    const full = certificateView('EWS', detailsOf('ews', '2026-04-01'), { files });
    expect(stateOf(full, 'uploads')).toBe('complete');
    expect(previewOpenOf(full)).toBe(true);
    expect(currentSectionOf(full, undefined)).toBe('preview');
  });

  it('the preview check and the read-only view show the values with the document', () => {
    const answers = detailsOf('ews', '2026-04-01');
    const view = certificateView('EWS', answers, {
      files: allFiles(certificateView('EWS')),
      submitted: true,
    });
    const preview = render(createElement(PreviewGroups, { lang: 'en', view, edit: false }));
    expect(preview.container.textContent).not.toContain('Certificate details');
    // TC-R1-160-10 The row of a document with details is the full width.
    expect(group(preview.container, EWS).closest('.rb-preview-wide')).not.toBeNull();
    expect(group(preview.container, EWS).className).toBe('rb-preview-doc');
    expect(group(preview.container, EWS).textContent).toContain('TEST/ews/1');
    expect(group(preview.container, EWS).textContent).toContain('1 April 2026');
    const files = render(createElement(ReadOnlyFiles, { lang: 'en', view }));
    expect(group(files.container, EWS).textContent).toContain('Test Office');
    expect(files.container.querySelector('input')).toBeNull();
    const rest = render(
      createElement(ReadOnlyAnswers, {
        lang: 'en',
        view,
        sections: view.form.sections.map((section) => section.id),
      }),
    );
    expect(rest.container.textContent).not.toContain('Certificate details');
    expect(rest.container.textContent).not.toContain('TEST/ews/1');
  });

  it('a detail with no value shows as not given', () => {
    const view = certificateView('EWS', { ews_no: 'TEST/ews/1' }, { window: 'closed' });
    const { container } = render(createElement(ReadOnlyFiles, { lang: 'en', view }));
    expect(group(container, EWS).textContent).toContain('Not given');
  });
});

describe('TC-R1-153-26 the renewed certificate shows while the candidate types', () => {
  it('an old date shows the row and its fields; a new date removes them', () => {
    const { container } = show(certificateView('OBC'));
    const renewed = () => container.querySelector(`[data-details="${RENEWED}"]`);
    expect(renewed()).toBeNull();
    typeDate(container, 'obc_date', '2025-12-31');
    expect(renewed()).not.toBeNull();
    expect(container.querySelector(`input[type="file"][name="${RENEWED}"]`)).not.toBeNull();
    // The cut-off day itself is good.
    typeDate(container, 'obc_date', '2026-01-01');
    expect(renewed()).toBeNull();
    expect(container.querySelector(`input[type="file"][name="${RENEWED}"]`)).toBeNull();
    expect(saveDraftSection).not.toHaveBeenCalled();
    expect(heads(container).length).toBeGreaterThan(0);
  });

  it('an upload saves the typed details first, so that the server needs the document', async () => {
    requestUploadLink.mockResolvedValue({ status: 'ok', link: LINK });
    vi.mocked(put.putFile).mockResolvedValue('ok');
    confirmUpload.mockResolvedValue({ status: 'ok', view: certificateView('OBC') });
    const { container } = show(certificateView('OBC'));
    typeDate(container, 'obc_date', '2025-12-31');
    // A value with an error is not sent.
    typeDate(container, 'obc_renewed_date', '2026-12-31');
    const input = container.querySelector(`input[type="file"][name="${RENEWED}"]`);
    if (input === null) throw new Error('no chooser');
    const file = new File([new Uint8Array(122_880)], 'cert.pdf', { type: 'application/pdf' });
    fireEvent.change(input, { target: { files: [file] } });
    await waitFor(() => {
      expect(requestUploadLink).toHaveBeenCalledTimes(1);
    });
    expect(saveDraftSection.mock.calls).toEqual([
      ['cert_test', 'certificates', { version: 2, values: { obc_date: '2025-12-31' } }],
    ]);
    expect(saveDraftSection.mock.invocationCallOrder[0]).toBeLessThan(
      requestUploadLink.mock.invocationCallOrder[0] ?? 0,
    );
    // The confirm has the version after the save.
    await waitFor(() => {
      expect(confirmUpload.mock.calls[0]?.[2]).toBe(3);
    });
  });
});

describe('TC-R1-153-27 a missing or a wrong detail', () => {
  it('Save and continue names the detail and the document, and saves the good values', async () => {
    const files = allFiles(certificateView('EWS'));
    const { container } = show(certificateView('EWS', {}, { files }));
    type(container, 'ews_no', 'TEST/ews/9');
    typeDate(container, 'ews_date', '2026-12-31');
    press(container, 'Save and continue');
    const summary = await waitFor(() => {
      const found = container.querySelector('.rb-errsum');
      if (found === null) throw new Error('no summary');
      return found;
    });
    const links = [...summary.querySelectorAll('a')].map((link) => [
      link.getAttribute('href'),
      link.textContent,
    ]);
    const label = certificateView('EWS').documents.find((item) => item.slot === EWS)?.label.en;
    expect(links).toEqual([
      [
        '#ews_date-day',
        `${String(label)}: "Issue date of the EWS certificate" must not be after 30 December 2026.`,
      ],
      ['#ews_authority', `${String(label)}: Enter "Issuing authority of the EWS certificate".`],
    ]);
    await waitFor(() => {
      expect(saveDraftSection.mock.calls).toEqual([
        ['cert_test', 'certificates', { version: 2, values: { ews_no: 'TEST/ews/9' } }],
      ]);
    });
    expect(router.push).not.toHaveBeenCalled();
  });

  it('with all details, the page saves them and goes to the preview', async () => {
    const files = allFiles(certificateView('EWS'));
    const { container } = show(certificateView('EWS', {}, { files }));
    type(container, 'ews_no', 'TEST/ews/1');
    typeDate(container, 'ews_date', '2026-04-01');
    type(container, 'ews_authority', 'Test Office');
    press(container, 'Save and continue');
    await waitFor(() => {
      expect(router.push).toHaveBeenCalledWith('/drives/cert_test/apply?section=preview');
    });
    expect(saveDraftSection.mock.calls[0]?.[2].values).toEqual(detailsOf('ews', '2026-04-01'));
  });

  it('a refused save stays on the page with a notice', async () => {
    saveDraftSection.mockResolvedValue({ status: 'failed' });
    const files = allFiles(certificateView('EWS'));
    const { container } = show(certificateView('EWS', detailsOf('ews', '2026-04-01'), { files }));
    type(container, 'ews_no', 'TEST/ews/2');
    press(container, 'Save and continue');
    await waitFor(() => {
      expect(container.textContent).toContain('We could not save');
    });
    expect(router.push).not.toHaveBeenCalled();
  });

  it('a section that the server refuses names the missing details', () => {
    const view = certificateView('EWS', { ews_no: '1' });
    const label = view.documents.find((item) => item.slot === EWS)?.label.en ?? '?';
    const notice = submitNoticeOf('en', view, {
      status: 'section_incomplete',
      sections: ['certificates'],
    });
    expect(notice?.text).toContain('Photo, signature and documents');
    expect(notice?.text).toContain(`${label}: Issue date of the EWS certificate`);
    expect(notice?.links).toEqual([
      {
        href: '/drives/cert_test/apply?section=uploads',
        text: 'Photo, signature and documents',
      },
    ]);
  });
});

describe('TC-R1-153-28 the refusal of a wrong certificate date', () => {
  it.each([
    ['en', 'Issue date of the EWS certificate is on or after 1 April 2026'],
    ['bn', 'EWS শংসাপত্র: প্রদানের তারিখ ১ এপ্রিল ২০২৬ বা তার পরে'],
  ] as const)('(%s) the submit names each rule that fails', (lang, text) => {
    const view = certificateView('EWS', detailsOf('ews', '2026-03-31'));
    const notice = submitNoticeOf(lang, view, { status: 'refused', code: 'not_eligible' });
    expect(notice?.text).toContain(text);
  });
});

describe('TC-R1-153-20 the edit window', () => {
  function editView(category: string, answers: Record<string, string>): EditView {
    const view = certificateView(category, answers, {
      submitted: true,
      now: '2027-02-06T06:00:00.000Z',
    });
    return {
      applicationNo: 'CT26000001',
      version: 1,
      window: 'open',
      held: false,
      cancelled: false,
      editsUsed: 0,
      editsLeft: 2,
      opensAt: '2027-02-05T00:00:00+05:30',
      closesAt: '2027-02-10T23:59:59+05:30',
      maxEdits: 2,
      fields: view.editWindow?.fields ?? [],
      categoryChanges: [{ from: 'G', to: ['O'] }],
      uploads: [],
      ruleTexts: [
        {
          ruleId: 'obc_renewed_date',
          text: {
            en: 'Issue date of the Renewed OBC certificate is on or after 1 January 2026',
            bn: 'x',
          },
        },
      ],
      view,
    };
  }
  const page = (edit: EditView) =>
    render(createElement(ApplyLive, null, createElement(EditForm, { lang: 'en', edit })));

  beforeEach(() => {
    vi.setSystemTime(new Date('2027-02-06T06:00:00.000Z'));
  });

  it('a new category shows the certificate, its details and then the renewed one', () => {
    const { container } = page(editView('UR', {}));
    expect(container.querySelector(`[data-details="${OBC}"]`)).toBeNull();
    expect(container.textContent).not.toContain(WARNING.en[0]);
    const radio = container.querySelector('input[name="category"][value="O"]');
    if (radio === null) {
      type(container, 'category', 'O');
    } else {
      fireEvent.click(radio);
    }
    expect(group(container, OBC).querySelector('#obc_no')).not.toBeNull();
    typeDate(container, 'obc_date', '2025-12-31');
    expect(group(container, RENEWED).querySelector('#obc_renewed_no')).not.toBeNull();
    // TC-R1-153-94 The warning shows 1 time, and only now.
    expect(container.textContent.split(WARNING.en[1])).toHaveLength(2);
    // Each field shows 1 time.
    expect(container.querySelectorAll('[id="obc_no"]')).toHaveLength(1);
  });

  it('the details of a document of the application show with it', () => {
    const { container } = page(editView('OBC', detailsOf('obc', '2026-01-01')));
    expect(group(container, OBC).textContent).toContain('OBC certificate no.');
    expect(container.querySelector<HTMLInputElement>('#obc_no')?.value).toBe('TEST/obc/1');
  });

  it('a refusal names the rule', async () => {
    saveEdit.mockResolvedValue({
      ok: false,
      answer: { status: 409, code: 'not_eligible' },
      issues: [],
      rules: ['obc_renewed_date'],
    });
    const sent = { expiresInSeconds: 600, resendAfterSeconds: 60 };
    vi.mocked(client.requestEditOtp).mockResolvedValue({ ok: true, value: sent });
    vi.mocked(client.verifyEditOtp).mockResolvedValue({
      ok: true,
      value: { verificationToken: 'x' },
    });
    const { container } = page(editView('OBC', detailsOf('obc', '2026-01-01')));
    type(container, 'obc_no', 'TEST/obc/2');
    press(container, 'Send OTP');
    await waitFor(() => {
      expect(container.querySelectorAll('input[name="edit-otp"]')).toHaveLength(6);
    });
    for (const name of ['edit-otp', 'edit-otp-email']) {
      container.querySelectorAll(`input[name="${name}"]`).forEach((box, index) => {
        fireEvent.change(box, { target: { value: String(index) } });
      });
    }
    press(container, 'Save changes');
    await waitFor(() => {
      expect(container.querySelector('#rb-edit-notice')?.textContent).toContain(
        'Issue date of the Renewed OBC certificate is on or after 1 January 2026',
      );
    });
  });

  it('the period names only the fields that show now', () => {
    const view = certificateView('OBC', detailsOf('obc', '2026-01-01'), { submitted: true });
    if (view.editWindow === null) throw new Error('no window');
    const { container } = render(
      createElement(EditPeriod, {
        lang: 'en',
        view,
        edit: view.editWindow,
        keys: { one: 'preview.lockEdit.one', many: 'preview.lockEdit.many' },
      }),
    );
    expect(container.textContent).toContain('OBC certificate no.');
    expect(container.textContent).not.toContain('Renewed');
  });
});

const WARNING = {
  en: [
    'Check the document details carefully',
    'The number, issue date and issuing authority that you enter must be the same as in the file that you upload. If they do not match, or if any information is false, your candidature may be cancelled.',
    'Enter the number exactly as it is in the uploaded document.',
  ],
  bn: [
    'নথির বিবরণ ভালোভাবে যাচাই করুন',
    'আপনি যে নম্বর, প্রদানের তারিখ ও প্রদানকারী কর্তৃপক্ষের নাম লিখবেন, তা আপনার আপলোড করা ফাইলের সঙ্গে হুবহু একই হতে হবে। সেগুলি না মিললে বা কোনো তথ্য মিথ্যা হলে আপনার প্রার্থীপদ বাতিল হতে পারে।',
    'আপলোড করা নথিতে নম্বরটি যেমন আছে, ঠিক তেমনই লিখুন।',
  ],
} as const;

describe('TC-R1-153-92 the warning about the document details', () => {
  const times = (container: HTMLElement, text: string) =>
    container.textContent.split(text).length - 1;

  it.each(['en', 'bn'] as const)('(%s) the upload page: before the documents', (lang) => {
    const { container } = show(certificateView('EWS'), lang);
    const notice = [...container.querySelectorAll('.rb-notice-warning')].find((item) =>
      item.textContent.includes(WARNING[lang][0]),
    );
    expect(notice?.textContent).toBe(WARNING[lang][0] + WARNING[lang][1]);
    const table = container.querySelector('.rb-doctable');
    if (notice === undefined || table === null) throw new Error('no notice or no table');
    expect(notice.compareDocumentPosition(table)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
  });

  it('it does not show when the candidate types no detail', () => {
    const { container } = show(certificateView('UR'));
    expect(container.querySelector('.rb-doctable')).not.toBeNull();
    expect(times(container, WARNING.en[0])).toBe(0);
    expect(times(container, WARNING.en[2])).toBe(0);
  });

  it('the preview check: the text 1 time, with the files', () => {
    const view = certificateView('EWS', detailsOf('ews', '2026-04-01'));
    const { container } = render(createElement(PreviewGroups, { lang: 'en', view, edit: true }));
    expect(times(container, WARNING.en[1])).toBe(1);
    const section = [...container.querySelectorAll('.rb-preview-group')].find((item) =>
      item.textContent.includes(WARNING.en[1]),
    );
    expect(section?.querySelector('a')?.getAttribute('href')).toContain('section=uploads');
    const none = render(
      createElement(PreviewGroups, { lang: 'en', view: certificateView('UR'), edit: true }),
    );
    expect(times(none.container, WARNING.en[1])).toBe(0);
  });
});

describe('TC-R1-153-93 the hint at the number field', () => {
  it('the hint belongs to the number, not to the authority', () => {
    const { container } = show(certificateView('EWS'));
    const described = (id: string) =>
      (container.querySelector(`#${id}`)?.getAttribute('aria-describedby') ?? '')
        .split(' ')
        .map((part) => (part === '' ? '' : (document.getElementById(part)?.textContent ?? '')))
        .join(' ');
    expect(described('ews_no')).toContain(WARNING.en[2]);
    expect(described('ews_authority')).not.toContain(WARNING.en[2]);
  });

  it('the driving licence, which has only a number, has the hint too', () => {
    const { container } = show(certificateView('UR', { driving_licence: true }));
    expect(group(container, 'document.licence').textContent).toContain(WARNING.en[2]);
  });
});

describe('TC-R1-153-11 the day of the browser', () => {
  const view = (latestDay?: string): DraftView => {
    const rest = certificateView('UR');
    delete rest.latestDay;
    return { ...rest, ...(latestDay === undefined ? {} : { latestDay }) };
  };
  it('the later of the day of the view and the day of the phone, never after the last date', () => {
    const at = (iso: string) => new Date(iso);
    // 23:59 and 00:00 in India.
    expect(browserDayOf(view(), at('2026-12-30T18:29:59.000Z'))).toBe('2026-12-30');
    expect(browserDayOf(view(), at('2026-12-30T18:30:00.000Z'))).toBe('2026-12-31');
    expect(browserDayOf(view('2026-12-30'), at('2020-01-01T00:00:00.000Z'))).toBe('2026-12-30');
    expect(browserDayOf(view('2026-12-30'), at('2026-12-31T06:00:00.000Z'))).toBe('2026-12-31');
    expect(browserDayOf(view('2026-12-30'), at('2031-01-01T00:00:00.000Z'))).toBe('2027-01-31');
  });

  it('the text of the error (bn)', () => {
    const text = fieldErrorText(
      'bn',
      {
        path: 'values.ews_date',
        fieldId: 'ews_date',
        code: 'future_date',
        params: { day: '2026-12-30' },
      },
      certificateView('EWS').form,
    );
    expect(text).toContain('৩০ ডিসেম্বর ২০২৬');
    expect(text).toContain('EWS শংসাপত্র: প্রদানের তারিখ');
  });
});
