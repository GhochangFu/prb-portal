// @vitest-environment jsdom
// R1-157: the candidate sees the limits before the answer, and a page stops an answer that breaks a
// rule. The API client and next/navigation are mocks. The candidates are invented.
import type { DraftView } from '@prb/application/form';
import { cleanup, fireEvent, render, waitFor } from '@testing-library/react';
import { createElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { draftView } from './apply-fixtures.js';
import { certificateView, detailsOf, slotsOf } from './certificates-view.js';

const router = vi.hoisted(() => ({ refresh: vi.fn(), push: vi.fn(), replace: vi.fn() }));
vi.mock('next/navigation', () => ({ useRouter: () => router }));
vi.mock('../lib/candidate-api.client.js', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  saveDraftSection: vi.fn(),
}));

const client = await import('../lib/candidate-api.client.js');
const { ApplyLive } = await import('../components/apply/ApplyLive.js');
const { SectionForm } = await import('../components/apply/SectionForm.js');
const { UploadStep } = await import('../components/apply/upload/UploadStep.js');
const saveDraftSection = vi.mocked(client.saveDraftSection);

const TEXT = { en: 'Knows Bengali', bn: 'বাংলা জানেন' };
const L = (en: string) => ({ en, bn: `বাংলা ${en}` });

function formView(rule: Partial<DraftView['eligibility']['rules'][number]>, version = 2): DraftView {
  return draftView('wbp_cons_2024', {
    version,
    form: {
      sections: [
        { id: 's1', title: L('Step one') },
        { id: 's2', title: L('Step two') },
      ],
      fields: [
        { id: 'bengali', section: 's1', type: 'yes_no', required: true, label: L('Bengali') },
        { id: 'other', section: 's2', type: 'yes_no', required: true, label: L('Other') },
        {
          id: 'months',
          section: 's1',
          type: 'number',
          min: 0,
          max: 11,
          decimals: 0,
          required: false,
          label: L('Months'),
        },
      ],
      crossFieldRules: [],
    },
    values: { bengali: false, other: true },
    fromProfile: [],
    visibleFields: ['bengali', 'other', 'months'],
    documents: [],
    eligibility: {
      overall: 'not_eligible',
      rules: [
        {
          ruleId: 'bengali',
          outcome: 'does_not_meet',
          reason: null,
          text: TEXT,
          value: null,
          params: null,
          ...rule,
        },
      ],
    },
  });
}

const showForm = (view: DraftView, sectionId: string, lang: 'en' | 'bn' = 'en') =>
  render(
    createElement(
      ApplyLive,
      null,
      createElement(SectionForm, { lang, view, sectionId, step: 1, total: 4 }),
    ),
  );
const showUpload = (view: DraftView, lang: 'en' | 'bn' = 'en') =>
  render(createElement(ApplyLive, null, createElement(UploadStep, { lang, view })));

function submit(container: HTMLElement): void {
  const form = container.querySelector('form');
  if (form === null) throw new Error('no form');
  fireEvent.submit(form);
}

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe('an answer that breaks a rule', () => {
  it('TC-R1-157-02 the page stays, with the rule at the field', async () => {
    const view = formView({ fieldId: 'bengali' });
    saveDraftSection.mockResolvedValue({ status: 'saved', view: { ...view, version: 3 } });
    const { container, rerender } = showForm(view, 's1');
    submit(container);
    await waitFor(() => {
      expect(container.querySelector('#bengali-error')?.textContent).toContain('Knows Bengali');
    });
    expect(container.querySelector('.rb-error-summary a')?.getAttribute('href')).toBe('#bengali');
    expect(router.push).not.toHaveBeenCalled();
    expect(router.refresh).toHaveBeenCalled();
    // The view of the server comes: the message stays, and the candidate can save again.
    rerender(
      createElement(
        ApplyLive,
        null,
        createElement(SectionForm, {
          lang: 'en',
          view: { ...view, version: 3 },
          sectionId: 's1',
          step: 1,
          total: 4,
        }),
      ),
    );
    expect(container.querySelector('#bengali-error')).not.toBeNull();
    submit(container);
    await waitFor(() => {
      expect(saveDraftSection).toHaveBeenCalledTimes(2);
    });
    expect(saveDraftSection.mock.calls[1]?.[2]).toMatchObject({ version: 3 });
  });

  it('TC-R1-157-03 a rule of another step does not stop this step', async () => {
    const view = formView({ fieldId: 'other' });
    saveDraftSection.mockResolvedValue({ status: 'saved', view: { ...view, version: 3 } });
    const { container } = showForm(view, 's1');
    submit(container);
    await waitFor(() => {
      expect(router.push).toHaveBeenCalledTimes(1);
    });
  });

  it('TC-R1-157-04 the upload step stops at an issue date that breaks a rule', async () => {
    const early = certificateView('EWS', detailsOf('ews', '2026-03-31'));
    const view = { ...early, files: certificateView('EWS', detailsOf('ews', '2026-03-31'), { files: slotsOf(early) }).files };
    const { container } = showUpload(view);
    submit(container);
    await waitFor(() => {
      expect(container.querySelector('#ews_date-error')).not.toBeNull();
    });
    expect(container.querySelector('#ews_date-error')?.textContent).toContain('1 April 2026');
    expect(router.push).not.toHaveBeenCalled();
  });

  it('TC-R1-157-04 the upload step goes on when each rule is met', async () => {
    const good = certificateView('EWS', detailsOf('ews', '2026-04-01'));
    const { container } = showUpload(
      certificateView('EWS', detailsOf('ews', '2026-04-01'), { files: slotsOf(good) }),
    );
    submit(container);
    await waitFor(() => {
      expect(router.push).toHaveBeenCalledTimes(1);
    });
  });

  it('TC-R1-157-05 the upload step names the rule of an earlier step, and stops', async () => {
    const base = certificateView('UR');
    const all = certificateView('UR', {}, { files: slotsOf(base) });
    const view: DraftView = {
      ...all,
      eligibility: {
        overall: 'not_eligible',
        rules: [
          {
            ruleId: 'bengali',
            outcome: 'does_not_meet',
            reason: null,
            text: TEXT,
            value: null,
            params: null,
            fieldId: 'bengali',
          },
        ],
      },
    };
    const { container } = showUpload(view);
    expect(container.querySelector('#rb-upload-rules')?.textContent).toContain('Knows Bengali');
    submit(container);
    await waitFor(() => {
      expect(container.querySelector('.rb-error-summary')?.textContent).toContain('Knows Bengali');
    });
    expect(router.push).not.toHaveBeenCalled();
  });
});

describe('the limits before the answer', () => {
  it('TC-R1-157-06 the range of a number', () => {
    const { container } = showForm(formView({}), 's1');
    expect(container.querySelector('#months-hint')?.textContent).toBe('From 0 to 11.');
    expect(container.querySelector('#months')?.getAttribute('aria-describedby')).toBe('months-hint');
    cleanup();
    const bengali = showForm(formView({}), 's1', 'bn');
    expect(bengali.container.querySelector('#months-hint')?.textContent).toContain('১১');
  });

  it('TC-R1-157-06 the details of a certificate', () => {
    const { container } = showUpload(certificateView('EWS'));
    expect(container.querySelector('#ews_date-hint')?.textContent).toBe('Not after today.');
    expect(container.querySelector('#ews_no-hint')?.textContent).toMatch(/uploaded document\. .*30 characters or fewer\.$/);
    expect(container.querySelector('#ews_authority-hint')?.textContent).toMatch(/characters or fewer\.$/);
  });
});
