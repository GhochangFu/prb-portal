// @vitest-environment jsdom
// The preview step (R1-16 Task 8): the groups of the answers, the checklist, the declaration and
// the place, the checks before the request, a refusal of the server and the escape of the values.
// submitApplication, loadFileLink and next/navigation are mocks.
import { checklistDigestOf, type DraftView, type FormModel } from '@prb/application/form';
import { t, type Lang } from '@prb/ui';
import { cleanup, fireEvent, render, waitFor } from '@testing-library/react';
import { createElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { draftView, declaredBoth } from './apply-fixtures.js';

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
  submitApplication: vi.fn(),
  loadFileLink: vi.fn(),
}));

const client = await import('../lib/candidate-api.client.js');
const { ApplyLive } = await import('../components/apply/ApplyLive.js');
const { PreviewStep } = await import('../components/apply/preview/PreviewStep.js');
const { checklistTextOf, labelInSentence } =
  await import('../components/apply/preview/checklistText.js');

const submitApplication = vi.mocked(client.submitApplication);
const loadFileLink = vi.mocked(client.loadFileLink);

const CODE = 'wbp_cons_2024';
type Field = FormModel['fields'][number];

/** The values of the 3 sections of P1 (D3). */
const D3_VALUES = {
  birth_date: '1995-06-15',
  gender: 'M',
  category: 'G',
  domicile_state: '36',
  ews: false,
  service_group: 'H',
  service_years: 3,
  service_months: 0,
  service_days: 0,
  nco: false,
  msp: false,
  class_x_year: 2011,
  hs_passed: true,
  hs_year: 2013,
};

/** D4: the 3 sections complete, the photo and the signature checked. */
function viewD4(code = CODE, changes: Partial<DraftView> = {}): DraftView {
  const view = draftView(code);
  const visible = view.form.fields
    .filter(
      (field) =>
        field.showIf === undefined ||
        ['service_years', 'service_months', 'service_days', 'hs_year'].includes(field.id),
    )
    .map((field) => field.id);
  return {
    ...view,
    values: code === CODE ? { ...D3_VALUES } : view.values,
    visibleFields: code === CODE ? visible : view.visibleFields,
    sections: view.sections.map((section) => ({ id: section.id, state: 'complete' as const })),
    files: view.files.map((file) => ({
      ...file,
      state: 'checked' as const,
      sizeBytes: 20000,
      contentType: 'image/jpeg',
      checkedAt: '2024-03-10T06:00:00.000Z',
    })),
    declarations: declaredBoth(),
    ...changes,
  };
}

function show(view: DraftView, lang: Lang = 'en') {
  return render(
    createElement(ApplyLive, null, createElement(PreviewStep, { lang, view, step: 5, total: 5 })),
  );
}

function formOf(container: HTMLElement): HTMLFormElement {
  const form = container.querySelector('form');
  if (form === null) throw new Error('no form');
  return form;
}

function boxes(container: HTMLElement): HTMLInputElement[] {
  return [...container.querySelectorAll<HTMLInputElement>('input[name="checklist"]')];
}

function labelOf(input: HTMLInputElement): string {
  return input.closest('label')?.textContent ?? '';
}

function placeOf(container: HTMLElement): HTMLInputElement {
  const input = container.querySelector<HTMLInputElement>('#preview-place');
  if (input === null) throw new Error('no place');
  return input;
}

/** Ticks each box and the declaration, and types the place. */
function fill(container: HTMLElement, place = 'Kolkata'): void {
  for (const box of boxes(container)) fireEvent.click(box);
  const declaration = container.querySelector<HTMLInputElement>('#preview-declaration');
  if (declaration === null) throw new Error('no declaration');
  fireEvent.click(declaration);
  fireEvent.change(placeOf(container), { target: { value: place } });
}

beforeEach(() => {
  loadFileLink.mockResolvedValue('http://127.0.0.1:9000/b/preview.jpg');
});

afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});

describe('the preview step', () => {
  it('TC-R1-160-11 1 submit button, below the last thing that the candidate confirms', () => {
    const { container } = show(viewD4());
    const buttons = [...container.querySelectorAll('button[type="submit"]')];
    expect(buttons.map((button) => button.textContent)).toEqual(['Submit application']);
    const column = container.querySelector('.rb-preview-confirm');
    expect(column?.contains(buttons[0] ?? null)).toBe(true);
    expect(column?.lastElementChild?.contains(buttons[0] ?? null)).toBe(true);
    expect(container.querySelector('.rb-stepcard-foot')).toBeNull();
  });

  it('TC-R1-16-14 hidden fields and empty optional answers', async () => {
    const base = viewD4();
    const t1: Field = {
      id: 't1',
      section: 'service',
      type: 'text',
      maxLength: 30,
      required: false,
      label: { en: 'Other note', bn: 'অন্য টীকা' },
    };
    const view: DraftView = {
      ...base,
      form: { ...base.form, fields: [...base.form.fields, t1] },
      visibleFields: [...base.visibleFields, 't1'],
    };
    for (const lang of ['en', 'bn'] as const) {
      const page = show(view, lang);
      await waitFor(() => {
        expect(page.container.querySelectorAll('img.rb-file-preview')).toHaveLength(2);
      });
      const terms = [...page.container.querySelectorAll('dt')].map((dt) => dt.textContent);
      for (const id of ['msp_from', 'msp_to']) {
        const field = view.form.fields.find((item) => item.id === id);
        expect(terms).not.toContain(field?.label[lang]);
      }
      // Only the photo and the signature: no row of a document.
      const files = view.files.map((file) => file.label[lang]);
      expect(terms.filter((term) => files.includes(term))).toHaveLength(2);
      const row = [...page.container.querySelectorAll('dt')].find(
        (dt) => dt.textContent === t1.label[lang],
      );
      expect(row?.nextElementSibling?.textContent).toBe(t(lang, 'profile.notGiven'));
      for (const dd of page.container.querySelectorAll('dd')) {
        const text = dd.textContent.trim();
        expect(text).not.toMatch(/undefined|null/);
        if (dd.querySelector('img') === null) expect(text).not.toBe('');
      }
      cleanup();
    }
  });

  it('TC-R1-16-18 place: length on the page', async () => {
    let page = show(viewD4());
    const place = placeOf(page.container);
    // No native limit: it counts UTF-16 units before NFC; parsePlace counts code points after NFC.
    expect(place.hasAttribute('maxlength')).toBe(false);
    expect(place.required).toBe(true);
    submitApplication.mockResolvedValue({ status: 'failed' });
    fill(page.container, 'A'.repeat(50));
    fireEvent.submit(formOf(page.container));
    await waitFor(() => {
      expect(submitApplication).toHaveBeenCalledTimes(1);
    });
    expect(submitApplication.mock.calls[0]?.[1].place).toBe('A'.repeat(50));
    cleanup();
    submitApplication.mockClear();

    // 50 emoji: 100 UTF-16 units, 50 code points. The page sends them.
    page = show(viewD4());
    const emoji = '\u{1F600}'.repeat(50);
    fill(page.container, emoji);
    expect(placeOf(page.container).value).toBe(emoji);
    fireEvent.submit(formOf(page.container));
    await waitFor(() => {
      expect(submitApplication).toHaveBeenCalledTimes(1);
    });
    expect(submitApplication.mock.calls[0]?.[1].place).toBe(emoji);
    cleanup();
    submitApplication.mockClear();

    // 50 typed Bengali letters with U+09DC, U+09DD and U+09DF (NFC composition exclusions: each is
    // 2 code points after NFC): 53 code points. The same error as the server, and no request.
    const letters = '\u09DC\u09DD\u09DF' + '\u0995'.repeat(47);
    expect(letters).toHaveLength(50);
    expect(Array.from(letters.normalize('NFC'))).toHaveLength(53);
    for (const [lang, typed] of [
      ['en', letters],
      ['bn', letters],
      ['en', 'A'.repeat(51)],
    ] as const) {
      page = show(viewD4(), lang);
      fill(page.container, typed);
      expect(placeOf(page.container).value).toBe(typed);
      fireEvent.submit(formOf(page.container));
      const message = t(lang, 'preview.error.placeLong', {
        max: lang === 'bn' ? '৫০' : '50',
      });
      expect(page.container.querySelector('#preview-place-error')?.textContent ?? '').toContain(
        message,
      );
      expect(placeOf(page.container).getAttribute('aria-invalid')).toBe('true');
      expect(submitApplication).not.toHaveBeenCalled();
      cleanup();
    }

    page = show(viewD4());
    fill(page.container, '   ');
    fireEvent.submit(formOf(page.container));
    expect(page.container.textContent).toContain('Enter the place.');
    expect(placeOf(page.container).getAttribute('aria-invalid')).toBe('true');
    expect(submitApplication).not.toHaveBeenCalled();
  }, 30_000); // 5 renders of the preview: slow on the CI runner (6.7 s)

  it('TC-R1-16-19 Bengali texts of the checklist and declaration', () => {
    let page = show(viewD4(), 'bn');
    const text = page.container.textContent;
    expect(text).toContain(t('bn', 'preview.checklist.lead'));
    const labels = boxes(page.container).map(labelOf);
    expect(labels).toContain('আমার জন্ম তারিখ: ১৫ জুন ১৯৯৫');
    expect(labels).toContain('আমার নাম ANANYA MONDAL');
    expect(labels).toContain(t('bn', 'preview.check.photo'));
    expect(labels).toContain(t('bn', 'preview.check.signature'));
    expect(text).toContain(t('bn', 'preview.declaration.agree'));
    const lis = [...page.container.querySelectorAll('ol.rb-declare-list li')];
    expect(lis.map((li) => li.textContent)).toEqual(
      ['a', 'b', 'c', 'd', 'e'].map((id) =>
        t('bn', `declaration.constable2024.${id}` as Parameters<typeof t>[1]),
      ),
    );
    fireEvent.submit(formOf(page.container));
    const after = page.container.textContent;
    for (const key of [
      'preview.error.checklist',
      'preview.error.declaration',
      'preview.error.place',
    ] as const) {
      expect(after).toContain(t('bn', key));
    }
    cleanup();

    // The view of wbp_si_2024: the set si2024.
    page = show(viewD4('wbp_si_2024'), 'bn');
    const si = [...page.container.querySelectorAll('ol.rb-declare-list li')];
    expect(si.map((li) => li.textContent)).toEqual(
      ['a', 'b', 'c', 'd', 'e', 'f'].map((id) =>
        t('bn', `declaration.si2024.${id}` as Parameters<typeof t>[1]),
      ),
    );
    cleanup();

    // A declaration of the drive file: the texts of its items.
    page = show(
      viewD4(CODE, {
        declaration: {
          source: 'drive',
          set: 'drive',
          items: [
            { id: 'x', text: { en: 'First item', bn: 'প্রথম বিষয়' }, choiceField: null },
            { id: 'y', text: { en: 'Second item', bn: 'দ্বিতীয় বিষয়' }, choiceField: null },
          ],
        },
      }),
      'bn',
    );
    expect(
      [...page.container.querySelectorAll('ol.rb-declare-list li')].map((li) => li.textContent),
    ).toEqual(['প্রথম বিষয়', 'দ্বিতীয় বিষয়']);
  });

  it('TC-R1-16-15 (unit) the box texts in English', () => {
    const page = show(viewD4());
    expect(boxes(page.container).map(labelOf)).toEqual([
      'My name is ANANYA MONDAL',
      'My date of birth is 15 June 1995',
      'My gender is Male',
      'My category is General',
      'My state of domicile is West Bengal',
      'I have checked my uploaded and cropped photo',
      'I have checked my uploaded and cropped signature',
    ]);
    expect(boxes(page.container).some((box) => box.checked)).toBe(false);
    expect(labelInSentence('HS passed', 'en')).toBe('HS passed');
    expect(labelInSentence('Date of birth', 'en')).toBe('date of birth');
    expect(labelInSentence('জন্ম তারিখ', 'bn')).toBe('জন্ম তারিখ');
    const si = draftView('wbp_si_2024');
    const post = si.checklist.find((item) => item.kind === 'post');
    if (post === undefined) throw new Error('no post item');
    const withPost = { ...si, values: { ...si.values, [post.fieldId ?? '']: 'UB' } };
    expect(checklistTextOf('en', withPost, post)).toBe('My post is SI (UB)');
  });

  it('TC-R1-16-17 (unit) errors before the request', () => {
    const page = show(viewD4());
    fireEvent.submit(formOf(page.container));
    expect(submitApplication).not.toHaveBeenCalled();
    const summary = page.container.querySelector('.rb-errsum');
    expect(summary?.querySelector('h2')?.textContent).toBe('There are 3 problems');
    expect(
      [...(summary?.querySelectorAll('a') ?? [])].map((a) => [
        a.textContent,
        a.getAttribute('href'),
      ]),
    ).toEqual([
      ['Tick each box of the checklist.', '#preview-check-name'],
      ['Tick the declaration.', '#preview-declaration'],
      ['Enter the place.', '#preview-place'],
    ]);
    for (const box of boxes(page.container)) {
      expect(box.getAttribute('aria-invalid')).toBe('true');
    }
    // A ticked box is not invalid.
    const first = boxes(page.container)[0];
    if (first === undefined) throw new Error('no box');
    fireEvent.click(first);
    expect(first.getAttribute('aria-invalid')).toBeNull();
  });

  it('TC-R1-16-52 (unit) a second press sends no second request', async () => {
    submitApplication.mockReturnValue(new Promise(() => undefined));
    const page = show(viewD4());
    fill(page.container);
    fireEvent.submit(formOf(page.container));
    fireEvent.submit(formOf(page.container));
    await waitFor(() => {
      expect(submitApplication).toHaveBeenCalledTimes(1);
    });
    expect(submitApplication.mock.calls[0]).toEqual([
      CODE,
      {
        version: 1,
        checklist: [
          'name',
          'birth_date',
          'gender',
          'category',
          'domicile_state',
          'photo',
          'signature',
        ],
        declaration: true,
        place: 'Kolkata',
        language: 'en',
        checklistDigest: checklistDigestOf(viewD4()),
      },
    ]);
  });

  it('TC-R1-16-36 (unit) the request carries the digest of the values that the boxes show', async () => {
    submitApplication.mockResolvedValue({ status: 'failed' });
    for (const lang of ['en', 'bn'] as const) {
      const view = viewD4(CODE, { applicant: { name: 'X Y', fatherName: null, motherName: null } });
      const page = show(view, lang);
      fill(page.container);
      fireEvent.submit(formOf(page.container));
      await waitFor(() => {
        expect(submitApplication).toHaveBeenCalledTimes(1);
      });
      const digest = submitApplication.mock.calls[0]?.[1].checklistDigest;
      // The same digest in both languages: the values, not the texts of the boxes.
      expect(digest).toBe(checklistDigestOf(view));
      expect(digest).toMatch(/^[0-9a-f]{64}$/);
      expect(digest).not.toBe(checklistDigestOf(viewD4()));
      cleanup();
      submitApplication.mockClear();
    }
  });

  it('TC-R1-16-51 (unit) a server refusal keeps the ticks', async () => {
    submitApplication.mockResolvedValue({
      status: 'profile_incomplete',
      missingSections: ['address'],
    });
    const page = show(viewD4());
    fill(page.container);
    fireEvent.submit(formOf(page.container));
    await waitFor(() => {
      expect(document.activeElement?.id).toBe('rb-submit-notice');
    });
    const notice = page.container.querySelector('#rb-submit-notice');
    expect(notice?.getAttribute('tabindex')).toBe('-1');
    // The focus reads the notice (no role="alert" inside it: a11y review nit 6).
    expect(notice?.querySelectorAll('[role="alert"]')).toHaveLength(0);
    expect(notice?.textContent).toContain(
      'Complete your profile before you submit. Missing: Address.',
    );
    const link = [...(notice?.querySelectorAll('a') ?? [])].find(
      (a) => a.textContent === 'Edit profile',
    );
    expect(link?.getAttribute('href')).toBe('/profile');
    for (const box of boxes(page.container)) expect(box.checked).toBe(true);
    expect(page.container.querySelector<HTMLInputElement>('#preview-declaration')?.checked).toBe(
      true,
    );
    expect(placeOf(page.container).value).toBe('Kolkata');
    expect(router.replace).not.toHaveBeenCalled();
  });

  it('TC-R1-16-59 the preview escapes the values', () => {
    const base = viewD4();
    const t1: Field = {
      id: 't1',
      section: 'service',
      type: 'text',
      maxLength: 30,
      required: false,
      label: { en: 'Other note', bn: 'অন্য টীকা' },
    };
    const name = '<img src=x onerror=alert(1)>';
    const view: DraftView = {
      ...base,
      form: { ...base.form, fields: [...base.form.fields, t1] },
      visibleFields: [...base.visibleFields, 't1'],
      values: { ...base.values, t1: '<b>3</b>' },
      applicant: { ...base.applicant, name },
    };
    const page = show(view);
    const text = page.container.textContent;
    expect(text).toContain('<b>3</b>');
    expect(text).toContain(name);
    expect(boxes(page.container).map(labelOf)).toContain(`My name is ${name}`);
    expect(page.container.querySelectorAll('img[src="x"]')).toHaveLength(0);
    expect(page.container.querySelectorAll('b')).toHaveLength(0);
  });
});

describe('the preview step: accessibility review', () => {
  it('TC-R1-16-17 (a11y) each invalid box is described by the checklist error', () => {
    const page = show(viewD4());
    const all = boxes(page.container);
    const first = all[0];
    if (first === undefined) throw new Error('no box');
    fireEvent.click(first);
    fireEvent.submit(formOf(page.container));
    expect(first.getAttribute('aria-invalid')).toBeNull();
    expect(first.getAttribute('aria-describedby')).toBeNull();
    for (const box of all.slice(1)) {
      expect(box.getAttribute('aria-invalid'), box.id).toBe('true');
      expect(box.getAttribute('aria-describedby'), box.id).toBe('preview-checklist-error');
    }
  });

  it('TC-R1-16-54 (a11y) checklist_not_ticked of the server marks its boxes invalid', async () => {
    submitApplication.mockResolvedValue({ status: 'checklist_not_ticked', items: ['gender'] });
    const page = show(viewD4());
    fill(page.container);
    fireEvent.submit(formOf(page.container));
    await waitFor(() => {
      expect(page.container.querySelector('#preview-checklist-error')).not.toBeNull();
    });
    for (const box of boxes(page.container)) {
      const invalid = box.id === 'preview-check-gender';
      expect(box.checked, box.id).toBe(true);
      expect(box.getAttribute('aria-invalid'), box.id).toBe(invalid ? 'true' : null);
      expect(box.getAttribute('aria-describedby'), box.id).toBe(
        invalid ? 'preview-checklist-error' : null,
      );
    }
  });

  it('TC-R1-16-51 (a11y) a refusal notice: error title, focus, and 1 announcement', async () => {
    submitApplication.mockResolvedValue({
      status: 'profile_incomplete',
      missingSections: ['address'],
    });
    const page = show(viewD4());
    expect(document.title.startsWith('Error:')).toBe(false);
    fill(page.container);
    fireEvent.submit(formOf(page.container));
    await waitFor(() => {
      expect(document.activeElement?.id).toBe('rb-submit-notice');
    });
    await waitFor(() => {
      expect(document.title.startsWith('Error: Preview and submit')).toBe(true);
    });
    // The focus reads the notice: no live role inside it reads it a second time.
    const notice = page.container.querySelector('#rb-submit-notice');
    expect(notice?.querySelectorAll('[role="alert"], [role="status"]')).toHaveLength(0);
    expect(notice?.getAttribute('role')).toBeNull();
    expect(notice?.className).toBe('rb-notice-wrap');
    expect(notice?.firstElementChild?.className).toBe('rb-notice rb-notice-danger');
  });

  it('TC-R1-16-65 (a11y) upload_declarations_missing: the notice takes the focus and links to the upload step', async () => {
    submitApplication.mockResolvedValue({
      status: 'upload_declarations_missing',
      declarations: ['signature'],
    });
    const page = show(viewD4());
    fill(page.container);
    fireEvent.submit(formOf(page.container));
    await waitFor(() => {
      expect(document.activeElement?.id).toBe('rb-submit-notice');
    });
    const notice = page.container.querySelector('#rb-submit-notice');
    expect(notice?.textContent).toContain(
      'Tick the declarations of the upload step before you submit: Full signature in longhand.',
    );
    expect(
      [...(notice?.querySelectorAll('a') ?? [])].map((link) => link.getAttribute('href')),
    ).toEqual(['/drives/wbp_cons_2024/apply?section=uploads']);
    await waitFor(() => {
      expect(document.title.startsWith('Error: Preview and submit')).toBe(true);
    });
    // The ticks and the place stay.
    expect((page.container.querySelector('#preview-declaration') as HTMLInputElement).checked).toBe(
      true,
    );
  });

  it('TC-R1-16-16 (a11y) the declaration box is described by its list; the required marks', () => {
    const page = show(viewD4());
    const declaration = page.container.querySelector<HTMLInputElement>('#preview-declaration');
    const list = page.container.querySelector('ol.rb-declare-list');
    expect(list?.id).toBe('preview-declaration-list');
    expect(declaration?.getAttribute('aria-describedby')).toBe('preview-declaration-list');
    fireEvent.submit(formOf(page.container));
    expect(declaration?.getAttribute('aria-describedby')).toBe(
      'preview-declaration-list preview-declaration-error',
    );
    const legend = page.container.querySelector('#preview-checklist legend');
    const label = declaration?.closest('label');
    for (const element of [legend, label]) {
      const mark = element?.querySelector('.rb-req');
      expect(mark?.textContent).toBe('*');
      expect(mark?.getAttribute('aria-hidden')).toBe('true');
    }
  });

  it('TC-R1-16-12 (a11y) the name of each Edit link starts with its visible text', () => {
    for (const lang of ['en', 'bn'] as const) {
      const page = show(viewD4(), lang);
      const links = [...page.container.querySelectorAll('a.rb-grouphead-link')];
      expect(links.length).toBeGreaterThan(0);
      for (const link of links) {
        const visible = link.textContent;
        expect(visible).toBe(t(lang, 'profile.edit'));
        expect(link.getAttribute('aria-label')?.startsWith(visible), lang).toBe(true);
      }
      cleanup();
    }
  });

  /** The text of the lock at the end of the preview, with plain spaces. */
  function lockOf(container: HTMLElement): string {
    const lock = container.querySelector('.rb-preview-lock');
    return (lock?.textContent ?? '').replaceAll('\u00a0', ' ').trim();
  }

  const EDIT_WINDOW = {
    opensAt: '2024-04-08T00:00:00+05:30',
    closesAt: '2024-04-14T23:59:59+05:30',
    maxEdits: 1,
    fields: ['category', 'class_x_year'],
  };

  it('TC-R1-97-71 (text) a drive with no edit keeps the present lock text', () => {
    for (const lang of ['en', 'bn'] as const) {
      const page = show(viewD4(), lang);
      expect(lockOf(page.container)).toBe(t(lang, 'preview.lockNote'));
      cleanup();
    }
    expect(t('en', 'preview.lockNote')).toBe(
      'After you submit, you cannot change this application.',
    );
  });

  it('TC-R1-97-71 (text) a drive with an edit window: the period, the limit and the fields', () => {
    let page = show(viewD4(CODE, { editWindow: EDIT_WINDOW }));
    expect(lockOf(page.container)).toBe(
      'After you submit, you can change some answers 1 time, only in this period: 8 April 2024, 12:00 am to 14 April 2024, 11:59 pm.' +
        'Answers that you can change: Category, Class X: year of pass.',
    );
    expect(page.container.textContent).not.toContain(t('en', 'preview.lockNote'));
    const times = [...page.container.querySelectorAll('.rb-preview-lock time')];
    expect(times.map((time) => time.getAttribute('datetime'))).toEqual([
      '2024-04-07T18:30:00.000Z',
      '2024-04-14T18:29:59.000Z',
    ]);
    cleanup();

    page = show(viewD4(CODE, { editWindow: EDIT_WINDOW }), 'bn');
    const text = lockOf(page.container);
    expect(text).toContain('১ বার');
    expect(text).toContain(': ৮ এপ্রিল ২০২৪, রাত ১২:০০ থেকে ১৪ এপ্রিল ২০২৪, রাত ১১:৫৯');
    const labels = viewD4()
      .form.fields.filter((field) => EDIT_WINDOW.fields.includes(field.id))
      .map((field) => field.label.bn);
    expect(text.endsWith(`${labels.join(', ')}।`)).toBe(true);
    expect(text).not.toMatch(/[A-Za-z0-9]/);
    cleanup();

    // The limit comes from the drive.
    const many = { ...EDIT_WINDOW, maxEdits: 3 };
    page = show(viewD4(CODE, { editWindow: many }));
    expect(lockOf(page.container)).toContain('some answers up to 3 times, only');
    cleanup();
    page = show(viewD4(CODE, { editWindow: many }), 'bn');
    expect(lockOf(page.container)).toContain('৩ বার');
  });

  it('TC-R1-97-71 (layout) the answers, then the checklist and the declaration', () => {
    const page = show(viewD4());
    const answers = page.container.querySelector('.rb-preview-answers');
    const confirm = page.container.querySelector('.rb-preview-confirm');
    expect(answers?.nextElementSibling).toBe(confirm);
    expect(answers?.querySelectorAll('.rb-preview-group')).toHaveLength(5);
    expect(answers?.querySelectorAll('a.rb-grouphead-link')).toHaveLength(4);
    expect(answers?.querySelector('input')).toBeNull();
    for (const selector of [
      '#preview-checklist',
      'ol.rb-declare-list',
      '#preview-declaration',
      '#preview-place',
      '.rb-preview-lock',
    ]) {
      expect(confirm?.querySelector(selector), selector).not.toBeNull();
    }
    expect(page.container.querySelectorAll('input:checked')).toHaveLength(0);
  });
});
