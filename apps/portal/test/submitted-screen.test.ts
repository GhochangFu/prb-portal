// @vitest-environment jsdom
// The confirmation and the read-only application after the final submit (R1-16 Task 9), the
// locked preview, and the upload step that goes to the preview. The API files and next/navigation
// are mocks.
import type { DraftView } from '@prb/application/form';
import { t } from '@prb/ui';
import { cleanup, fireEvent, render, waitFor } from '@testing-library/react';
import { createElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { draftView, declaredBoth } from './apply-fixtures.js';

const router = vi.hoisted(() => ({ refresh: vi.fn(), push: vi.fn(), replace: vi.fn() }));
vi.mock('next/headers', () => ({
  cookies: () => Promise.resolve({ get: () => undefined }),
}));
vi.mock('next/navigation', () => ({
  useRouter: () => router,
  redirect: (url: string) => {
    throw new Error(`redirect ${url}`);
  },
  notFound: () => {
    throw new Error('not found');
  },
}));
vi.mock('../lib/candidate-api.server.js', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  loadDraft: vi.fn(),
  loadDrives: vi.fn(),
}));
vi.mock('../lib/candidate-api.client.js', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  submitApplication: vi.fn(),
  loadFileLink: vi.fn(),
}));

const client = await import('../lib/candidate-api.client.js');
const { ApplyScreen } = await import('../components/apply/ApplyScreen.js');
const { ApplyLive } = await import('../components/apply/ApplyLive.js');
const { SubmittedScreen } = await import('../components/apply/preview/SubmittedScreen.js');
const { UploadStep } = await import('../components/apply/upload/UploadStep.js');

const loadFileLink = vi.mocked(client.loadFileLink);
const CODE = 'wbp_cons_2024';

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

function complete(changes: Partial<DraftView> = {}): DraftView {
  const view = draftView(CODE);
  return {
    ...view,
    values: { ...D3_VALUES },
    visibleFields: view.form.fields
      .filter(
        (field) =>
          field.showIf === undefined ||
          ['service_years', 'service_months', 'service_days', 'hs_year'].includes(field.id),
      )
      .map((field) => field.id),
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

function submitted(changes: Partial<DraftView> = {}): DraftView {
  return complete({
    state: 'submitted',
    applicationNo: 'WC24000001',
    submittedAt: '2024-03-10T06:30:00.000Z',
    place: 'Kolkata',
    ...changes,
  });
}

function textOf(element: Element | null | undefined): string {
  return (element?.textContent ?? '').replace(/\s+/g, ' ').trim();
}

beforeEach(() => {
  loadFileLink.mockResolvedValue('http://127.0.0.1:9000/b/preview.jpg');
});

afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});

describe('the confirmation', () => {
  it('TC-R1-16-48 (unit) the confirmation', () => {
    let page = render(createElement(SubmittedScreen, { lang: 'en', view: submitted() }));
    const { container } = page;
    const h2 = [...container.querySelectorAll('h2')].map((h) => textOf(h));
    expect(h2).toContain('Application submitted');
    const pairs = [...container.querySelectorAll('dl.rb-kv > div')].map((row) => [
      textOf(row.querySelector('dt')),
      textOf(row.querySelector('dd')),
    ]);
    expect(pairs).toContainEqual(['Application number', 'WC24000001']);
    expect(pairs).toContainEqual(["Candidate's name", 'ANANYA MONDAL']);
    expect(textOf(container)).toContain('Submitted on 10 March 2024, 12:00 pm');
    const pay = page.getByRole('button', { name: 'Pay the fee' });
    expect(pay.getAttribute('aria-disabled')).toBe('true');
    const note = document.getElementById(pay.getAttribute('aria-describedby') ?? '');
    expect(textOf(note)).toBe('Payment is not open yet.');
    expect(textOf(container)).not.toContain('R1-18');
    cleanup();

    page = render(createElement(SubmittedScreen, { lang: 'bn', view: submitted() }));
    const bn = textOf(page.container);
    expect(bn).toContain('১০ মার্চ ২০২৪');
    expect(bn).toContain('WC24000001');
    expect(bn).not.toMatch(/10 March|12:00/);
  });

  it('TC-R1-121-04 the dates in which some answers can still change, in the band', () => {
    const EDIT = {
      opensAt: '2024-04-08T00:00:00+05:30',
      closesAt: '2024-04-14T23:59:59+05:30',
      maxEdits: 1,
      fields: ['service_years', 'class_x_year'],
    };
    const show = (editWindow: DraftView['editWindow'], lang: 'en' | 'bn' = 'en') => {
      cleanup();
      return render(createElement(SubmittedScreen, { lang, view: submitted({ editWindow }) }))
        .container;
    };
    const controls = (root: HTMLElement) =>
      [...root.querySelectorAll('a, button, input')].map((item) => textOf(item));
    const none = show(null);
    const plain = textOf(none);
    const before = controls(none);
    expect(plain).not.toContain('only in this period');

    let page = show(EDIT);
    const band = page.querySelector('section.rb-submitted');
    const text =
      'You can still change some answers 1 time, only in this period: ' +
      '8 April 2024, 12:00 am to 14 April 2024, 11:59 pm.';
    expect(textOf(band)).toContain(text);
    expect(textOf(band)).toMatch(/Answers that you can change: Service: years, [^.]+\./);
    expect(
      [...page.querySelectorAll('.rb-submitted time')].map((x) => x.getAttribute('datetime')),
    ).toEqual(['2024-04-07T18:30:00.000Z', '2024-04-14T18:29:59.000Z']);
    // Before the actions; no new control and no Edit link.
    const part = page.querySelector('.rb-submitted time');
    const actions = page.querySelector('.rb-submitted-actions');
    if (part === null || actions === null) throw new Error('no dates or no actions');
    expect(part.compareDocumentPosition(actions) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(controls(page)).toEqual(before);

    page = show({ ...EDIT, maxEdits: 2 });
    expect(textOf(page)).toContain('You can still change some answers up to 2 times, only in');

    page = show({ ...EDIT, maxEdits: 2 }, 'bn');
    const bn = textOf(page.querySelector('.rb-submitted'));
    expect(bn).toContain('সর্বাধিক ২ বার');
    expect(bn).toContain('৮ এপ্রিল ২০২৪');
    expect(bn).toContain('১৪ এপ্রিল ২০২৪');
    expect(bn).toContain('যে উত্তরগুলি সংশোধন করা যাবে: ');
  });

  it('TC-R1-16-50 (unit) the form is read-only after the submit', async () => {
    for (const sectionParam of [
      undefined,
      'personal',
      'service',
      'uploads',
      'preview',
      'submitted',
    ]) {
      const page = render(
        createElement(ApplyScreen, { lang: 'en', view: submitted(), sectionParam }),
      );
      const { container } = page;
      expect(container.querySelectorAll('input, select, textarea')).toHaveLength(0);
      for (const name of ['Save and continue', 'Submit application', 'Choose file', 'Replace']) {
        expect(page.queryAllByRole('button', { name })).toHaveLength(0);
      }
      expect(
        [...container.querySelectorAll('a')].filter((a) => /^Edit\b/.test(textOf(a))),
      ).toHaveLength(0);
      expect(page.queryAllByRole('checkbox')).toHaveLength(0);
      const text = textOf(container);
      for (const value of ['Home Guard', 'Kolkata', 'WC24000001']) expect(text).toContain(value);
      const dds = [...container.querySelectorAll('dd')].map((dd) => textOf(dd));
      expect(dds).toContain('3');
      expect(container.querySelectorAll('h1')).toHaveLength(1);
      // The declaration of the drive.
      expect(container.querySelectorAll('ol.rb-declare-list li')).toHaveLength(5);
      await waitFor(() => {
        expect(container.querySelectorAll('img.rb-file-preview')).toHaveLength(2);
      });
      cleanup();
    }
  });

  it('TC-R1-16-59 the confirmation escapes the values', () => {
    const place = '<img src=x onerror=alert(1)>';
    const page = render(createElement(SubmittedScreen, { lang: 'en', view: submitted({ place }) }));
    expect(textOf(page.container)).toContain(place);
    expect(page.container.querySelectorAll('img[src="x"]')).toHaveLength(0);
  });
});

describe('the band of the submitted application (R1-97)', () => {
  function bandOf(view: DraftView, lang: 'en' | 'bn' = 'en') {
    const page = render(createElement(SubmittedScreen, { lang, view }));
    const band = page.container.querySelector<HTMLElement>('section.rb-submitted');
    if (band === null) throw new Error('no band');
    return { ...page, band };
  }

  it('TC-R1-97-73 (unit) the band has the tick, the heading, the number and the PDF link', () => {
    const { container, band } = bandOf(submitted());
    expect(band.getAttribute('aria-labelledby')).toBe('rb-apply-section-title');
    expect(textOf(band.querySelector('h2'))).toBe('Application submitted');
    expect(band.querySelector('.rb-submitted-tick svg')?.getAttribute('aria-hidden')).toBe('true');
    expect(textOf(band.querySelector('dd .rb-id'))).toBe('WC24000001');
    expect(textOf(band)).toContain('ANANYA MONDAL');
    // The order of before: the time, the payment with its reason, the link and its note.
    expect(textOf(band)).toMatch(
      /Submitted on 10 March 2024, 12:00 pm\s*Pay the fee\s*Payment is not open yet\.\s*Download the application form \(PDF\)\s*The portal makes the form in about a minute after you submit\.$/,
    );
    expect(band.querySelector('a')?.getAttribute('href')).toBe(
      '/candidate/v1/drives/wbp_cons_2024/application/pdf',
    );
    // No picture of the PDF, no text on an SMS or on an examination date.
    expect(band.querySelector('img, iframe, object, embed')).toBeNull();
    expect(textOf(container)).not.toMatch(/SMS|admit card|date of examination/i);
    // Q10: the page does not state that no change is possible.
    expect(textOf(container)).not.toContain('cannot change');
  });

  it('TC-R1-97-73 (unit) no fee: the completion text and no payment', () => {
    for (const lang of ['en', 'bn'] as const) {
      const { band } = bandOf(submitted({ paymentState: 'not_required' }), lang);
      expect(textOf(band)).toContain(t(lang, 'submitted.complete'));
      expect(textOf(band)).not.toContain(t(lang, 'submitted.pay'));
      expect(band.querySelector('button')).toBeNull();
      cleanup();
    }
  });

  it('TC-R1-97-73 (unit) a line can end between the date and the time, with the same text', () => {
    const { band } = bandOf(submitted());
    const line = band.querySelector('.rb-dateline');
    expect(line?.textContent).toBe('Submitted on 10 March 2024, 12:00 pm');
    expect(line?.innerHTML).toBe('Submitted on <wbr>10 March 2024, <wbr>12:00 pm');
  });
});

describe('the way to the preview', () => {
  it('TC-R1-16-11 (unit) a locked preview shows the first open step', () => {
    const base = complete();
    const view: DraftView = {
      ...base,
      files: base.files.map((file) =>
        file.slot === 'signature'
          ? { ...file, state: 'missing' as const, sizeBytes: null, contentType: null }
          : file,
      ),
    };
    const page = render(createElement(ApplyScreen, { lang: 'en', view, sectionParam: 'preview' }));
    const h2 = page.container.querySelector('#rb-apply-section-title');
    expect(textOf(h2)).toBe('Photo, signature and documents');
    expect(page.container.querySelectorAll('input[name="checklist"]')).toHaveLength(0);
    expect(page.queryAllByRole('button', { name: 'Submit application' })).toHaveLength(0);
    const items = page.container.querySelectorAll('.rb-hstepper li');
    expect(items[4]?.getAttribute('data-state')).toBe('locked');
  });

  it('TC-R1-16-10 (unit) a complete upload step goes to the preview', () => {
    const page = render(
      createElement(ApplyLive, null, createElement(UploadStep, { lang: 'en', view: complete() })),
    );
    const form = page.container.querySelector('form');
    if (form === null) throw new Error('no form');
    fireEvent.submit(form);
    expect(router.push).toHaveBeenCalledWith('/drives/wbp_cons_2024/apply?section=preview');
    expect(router.refresh).toHaveBeenCalled();
    expect(textOf(page.container)).not.toContain(
      'All photo, signature and document uploads are saved.',
    );
  });

  it('TC-R1-16-10 (unit) the preview step of a complete draft', () => {
    const page = render(
      createElement(ApplyScreen, { lang: 'en', view: complete(), sectionParam: undefined }),
    );
    expect(textOf(page.container.querySelector('#rb-apply-section-title'))).toBe(
      'Preview and submit',
    );
    expect(page.getByRole('button', { name: 'Submit application' })).toBeTruthy();
    expect(textOf(page.container)).toContain('Step 5 of 5');
  });
});
