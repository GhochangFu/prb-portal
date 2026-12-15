// @vitest-environment jsdom
// The error summary of the upload step in layout A (R1-59 W6): a link of the summary has the error
// that its field shows now, and the head of the step shows "Step n of N". The calls of the API are
// mocks (the harness of upload-step.test.ts).
import type { DraftDocument, DraftFile, DraftView } from '@prb/application/form';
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

const { ApplyLive } = await import('../components/apply/ApplyLive.js');
const { UploadStep } = await import('../components/apply/upload/UploadStep.js');

const CODE = 'wbp_cons_2024';
const DOCUMENT: DraftFile = {
  slot: 'document.madhyamik_admit',
  label: { en: 'Madhyamik admit card', bn: 'মাধ্যমিক প্রবেশপত্র' },
  required: true,
  state: 'missing',
  sizeBytes: null,
  contentType: null,
  checkedAt: null,
  limits: {
    contentTypes: ['application/pdf'],
    minBytes: 102400,
    maxBytes: 307200,
    widthPx: null,
    heightPx: null,
  },
};

// The document as a row of the document table (R1-60, X9).
const DOCUMENT_ROW: DraftDocument = {
  slot: DOCUMENT.slot,
  label: DOCUMENT.label,
  needed: true,
  requiredIf: null,
  limits: DOCUMENT.limits,
};
const OPEN_PHOTO = 'Open the photo rules and samples, then tick the declaration.';
const OPEN_SIGNATURE = 'Open the signature rules and samples, then tick the declaration.';

function withDocument(): DraftView {
  const view = draftView(CODE);
  return { ...view, files: [...view.files, DOCUMENT], documents: [DOCUMENT_ROW] };
}

function show(view: DraftView, step?: number, total?: number) {
  // A variable, so that the test compiles before UploadStep has the props step and total.
  const props = { lang: 'en' as const, view, step, total };
  return render(createElement(ApplyLive, null, createElement(UploadStep, props)));
}

function chooserOf(container: HTMLElement, slot: string): HTMLInputElement {
  const input = container.querySelector<HTMLInputElement>(
    `[id="rb-upload-${slot}"] input[type="file"]`,
  );
  if (input === null) throw new Error(`no input ${slot}`);
  return input;
}

function linkTexts(container: HTMLElement): string[] {
  return [...container.querySelectorAll('.rb-errsum a')].map((link) => link.textContent);
}

beforeEach(() => {
  vi.stubGlobal(
    'createImageBitmap',
    vi.fn(() => Promise.reject(new Error('not used'))),
  );
});

afterEach(() => {
  cleanup();
  vi.resetAllMocks();
  vi.unstubAllGlobals();
});

describe('the error summary of the upload step', () => {
  it('TC-R1-59-40 (step) the summary link has the error that the field shows now', async () => {
    const { container } = show(withDocument());
    const form = container.querySelector('form');
    if (form === null) throw new Error('no form');
    fireEvent.submit(form);
    expect(linkTexts(container)).toEqual([
      'Add: Photograph',
      OPEN_PHOTO,
      'Add: Full signature in longhand',
      OPEN_SIGNATURE,
      'Add: Madhyamik admit card',
    ]);

    const photo = chooserOf(container, 'photo');
    photo.focus();
    fireEvent.change(photo, {
      target: { files: [new File([new Uint8Array(10)], 'photo.gif', { type: 'image/gif' })] },
    });
    await waitFor(() => {
      expect(container.querySelector('[id="rb-upload-photo"]')?.textContent).toContain(
        'Choose a JPEG or PNG image.',
      );
    });
    await waitFor(() => {
      expect(linkTexts(container)).toEqual([
        'Choose a JPEG or PNG image.',
        OPEN_PHOTO,
        'Add: Full signature in longhand',
        OPEN_SIGNATURE,
        'Add: Madhyamik admit card',
      ]);
    });
    expect(container.querySelector('.rb-errsum a')?.getAttribute('href')).toBe('#rb-upload-photo');
    expect(container.textContent).not.toContain('Add: Photograph');
    expect(document.activeElement).toBe(chooserOf(container, 'photo'));
    expect(document.activeElement?.closest('.rb-errsum')).toBeNull();
    expect(container.querySelector('dialog[open]')).toBeNull();
  });

  it('TC-R1-59-40 (step) the head shows "Step n of N"', () => {
    const view = withDocument();
    const withStep = show(view, 4, 5);
    expect(withStep.container.querySelector('.rb-stepcard-step')?.textContent).toBe('Step 4 of 5');
    cleanup();
    // R1-60 (X9): the step card always has the head; with no props it is the place of the step.
    const without = show(view);
    expect(without.container.querySelector('.rb-stepcard-step')?.textContent).toBe('Step 4 of 5');
  });
});
