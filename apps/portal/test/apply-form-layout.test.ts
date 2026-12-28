// @vitest-environment jsdom
// The form of a step in layout A (R1-59): the 2 groups of the step card, the span of each field
// from its type (not from its field ID), the new field types of the drive files v2, and no
// candidate value in a log. saveDraftSection and next/navigation are mocks.
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import type { DraftView, FormModel } from '@prb/application/form';
import { cleanup, fireEvent, render, waitFor } from '@testing-library/react';
import { createElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { draftView, driveFile, driveItem, type DriveFile } from './apply-fixtures.js';

const router = vi.hoisted(() => ({ refresh: vi.fn(), push: vi.fn(), replace: vi.fn() }));
vi.mock('next/headers', () => ({
  cookies: () => Promise.resolve({ get: () => undefined }),
}));
vi.mock('next/navigation', () => ({
  redirect: (url: string) => {
    throw new Error(`redirect ${url}`);
  },
  notFound: () => {
    throw new Error('not found');
  },
  useRouter: () => router,
}));
vi.mock('../lib/candidate-api.client.js', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  startDraft: vi.fn(),
  saveDraftSection: vi.fn(),
}));

const client = await import('../lib/candidate-api.client.js');
const { ApplyLive } = await import('../components/apply/ApplyLive.js');
const { SectionForm } = await import('../components/apply/SectionForm.js');
const { ApplyScreen } = await import('../components/apply/ApplyScreen.js');
const { StartPanel } = await import('../components/apply/StartPanel.js');
const { controlOf, inlineChoices, shownOptions, spanOf } =
  await import('../components/apply/span.js');
const saveHook = await import('../components/apply/useDraftSave.js');

const CODE = 'wbp_cons_2024';
const saveDraftSection = vi.mocked(client.saveDraftSection);

type Field = FormModel['fields'][number];
const L = (en: string): { en: string; bn: string } => ({ en, bn: `বাংলা ${en}` });

function showForm(view: DraftView, sectionId: string, step = 1, total = 5) {
  return render(
    createElement(
      ApplyLive,
      null,
      createElement(SectionForm, { lang: 'en', view, sectionId, step, total }),
    ),
  );
}

/** For each item of each field grid: [field ID, class]. */
function spans(container: HTMLElement): [string, string][] {
  return [...container.querySelectorAll('.rb-fieldgrid > *')].map((item) => {
    const profile = item.querySelector('.rb-rofield');
    const control = item.querySelector('input, select');
    const id =
      profile !== null
        ? (profile.parentElement?.id ?? '')
        : (control?.getAttribute('name') ?? control?.id ?? '').replace(/-day$/, '');
    return [id, item.className];
  });
}

function checkClasses(container: HTMLElement): void {
  for (const item of container.querySelectorAll('.rb-fieldgrid > *')) {
    expect(item.classList).toHaveLength(1);
    expect(item.className).toMatch(/^rb-span-[123]$/);
  }
  expect(container.querySelector('[style]')).toBeNull();
}

/** A view of the drive with all fields of the section visible. */
function allVisible(view: DraftView): DraftView {
  return { ...view, visibleFields: view.form.fields.map((field) => field.id) };
}

beforeEach(() => {
  vi.stubGlobal(
    'fetch',
    vi.fn(() => Promise.reject(new Error('no fetch in this test'))),
  );
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('the step card of a section', () => {
  it('TC-R1-59-23 grouping in the composition', async () => {
    const form: FormModel = {
      sections: [
        { id: 's1', title: L('Step one') },
        { id: 's2', title: L('Step two') },
      ],
      fields: [
        { id: 'a', section: 's1', type: 'text', maxLength: 30, required: true, label: L('Aa') },
        { id: 'b', section: 's1', type: 'yes_no', required: true, label: L('Bb') },
        { id: 'c', section: 's1', type: 'date', required: true, label: L('Cc') },
        {
          id: 'd',
          section: 's1',
          type: 'text',
          maxLength: 30,
          required: false,
          label: L('Dd'),
          showIf: { op: 'is_true', field: 'b' },
        },
        { id: 'e', section: 's2', type: 'text', maxLength: 30, required: false, label: L('Ee') },
      ] as Field[],
      crossFieldRules: [],
    };
    const view = draftView(CODE, {
      form,
      values: { a: 'XYZ', c: '1990-01-31' },
      fromProfile: ['a', 'c'],
      visibleFields: ['a', 'b', 'c', 'e'],
      sections: [
        { id: 's1', state: 'not_started' },
        { id: 's2', state: 'not_started' },
      ],
    });
    const { container } = showForm(view, 's1', 1, 4);
    expect([...container.querySelectorAll('h3')].map((h) => h.textContent)).toEqual([
      'From your profile',
      'For this advertisement',
    ]);
    const grids = [...container.querySelectorAll('.rb-fieldgrid')];
    expect(grids).toHaveLength(2);
    expect(spans(grids[0] as HTMLElement).map(([id]) => id)).toEqual(['a', 'c']);
    expect(grids[0]?.querySelectorAll('.rb-rofield')).toHaveLength(2);
    expect(spans(grids[1] as HTMLElement).map(([id]) => id)).toEqual(['b']);
    expect(container.querySelector('#d, [name="d"], #e, [name="e"]')).toBeNull();
    for (const id of ['a', 'c']) {
      expect(container.querySelector(`#${id}`)?.querySelector('[name]')).toBeNull();
    }
    expect(container.querySelectorAll('input[name="b"]')).toHaveLength(2);
    const body = container.querySelector('.rb-stepcard-body');
    expect(body).not.toBeNull();
    expect(body?.querySelector('.rb-errsum')).toBeNull();

    const formElement = container.querySelector('form');
    if (formElement === null) throw new Error('no form');
    fireEvent.submit(formElement);
    await waitFor(() => {
      expect(body?.querySelector('.rb-errsum')).not.toBeNull();
    });
    const summary = body?.querySelector('.rb-errsum');
    const heading = body?.querySelector('.rb-grouphead');
    expect(
      summary !== null &&
        summary !== undefined &&
        heading !== null &&
        heading !== undefined &&
        (summary.compareDocumentPosition(heading) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0,
    ).toBe(true);
  });

  it('TC-R1-59-24 span of each v1 field from its type', () => {
    const base = allVisible(draftView(CODE, { fromProfile: [] }));
    // (a)
    let page = showForm(base, 'service', 2);
    const a = spans(page.container);
    expect(a).toEqual([
      ['service_group', 'rb-span-3'],
      ['service_years', 'rb-span-1'],
      ['service_months', 'rb-span-1'],
      ['service_days', 'rb-span-1'],
      ['nco', 'rb-span-1'],
      ['msp', 'rb-span-1'],
      ['msp_from', 'rb-span-1'],
      ['msp_to', 'rb-span-1'],
    ]);
    checkClasses(page.container);
    // TC-R1-59-27: a radio list of 5 or more choices lays out its choices in rows, not 1 per line.
    const group = page.container
      .querySelector('input[name="service_group"]')
      ?.closest('.rb-choices');
    expect(group?.classList.contains('rb-choices-inline')).toBe(true);
    cleanup();

    // (b)
    page = showForm(
      allVisible(draftView(CODE, { fromProfile: [], values: { gender: 'T' } })),
      'personal',
      1,
    );
    expect(spans(page.container)).toEqual([
      ['birth_date', 'rb-span-1'],
      // Radios that show the declaration (R1-141).
      ['gender', 'rb-span-3'],
      ['tg_declaration', 'rb-span-1'],
      ['category', 'rb-span-3'],
      ['domicile_state', 'rb-span-1'],
      ['ews', 'rb-span-1'],
    ]);
    checkClasses(page.container);
    cleanup();

    // (c) a span key of the configuration is not read. The check of @prb/rules refuses a form
    // with this key, so the test gives the fields to spanOf directly.
    for (const field of base.form.fields.filter((item) => item.section === 'service')) {
      const extra = field.id === 'service_years' ? 3 : field.id === 'service_group' ? 1 : undefined;
      const withSpan = (extra === undefined ? field : { ...field, span: extra }) as Field;
      const expected = a.find(([id]) => id === field.id)?.[1];
      expect(`rb-span-${String(spanOf(withSpan, base))}`, field.id).toBe(expected);
    }

    // The normal view of P1: the 5 profile values; a profile value has the span of a select.
    page = showForm(draftView(CODE), 'personal', 1);
    const profile = spans(page.container);
    expect(profile.find(([id]) => id === 'category')).toEqual(['category', 'rb-span-1']);
    checkClasses(page.container);
  });

  it('TC-R1-121-07 each list of each drive file: the full row only for 5 or more radios or a list that shows more fields (R1-141)', () => {
    const root = join(process.cwd(), '../../drives');
    const files = readdirSync(root, { recursive: true, encoding: 'utf8' }).filter((name) =>
      /v\d+\.json$/.test(name),
    );
    expect(files.length).toBeGreaterThanOrEqual(7);
    const full: string[] = [];
    for (const file of files) {
      const { form } = (JSON.parse(readFileSync(join(root, file), 'utf8')) as DriveFile).rules;
      const view = draftView(CODE, { form });
      for (const field of form.fields.filter((item) => item.type === 'pick_list')) {
        const profile = view.fromProfile.includes(field.id);
        const choices = shownOptions(field, view).length;
        const radios = !profile && controlOf(field, view) === 'radios';
        const at = `${file} ${field.id}`;
        const wide = radios && (choices > 4 || field.id === 'service_group');
        expect(spanOf(field, view), at).toBe(wide ? 3 : 1);
        expect(inlineChoices(field, view) && !profile, at).toBe(wide);
        if (spanOf(field, view) === 3) full.push(at.replaceAll('\\', '/'));
      }
    }
    // The lists of today: no other list of a drive changes. kp_cons_2024: 4 radios (R1-141).
    expect(full.sort()).toEqual([
      'kp_cons_2024/v1.json service_group',
      'kp_cons_2024/v2.json service_group',
      'kp_si_2023/v1.json post_option',
      'wbp_cons_2024/v1.json service_group',
      'wbp_cons_2024/v2.json service_group',
    ]);
  });

  it('R1-141 the service step: the choice, then years, months and days on 1 row, then the long question', () => {
    const number = { type: 'number', min: 0, max: 40, decimals: 0, required: true };
    const showIf = { op: 'eq', field: 'group', value: 'E' };
    const form = {
      sections: [{ id: 's1', title: L('Service') }],
      fields: [
        {
          id: 'group',
          section: 's1',
          type: 'pick_list',
          required: true,
          label: L('Ex-serviceman'),
          options: [
            { code: 'N', label: L('No') },
            { code: 'E', label: L('Yes, ex-serviceman') },
          ],
        },
        { id: 'years', section: 's1', label: L('Completed service: years'), showIf, ...number },
        { id: 'months', section: 's1', label: L('Service: months'), showIf, ...number },
        { id: 'days', section: 's1', label: L('Service: days'), showIf, ...number },
        {
          id: 'agniveer',
          section: 's1',
          type: 'yes_no',
          required: true,
          label: L('Are you an ex-Agniveer of the Indian Armed Forces?'),
        },
        {
          id: 'msp',
          section: 's1',
          type: 'yes_no',
          required: true,
          label: L('Are you a Meritorious Sports Person?'),
        },
      ],
      crossFieldRules: [],
    } as unknown as FormModel;
    const view = allVisible(
      draftView(CODE, {
        form,
        values: {},
        fromProfile: [],
        sections: [{ id: 's1', state: 'not_started' }],
      }),
    );
    const { container } = showForm(view, 's1', 1, 1);
    expect(spans(container)).toEqual([
      ['group', 'rb-span-3'],
      ['years', 'rb-span-1'],
      ['months', 'rb-span-1'],
      ['days', 'rb-span-1'],
      ['agniveer', 'rb-span-2'],
      ['msp', 'rb-span-1'],
    ]);
    const group = container.querySelector('input[name="group"]')?.closest('.rb-choices');
    expect(group?.classList.contains('rb-choices-inline')).toBe(true);
  });

  it('TC-R1-59-25 new field types of v2 render with no new layout code', () => {
    const options = (n: number) =>
      Array.from({ length: n }, (_, index) => ({
        code: `o${String(index)}`,
        label: L(`Option ${String(index)}`),
      }));
    const form = structuredClone(driveFile(CODE).rules.form);
    form.sections.push({ id: 'other', title: L('Other details') });
    const added = [
      { id: 'gov_employed', type: 'yes_no' },
      { id: 'gov_org', type: 'text', maxLength: 200 },
      { id: 'nco_reg', type: 'text', maxLength: 30 },
      { id: 't60', type: 'text', maxLength: 60 },
      { id: 't61', type: 'text', maxLength: 61 },
      { id: 'msp_area', type: 'pick_list', options: options(12) },
      { id: 'p4', type: 'pick_list', options: options(4) },
      { id: 'p6', type: 'pick_list', options: options(6) },
      { id: 'p7', type: 'pick_list', options: options(7) },
    ].map((field) => ({
      ...field,
      section: 'other',
      required: true,
      label: L(`Label ${field.id}`),
    })) as Field[];
    form.fields.push(...added);
    const view = allVisible(draftView(CODE, { form, fromProfile: [] }));
    const { container } = showForm(view, 'other', 4, 6);
    expect(spans(container)).toEqual([
      ['gov_employed', 'rb-span-1'],
      ['gov_org', 'rb-span-2'],
      ['nco_reg', 'rb-span-1'],
      ['t60', 'rb-span-1'],
      ['t61', 'rb-span-2'],
      ['msp_area', 'rb-span-1'],
      ['p4', 'rb-span-1'],
      ['p6', 'rb-span-3'],
      ['p7', 'rb-span-1'],
    ]);
    checkClasses(container);
    expect(container.querySelector('select[name="msp_area"]')).not.toBeNull();
    expect(container.querySelector('select[name="p7"]')).not.toBeNull();
    expect(container.querySelectorAll('input[type="radio"][name="p4"]')).toHaveLength(4);
    expect(container.querySelectorAll('input[type="radio"][name="p6"]')).toHaveLength(6);
    // TC-R1-59-27: radios of span 2 (more than 4) are inline; radios of span 1 stay 1 per line.
    const choices = (name: string) =>
      container.querySelector(`input[name="${name}"]`)?.closest('.rb-choices');
    expect(choices('p6')?.classList.contains('rb-choices-inline')).toBe(true);
    expect(choices('p4')?.classList.contains('rb-choices-inline')).toBe(false);
    for (const [id, max] of [
      ['gov_org', '200'],
      ['nco_reg', '30'],
      ['t60', '60'],
      ['t61', '61'],
    ] as const) {
      const input = container.querySelector(`input[name="${id}"]`);
      expect(input?.getAttribute('maxlength'), id).toBe(max);
      const label = container.querySelector(`label[for="${input?.id ?? ''}"]`);
      expect(label?.textContent, id).toContain(`Label ${id}`);
    }
  });

  it('TC-R1-59-50 (render) no candidate value in a log', async () => {
    const spies = (['log', 'info', 'warn', 'error', 'debug'] as const).map((name) =>
      vi.spyOn(console, name),
    );
    const view = draftView(CODE);
    render(createElement(ApplyScreen, { lang: 'en', view, sectionParam: undefined }));
    cleanup();
    render(createElement(StartPanel, { lang: 'en', item: driveItem() }));
    cleanup();

    // Errors: the section "Service" with no answer.
    const errors = showForm(view, 'service', 2);
    const errorForm = errors.container.querySelector('form');
    if (errorForm === null) throw new Error('no form');
    fireEvent.submit(errorForm);
    await waitFor(() => {
      expect(errors.container.querySelector('.rb-errsum')).not.toBeNull();
    });
    cleanup();

    // No error: the section "Personal details" of P1 has only profile values.
    saveDraftSection.mockResolvedValue({ status: 'saved', view: { ...view, version: 2 } });
    const saved = showForm(view, 'personal', 1);
    const savedForm = saved.container.querySelector('form');
    if (savedForm === null) throw new Error('no form');
    fireEvent.submit(savedForm);
    await waitFor(() => {
      expect(saveDraftSection).toHaveBeenCalledTimes(1);
    });
    await waitFor(() => {
      expect(router.push).toHaveBeenCalled();
    });
    for (const spy of spies) expect(spy).not.toHaveBeenCalled();
  });

  it('TC-R1-59-39 W6 in the error list of the save hook', async () => {
    // The function is a new export: read it by name, so that the test compiles before it exists.
    type ShownErrorsOf = (
      lang: 'en' | 'bn',
      form: FormModel,
      issues: {
        path: string;
        fieldId: string;
        code: string;
        params: Record<string, string | number>;
      }[],
    ) => { field: string; fieldId: string; message: string }[];
    const shownErrorsOf = (saveHook as unknown as Record<string, unknown>).shownErrorsOf as
      ShownErrorsOf | undefined;
    expect(typeof shownErrorsOf).toBe('function');
    if (shownErrorsOf === undefined) return;
    const base = draftView(CODE);
    const form = base.form;
    const issue = (
      fieldId: string,
      code: string,
      params: Record<string, string | number> = {},
    ) => ({
      path: fieldId === '' ? 'values' : `values.${fieldId}`,
      fieldId,
      code,
      params,
    });
    const range = issue('service_years', 'above_max');
    const required = issue('service_years', 'required');
    // (a)
    expect(shownErrorsOf('en', form, [range]).map((error) => error.message)).toEqual([
      'Enter a number from 0 to 40 for "Service: years".',
    ]);
    expect(shownErrorsOf('en', form, [required]).map((error) => error.message)).toEqual([
      'Enter "Service: years".',
    ]);

    // The rendered form: the answers of the view pass the check of the browser.
    const view = draftView(CODE, {
      values: {
        ...base.values,
        service_group: 'H',
        service_years: 3,
        service_months: 0,
        service_days: 0,
        nco: false,
        msp: false,
      },
      visibleFields: [...base.visibleFields, 'service_years', 'service_months', 'service_days'],
    });
    saveDraftSection
      .mockResolvedValueOnce({ status: 'invalid', fields: [range] })
      .mockResolvedValueOnce({ status: 'invalid', fields: [required] });
    const { container } = showForm(view, 'service', 2);
    const formElement = container.querySelector('form');
    if (formElement === null) throw new Error('no form');
    fireEvent.submit(formElement);
    await waitFor(() => {
      expect(container.querySelector('.rb-errsum a')?.textContent).toContain('from 0 to 40');
    });
    fireEvent.submit(formElement);
    await waitFor(() => {
      expect(container.querySelector('.rb-errsum a')?.textContent).toBe('Enter "Service: years".');
    });
    expect(container.querySelectorAll('.rb-errsum a')).toHaveLength(1);
    expect(container.querySelector('#service_years-error')?.textContent).toContain(
      'Enter "Service: years".',
    );
    expect(container.textContent).not.toContain('from 0 to 40');

    // (b) 2 issues of 1 field: 1 item with the text of the first issue.
    const ruleId = form.crossFieldRules[0]?.id ?? '';
    const two = shownErrorsOf('en', form, [
      required,
      issue('service_years', 'cross_field', { ruleId }),
    ]);
    expect(two.map((error) => error.message)).toEqual(['Enter "Service: years".']);
    // 2 issues with the field ID '' both stay.
    const whole = shownErrorsOf('en', form, [issue('', 'too_large'), issue('', 'unknown_field')]);
    expect(whole).toHaveLength(2);

    // The rendered field shows the same text as the summary link.
    cleanup();
    saveDraftSection.mockResolvedValueOnce({
      status: 'invalid',
      fields: [required, issue('service_years', 'cross_field', { ruleId })],
    });
    const again = showForm(view, 'service', 2);
    const againForm = again.container.querySelector('form');
    if (againForm === null) throw new Error('no form');
    fireEvent.submit(againForm);
    await waitFor(() => {
      expect(again.container.querySelector('.rb-errsum a')).not.toBeNull();
    });
    const links = [...again.container.querySelectorAll('.rb-errsum a')];
    expect(links.map((link) => link.textContent)).toEqual(['Enter "Service: years".']);
    expect(again.container.querySelector('#service_years-error')?.textContent).toContain(
      links[0]?.textContent ?? '?',
    );
  });
});
