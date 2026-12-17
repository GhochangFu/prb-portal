// The texts of a refused final submit (R1-16 Task 7): the notice of each code and the field errors,
// in en and bn, and the call of the submit route with fetch as a mock.
import { formatDateTime, t, type Lang } from '@prb/ui';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  saveDraftSection,
  submitApplication,
  type SubmitResult,
} from '../lib/candidate-api.client.js';
import { draftView } from './apply-fixtures.js';

const { submitErrorsOf, submitNoticeOf } = await import('../components/apply/preview/notice.js');

const CODE = 'wbp_cons_2024';
const PATH = `/candidate/v1/drives/${CODE}/application/submit`;
const BODY = {
  version: 3,
  checklist: ['name', 'birth_date', 'gender', 'category', 'domicile_state', 'photo', 'signature'],
  declaration: true,
  place: 'Kolkata',
  language: 'en' as const,
  checklistDigest: '0123456789abcdef'.repeat(4),
};

/** The codes of the table of codes of the test-case file. */
const CODES = [
  'drive_not_found',
  'draft_not_found',
  'drive_not_open',
  'draft_changed',
  'profile_incomplete',
  'section_incomplete',
  'upload_incomplete',
  'upload_declarations_missing',
  'not_eligible',
  'checklist_not_ticked',
  'declaration_not_ticked',
  'place_required',
  'place_too_long',
  'place_invalid',
  'application_submitted',
  'profile_changed',
];

function answer(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

function checkText(text: string): void {
  for (const code of CODES) expect(text).not.toContain(code);
  expect(text).not.toMatch(/(?<![0-9])[45][0-9]{2}(?![0-9])/);
  expect(text).not.toContain('Error');
}

const NOTICE_RESULTS: SubmitResult[] = [
  { status: 'profile_incomplete', missingSections: ['address'] },
  { status: 'section_incomplete', sections: ['service'] },
  { status: 'upload_incomplete', slots: ['signature'] },
  { status: 'refused', code: 'drive_not_open' },
  { status: 'refused', code: 'draft_changed' },
  { status: 'refused', code: 'not_eligible' },
  { status: 'unavailable' },
  { status: 'failed' },
  { status: 'upload_declarations_missing', declarations: ['photo', 'signature'] },
  { status: 'refused', code: 'profile_changed' },
];

describe('the notice of a refused submit', () => {
  it('TC-R1-16-54 text of each refusal code', () => {
    const view = draftView(CODE);
    // en
    expect(submitNoticeOf('en', view, NOTICE_RESULTS[0] as SubmitResult)).toEqual({
      text: 'Complete your profile before you submit. Missing: Address.',
      links: [{ href: '/profile', text: 'Edit profile' }],
    });
    expect(submitNoticeOf('en', view, NOTICE_RESULTS[1] as SubmitResult)).toEqual({
      text: 'Complete these steps before you submit: Service.',
      links: [{ href: '/drives/wbp_cons_2024/apply?section=service', text: 'Service' }],
    });
    expect(submitNoticeOf('en', view, NOTICE_RESULTS[2] as SubmitResult)).toEqual({
      text: 'Add these files before you submit: Signature.',
      links: [
        {
          href: '/drives/wbp_cons_2024/apply?section=uploads',
          text: 'Photo, signature and documents',
        },
      ],
    });
    expect(submitNoticeOf('en', view, NOTICE_RESULTS[3] as SubmitResult)).toEqual({
      text: 'Applications for this drive closed on 5 April 2024, 11:59 pm.',
      links: [],
    });
    expect(submitNoticeOf('en', view, NOTICE_RESULTS[4] as SubmitResult)?.text).toBe(
      t('en', 'apply.changed'),
    );
    expect(submitNoticeOf('en', view, NOTICE_RESULTS[5] as SubmitResult)?.text).toBe(
      t('en', 'submit.error.notEligible'),
    );
    expect(submitNoticeOf('en', view, NOTICE_RESULTS[6] as SubmitResult)?.text).toBe(
      t('en', 'apply.unavailable'),
    );
    expect(submitNoticeOf('en', view, NOTICE_RESULTS[7] as SubmitResult)?.text).toBe(
      t('en', 'submit.error.failed'),
    );
    expect(submitNoticeOf('en', view, { status: 'refused', code: 'profile_changed' })).toEqual({
      text: 'Your profile changed after this page was opened. We loaded the latest details. Check them and tick the boxes again.',
      links: [],
    });
    expect(submitNoticeOf('bn', view, { status: 'refused', code: 'profile_changed' })?.text).toBe(
      t('bn', 'submit.error.profileChanged'),
    );
    // A slot with no file in the view shows the title of the upload step.
    expect(
      submitNoticeOf('en', view, { status: 'upload_incomplete', slots: ['document.caste'] })?.text,
    ).toBe('Add these files before you submit: Photo, signature and documents.');

    // bn
    const bn = (result: SubmitResult) => submitNoticeOf('bn', view, result);
    expect(bn(NOTICE_RESULTS[0] as SubmitResult)).toEqual({
      text: t('bn', 'submit.error.profile', { sections: t('bn', 'profile.section.address') }),
      links: [{ href: '/bn/profile', text: t('bn', 'apply.editProfile') }],
    });
    expect(bn(NOTICE_RESULTS[1] as SubmitResult)).toEqual({
      text: t('bn', 'submit.error.sections', { steps: 'পরিষেবা' }),
      links: [{ href: '/bn/drives/wbp_cons_2024/apply?section=service', text: 'পরিষেবা' }],
    });
    expect(bn(NOTICE_RESULTS[2] as SubmitResult)).toEqual({
      text: t('bn', 'submit.error.uploads', { files: 'স্বাক্ষর' }),
      links: [
        {
          href: '/bn/drives/wbp_cons_2024/apply?section=uploads',
          text: t('bn', 'upload.stepTitle'),
        },
      ],
    });
    expect(bn(NOTICE_RESULTS[3] as SubmitResult)?.text).toBe(
      t('bn', 'apply.closed', { date: formatDateTime(view.closesAt, 'bn') }),
    );
    expect(bn(NOTICE_RESULTS[4] as SubmitResult)?.text).toBe(t('bn', 'apply.changed'));
    expect(bn(NOTICE_RESULTS[5] as SubmitResult)?.text).toBe(t('bn', 'submit.error.notEligible'));
    expect(bn(NOTICE_RESULTS[6] as SubmitResult)?.text).toBe(t('bn', 'apply.unavailable'));
    expect(bn(NOTICE_RESULTS[7] as SubmitResult)?.text).toBe(t('bn', 'submit.error.failed'));

    for (const lang of ['en', 'bn'] as const) {
      for (const result of NOTICE_RESULTS) {
        const notice = submitNoticeOf(lang, view, result);
        expect(notice).toBeDefined();
        checkText(notice?.text ?? '');
        for (const link of notice?.links ?? []) checkText(link.text);
        // A result with a notice has no field error.
        expect(submitErrorsOf(lang, view, result)).toEqual([]);
      }
      // No notice: the field errors, a submitted application and the log-in page.
      const none: SubmitResult[] = [
        { status: 'submitted', view },
        { status: 'unauthorized' },
        { status: 'checklist_not_ticked', items: ['gender'] },
        { status: 'refused', code: 'declaration_not_ticked' },
        { status: 'refused', code: 'place_required' },
        { status: 'refused', code: 'place_too_long' },
        { status: 'refused', code: 'place_invalid' },
      ];
      for (const result of none) expect(submitNoticeOf(lang, view, result)).toBeUndefined();
    }

    // The 5 field errors.
    const errors = (lang: Lang) =>
      [
        { status: 'checklist_not_ticked', items: ['gender', 'photo'] },
        { status: 'refused', code: 'declaration_not_ticked' },
        { status: 'refused', code: 'place_required' },
        { status: 'refused', code: 'place_too_long' },
        { status: 'refused', code: 'place_invalid' },
      ].flatMap((result) => submitErrorsOf(lang, view, result as SubmitResult));
    expect(errors('en')).toEqual([
      { field: 'preview-check-gender', message: 'Tick each box of the checklist.' },
      { field: 'preview-declaration', message: 'Tick the declaration.' },
      { field: 'preview-place', message: 'Enter the place.' },
      { field: 'preview-place', message: 'Enter a place of 50 characters or fewer.' },
      {
        field: 'preview-place',
        message: 'Remove the characters that are not allowed from the place.',
      },
    ]);
    expect(errors('bn').map((error) => error.message)).toEqual([
      t('bn', 'preview.error.checklist'),
      t('bn', 'preview.error.declaration'),
      t('bn', 'preview.error.place'),
      t('bn', 'preview.error.placeLong', { max: '৫০' }),
      t('bn', 'preview.error.placeInvalid'),
    ]);
    for (const error of [...errors('en'), ...errors('bn')]) checkText(error.message);
  });
});

describe('the notice of the upload declarations (after R1-60)', () => {
  it('TC-R1-16-65 (unit) upload_declarations_missing names the declarations and links to the upload step', () => {
    const view = draftView(CODE);
    expect(
      submitNoticeOf('en', view, {
        status: 'upload_declarations_missing',
        declarations: ['photo', 'signature'],
      }),
    ).toEqual({
      text: 'Tick the declarations of the upload step before you submit: Photograph, Full signature in longhand.',
      links: [
        {
          href: '/drives/wbp_cons_2024/apply?section=uploads',
          text: 'Photo, signature and documents',
        },
      ],
    });
    expect(
      submitNoticeOf('bn', view, {
        status: 'upload_declarations_missing',
        declarations: ['photo'],
      }),
    ).toEqual({
      text: t('bn', 'submit.error.uploadDeclarations', { items: t('bn', 'upload.photo.title') }),
      links: [
        {
          href: '/bn/drives/wbp_cons_2024/apply?section=uploads',
          text: t('bn', 'upload.stepTitle'),
        },
      ],
    });
    expect(
      submitErrorsOf('en', view, {
        status: 'upload_declarations_missing',
        declarations: ['photo'],
      }),
    ).toEqual([]);
  });
});

describe('the call of the submit route', () => {
  const fetchMock = vi.fn<typeof fetch>();

  beforeEach(() => {
    vi.stubGlobal('fetch', fetchMock);
    fetchMock.mockReset();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('TC-R1-16-54 (client) the answer of each code, of 401, 500, 503 and a network error', async () => {
    const view = draftView(CODE, { state: 'submitted', applicationNo: 'WC24000001' });
    fetchMock.mockResolvedValueOnce(answer(200, view));
    expect(await submitApplication(CODE, BODY)).toEqual({ status: 'submitted', view });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] ?? [];
    expect(url).toBe(PATH);
    expect(init?.method).toBe('POST');
    expect(init?.credentials).toBe('same-origin');
    expect(JSON.parse(init?.body as string)).toEqual(BODY);
    expect(Object.keys(JSON.parse(init?.body as string) as object).sort()).toEqual([
      'checklist',
      'checklistDigest',
      'declaration',
      'language',
      'place',
      'version',
    ]);

    const cases: [number, unknown, SubmitResult][] = [
      [200, { not: 'a view' }, { status: 'failed' }],
      [401, { error: 'unauthorized' }, { status: 'unauthorized' }],
      [500, { error: 'internal' }, { status: 'failed' }],
      [400, { error: 'bad_request' }, { status: 'failed' }],
      [404, { error: 'draft_not_found' }, { status: 'failed' }],
      [503, { error: 'drive_unavailable' }, { status: 'unavailable' }],
      [503, { error: 'other' }, { status: 'failed' }],
      [409, { error: 'unknown_code' }, { status: 'failed' }],
      [
        409,
        { error: 'profile_incomplete', missingSections: ['address'] },
        { status: 'profile_incomplete', missingSections: ['address'] },
      ],
      [
        409,
        { error: 'section_incomplete', sections: ['service'] },
        { status: 'section_incomplete', sections: ['service'] },
      ],
      [
        409,
        { error: 'upload_incomplete', slots: ['signature'] },
        { status: 'upload_incomplete', slots: ['signature'] },
      ],
      [409, { error: 'upload_incomplete', slots: 'signature' }, { status: 'failed' }],
      [409, { error: 'section_incomplete', sections: [3] }, { status: 'failed' }],
      [409, { error: 'not_eligible', rules: ['age'] }, { status: 'refused', code: 'not_eligible' }],
      [409, { error: 'drive_not_open' }, { status: 'refused', code: 'drive_not_open' }],
      [409, { error: 'draft_changed' }, { status: 'refused', code: 'draft_changed' }],
      [409, { error: 'profile_changed' }, { status: 'refused', code: 'profile_changed' }],
      [
        422,
        { error: 'checklist_not_ticked', items: ['gender'] },
        { status: 'checklist_not_ticked', items: ['gender'] },
      ],
      [422, { error: 'checklist_not_ticked' }, { status: 'failed' }],
      [
        422,
        { error: 'declaration_not_ticked' },
        { status: 'refused', code: 'declaration_not_ticked' },
      ],
      [422, { error: 'place_required' }, { status: 'refused', code: 'place_required' }],
      [422, { error: 'place_too_long' }, { status: 'refused', code: 'place_too_long' }],
      [422, { error: 'place_invalid' }, { status: 'refused', code: 'place_invalid' }],
      [
        422,
        { error: 'upload_declarations_missing', declarations: ['signature'] },
        { status: 'upload_declarations_missing', declarations: ['signature'] },
      ],
      [422, { error: 'upload_declarations_missing', declarations: 'photo' }, { status: 'failed' }],
    ];
    for (const [status, body, result] of cases) {
      fetchMock.mockResolvedValueOnce(answer(status, { ...(body as object), requestId: 'r' }));
      expect(
        await submitApplication(CODE, BODY),
        `${String(status)} ${JSON.stringify(body)}`,
      ).toEqual(result);
    }
    fetchMock.mockRejectedValueOnce(new TypeError('network'));
    expect(await submitApplication(CODE, BODY)).toEqual({ status: 'failed' });
  });

  it('TC-R1-16-54 (client) a save after the submit gives submitted', async () => {
    fetchMock.mockResolvedValueOnce(
      answer(409, { error: 'application_submitted', requestId: 'r' }),
    );
    expect(await saveDraftSection(CODE, 'service', { version: 1, values: {} })).toEqual({
      status: 'submitted',
    });
  });
});

describe('R1-61 the notice of the pending sections', () => {
  it('R1-61 P9 the profile_incomplete notice names the pending sections', () => {
    const notice = submitNoticeOf('en', draftView(CODE), {
      status: 'profile_incomplete',
      missingSections: ['personal', 'education'],
    });
    expect(notice?.text).toContain('Personal details');
    expect(notice?.text).toContain('Education');
    expect(notice?.links).toEqual([{ href: '/profile', text: 'Edit profile' }]);
  });
});
