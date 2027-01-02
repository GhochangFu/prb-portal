// @vitest-environment jsdom
// The upload body keeps the markup of main (R1-59, TC-R1-59-41): the outer HTML of `.rb-uploads`
// before and after a "Save and continue" with no file is equal to the baseline that the test
// recorded on the unchanged tree. With R1_59_RECORD=1 the test writes the baseline and does not
// compare. R1-60 (X9) recorded the baseline again: the photo and the signature are cards and a
// document is a row of the document table (revamp §6.2 item 4, §8.1, §8.2, §8.6).
import { readFile, writeFile } from 'node:fs/promises';
import { URL as NodeURL, fileURLToPath } from 'node:url';
import type { DraftDocument, DraftFile, DraftView } from '@prb/application/form';
import { cleanup, fireEvent, render } from '@testing-library/react';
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

// jsdom has its own URL class: the path comes from the URL class of Node.
const BASELINE = fileURLToPath(new NodeURL('./baseline/r1-59-upload-body.html', import.meta.url));
const SEPARATOR = '\n<!-- after "Save and continue" with no file -->\n';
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

function withDocument(): DraftView {
  const view = draftView(CODE, {});
  return { ...view, files: [...view.files, DOCUMENT], documents: [DOCUMENT_ROW] };
}

// The outer HTML of the upload body, with each React id replaced by ID.
function body(container: HTMLElement): string {
  const html = container.querySelector('.rb-uploads')?.outerHTML;
  if (html === undefined) throw new Error('no .rb-uploads');
  return html.replace(/_r_[a-z0-9]+_|:r[a-z0-9]+:/g, 'ID');
}

beforeEach(() => {
  HTMLDialogElement.prototype.showModal = function (this: HTMLDialogElement) {
    this.setAttribute('open', '');
  };
  HTMLDialogElement.prototype.close = function (this: HTMLDialogElement) {
    this.removeAttribute('open');
  };
  vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:test');
  vi.spyOn(URL, 'revokeObjectURL').mockReturnValue(undefined);
});

afterEach(() => {
  cleanup();
  vi.resetAllMocks();
  vi.restoreAllMocks();
});

describe('the upload body of R1-59', () => {
  it('TC-R1-59-41 TC-R1-97-76 the upload body has the markup of main', async () => {
    const { container } = render(
      createElement(
        ApplyLive,
        null,
        createElement(UploadStep, { lang: 'en', view: withDocument() }),
      ),
    );
    const before = body(container);
    const form = container.querySelector('form');
    if (form === null) throw new Error('no form');
    fireEvent.submit(form);
    const after = body(container);
    expect(after).toContain('Add: Photograph');
    const text = `${before}${SEPARATOR}${after}\n`;
    if (process.env.R1_59_RECORD === '1') {
      await writeFile(BASELINE, text);
      return;
    }
    // R1-174: the rule of the password is after the limits, 1 time before and 1 time after.
    const parts = text.split(' The PDF must open without a password.');
    expect(parts).toHaveLength(3);
    expect(parts.join('')).toBe(await readFile(BASELINE, 'utf8'));
  });
});
