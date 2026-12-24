// @vitest-environment jsdom
// The focus and the live region after a refresh that the submit or a save asks for (R1-16 a11y
// review, WCAG 2.4.3 and 4.1.3): drive_not_open during the submit shows the answers with no control,
// and a save of a submitted application shows the confirmation. In both cases the focus goes to a
// heading or a notice, and the live region of the page reads the message. The API client and
// next/navigation are mocks.
import { checklistDigestOf, type DraftView } from '@prb/application/form';
import { formatDateTime, t } from '@prb/ui';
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
vi.mock('../lib/candidate-api.client.js', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  submitApplication: vi.fn(),
  saveDraftSection: vi.fn(),
  loadFileLink: vi.fn(),
}));

const client = await import('../lib/candidate-api.client.js');
const { ApplyScreen } = await import('../components/apply/ApplyScreen.js');

const submitApplication = vi.mocked(client.submitApplication);
const saveDraftSection = vi.mocked(client.saveDraftSection);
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

/** D4: the 3 sections complete, the photo and the signature checked. */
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

function screen(view: DraftView, sectionParam: string) {
  return createElement(ApplyScreen, { lang: 'en', view, sectionParam });
}

function liveText(): string {
  return document.getElementById('rb-apply-live')?.textContent ?? '';
}

beforeEach(() => {
  loadFileLink.mockResolvedValue('http://127.0.0.1:9000/b/preview.jpg');
});

afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});

describe('the focus and the message after a refresh of the page', () => {
  it('TC-R1-16-57 (a11y) drive_not_open during the submit: focus on the notice, message in the live region', async () => {
    submitApplication.mockResolvedValue({ status: 'refused', code: 'drive_not_open' });
    const view = complete();
    const page = render(screen(view, 'preview'));
    for (const box of page.container.querySelectorAll<HTMLInputElement>(
      'input[name="checklist"]',
    )) {
      fireEvent.click(box);
    }
    const declaration = page.container.querySelector<HTMLInputElement>('#preview-declaration');
    if (declaration === null) throw new Error('no declaration');
    fireEvent.click(declaration);
    const place = page.container.querySelector<HTMLInputElement>('#preview-place');
    if (place === null) throw new Error('no place');
    fireEvent.change(place, { target: { value: 'Kolkata' } });
    const form = page.container.querySelector('form');
    if (form === null) throw new Error('no form');
    fireEvent.submit(form);
    await waitFor(() => {
      expect(router.refresh).toHaveBeenCalledTimes(1);
    });

    // The refresh: the drive is closed, the page shows the answers with no control.
    page.rerender(screen({ ...view, window: 'closed' }, 'preview'));
    const closed = t('en', 'apply.closed', { date: formatDateTime(view.closesAt, 'en') });
    await waitFor(() => {
      expect(liveText()).toBe(closed);
    });
    const active = document.activeElement;
    expect(active?.id).toBe('rb-apply-closed');
    expect(active?.getAttribute('tabindex')).toBe('-1');
    expect(active?.textContent).toContain(closed);
    expect(page.container.querySelector('form')).toBeNull();
  });

  it('TC-R1-16-57 (a11y) a closed page opened with no request takes no focus and reads nothing', async () => {
    const view = complete({ window: 'closed' });
    const page = render(screen(view, 'preview'));
    expect(page.container.querySelector('#rb-apply-closed')).not.toBeNull();
    await new Promise((resolve) => setTimeout(resolve, 150));
    expect(document.activeElement).toBe(document.body);
    expect(liveText()).toBe('');
  });

  it('TC-R1-16-57 (a11y) a save of a submitted application: focus on the confirmation heading, the lock in the live region', async () => {
    saveDraftSection.mockResolvedValue({ status: 'submitted' });
    const view = complete();
    const page = render(screen(view, 'service'));
    const form = page.container.querySelector('form');
    if (form === null) throw new Error('no form');
    fireEvent.submit(form);
    await waitFor(() => {
      expect(router.refresh).toHaveBeenCalledTimes(1);
    });

    // The refresh: the application was submitted in another window.
    page.rerender(
      screen(
        {
          ...view,
          state: 'submitted',
          applicationNo: 'WC24000001',
          submittedAt: '2024-03-10T06:30:00.000Z',
          place: 'Kolkata',
        },
        'service',
      ),
    );
    await waitFor(() => {
      expect(liveText()).toBe(t('en', 'submit.locked'));
    });
    const active = document.activeElement;
    expect(active?.id).toBe('rb-apply-section-title');
    expect(active?.textContent).toBe(t('en', 'submitted.title'));
  });

  it('TC-R1-97-71 (submitted) a drive with an edit window: the page does not say that no change is possible', async () => {
    saveDraftSection.mockResolvedValue({ status: 'submitted' });
    const view = complete({
      editWindow: {
        opensAt: '2024-04-08T00:00:00+05:30',
        closesAt: '2024-04-14T23:59:59+05:30',
        maxEdits: 1,
        fields: ['class_x_year'],
      },
    });
    const page = render(screen(view, 'service'));
    const form = page.container.querySelector('form');
    if (form === null) throw new Error('no form');
    fireEvent.submit(form);
    await waitFor(() => {
      expect(router.refresh).toHaveBeenCalledTimes(1);
    });

    // The refresh: the application was submitted in another window.
    page.rerender(
      screen(
        {
          ...view,
          state: 'submitted',
          applicationNo: 'WC24000001',
          submittedAt: '2024-03-10T06:30:00.000Z',
          place: 'Kolkata',
        },
        'service',
      ),
    );
    await waitFor(() => {
      expect(liveText()).toBe(t('en', 'submit.lockedEdit'));
    });
    const active = document.activeElement;
    expect(active?.id).toBe('rb-apply-section-title');
    expect(active?.textContent).toBe(t('en', 'submitted.title'));
    expect(page.container.textContent).not.toMatch(/cannot change/i);
  });

  it('TC-R1-16-36 (a11y) profile_changed: the preview loads the new values; no box ticked; focus on the heading, message in the live region and visible', async () => {
    submitApplication.mockResolvedValue({ status: 'refused', code: 'profile_changed' });
    const view = complete();
    const page = render(screen(view, 'preview'));
    const boxes = () => [
      ...page.container.querySelectorAll<HTMLInputElement>('input[name="checklist"]'),
    ];
    for (const box of boxes()) fireEvent.click(box);
    const declaration = page.container.querySelector<HTMLInputElement>('#preview-declaration');
    if (declaration === null) throw new Error('no declaration');
    fireEvent.click(declaration);
    const place = page.container.querySelector<HTMLInputElement>('#preview-place');
    if (place === null) throw new Error('no place');
    fireEvent.change(place, { target: { value: 'Kolkata' } });
    const form = page.container.querySelector('form');
    if (form === null) throw new Error('no form');
    fireEvent.submit(form);
    await waitFor(() => {
      expect(router.refresh).toHaveBeenCalledTimes(1);
    });
    expect(submitApplication.mock.calls[0]?.[1].checklistDigest).toBe(checklistDigestOf(view));

    // The refresh: the same draft version, a new name of the profile.
    const changed = complete({
      applicant: { ...view.applicant, name: 'ANANYA MONDAL DAS' },
    });
    expect(changed.version).toBe(view.version);
    page.rerender(screen(changed, 'preview'));
    const message = t('en', 'submit.error.profileChanged');
    await waitFor(() => {
      expect(liveText()).toBe(message);
    });
    const active = document.activeElement;
    expect(active?.id).toBe('rb-apply-section-title');
    // The candidate ticks again: no box is ticked, and the box shows the new name.
    expect(boxes().length).toBeGreaterThan(0);
    for (const box of boxes()) expect(box.checked).toBe(false);
    expect(boxes()[0]?.closest('label')?.textContent).toBe('My name is ANANYA MONDAL DAS');
    // The message is also visible text: the notice of the refusals, with no live role and no
    // focus (the live region reads it 1 time; review round 2 fix 1).
    const notice = page.container.querySelector<HTMLElement>('#rb-submit-notice');
    expect(notice?.textContent).toBe(message);
    expect(notice?.getAttribute('role')).toBeNull();
    expect(notice?.querySelector('[role="status"], [role="alert"], [aria-live]')).toBeNull();
    expect(document.activeElement?.id).toBe('rb-apply-section-title');
    expect(document.title).toMatch(/^Error: /);
  });

  it('TC-R1-16-43 (a11y) draft_changed: the preview loads the new version; the message is visible and in the live region', async () => {
    submitApplication.mockResolvedValue({ status: 'refused', code: 'draft_changed' });
    const view = complete();
    const page = render(screen(view, 'preview'));
    for (const box of page.container.querySelectorAll<HTMLInputElement>(
      'input[name="checklist"]',
    )) {
      fireEvent.click(box);
    }
    const declaration = page.container.querySelector<HTMLInputElement>('#preview-declaration');
    if (declaration === null) throw new Error('no declaration');
    fireEvent.click(declaration);
    const place = page.container.querySelector<HTMLInputElement>('#preview-place');
    if (place === null) throw new Error('no place');
    fireEvent.change(place, { target: { value: 'Kolkata' } });
    const form = page.container.querySelector('form');
    if (form === null) throw new Error('no form');
    fireEvent.submit(form);
    await waitFor(() => {
      expect(router.refresh).toHaveBeenCalledTimes(1);
    });

    // The refresh: a save in another window gave a new version.
    page.rerender(screen({ ...view, version: view.version + 1 }, 'preview'));
    const message = t('en', 'apply.changed');
    await waitFor(() => {
      expect(liveText()).toBe(message);
    });
    expect(document.activeElement?.id).toBe('rb-apply-section-title');
    const notice = page.container.querySelector<HTMLElement>('#rb-submit-notice');
    expect(notice?.textContent).toBe(message);
    for (const box of page.container.querySelectorAll<HTMLInputElement>(
      'input[name="checklist"]',
    )) {
      expect(box.checked).toBe(false);
    }
  });

  it('TC-R1-16-36 (a11y) the notice of profile_changed goes at the next press of Submit application', async () => {
    submitApplication.mockResolvedValueOnce({ status: 'refused', code: 'profile_changed' });
    const view = complete();
    const page = render(screen(view, 'preview'));
    const form = () => {
      const found = page.container.querySelector('form');
      if (found === null) throw new Error('no form');
      return found;
    };
    const fill = () => {
      for (const box of page.container.querySelectorAll<HTMLInputElement>(
        'input[name="checklist"]',
      )) {
        fireEvent.click(box);
      }
      const declaration = page.container.querySelector<HTMLInputElement>('#preview-declaration');
      if (declaration === null) throw new Error('no declaration');
      fireEvent.click(declaration);
    };
    fill();
    const place = page.container.querySelector<HTMLInputElement>('#preview-place');
    if (place === null) throw new Error('no place');
    fireEvent.change(place, { target: { value: 'Kolkata' } });
    fireEvent.submit(form());
    await waitFor(() => {
      expect(router.refresh).toHaveBeenCalledTimes(1);
    });
    page.rerender(
      screen(complete({ applicant: { ...view.applicant, name: 'ANANYA MONDAL DAS' } }), 'preview'),
    );
    await waitFor(() => {
      expect(page.container.querySelector('#rb-submit-notice')).not.toBeNull();
    });
    // The next press with no tick: the error summary, and the notice goes.
    fireEvent.submit(form());
    await waitFor(() => {
      expect(page.container.querySelector('#rb-submit-notice')).toBeNull();
    });
    expect(submitApplication).toHaveBeenCalledTimes(1);
  });
});
