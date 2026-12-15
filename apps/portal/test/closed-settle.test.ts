// @vitest-environment jsdom
// The focus and the live region after a save, an upload or a declaration tick refused with 409
// drive_not_open (WCAG 2.4.3 and 4.1.3, as R1-16 did for the submit). The refresh then shows the
// answers with no control: the button, the chooser or the checkbox that had the focus is gone. The notice of the closed drive
// (div#rb-apply-closed, tabindex -1) takes the focus and the live region of the page reads its
// text, in English and in Bengali. The API client and next/navigation are mocks.
import {
  DECLARATION_TEXTS,
  type DraftDocument,
  type DraftFile,
  type DraftView,
} from '@prb/application/form';
import { formatDateTime, t, type Lang } from '@prb/ui';
import { cleanup, fireEvent, render, waitFor } from '@testing-library/react';
import { createElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { draftView } from './apply-fixtures.js';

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
  saveDraftSection: vi.fn(),
  requestUploadLink: vi.fn(),
  confirmUpload: vi.fn(),
  saveDeclaration: vi.fn(),
  loadFileLink: vi.fn(),
}));
vi.mock('../components/apply/upload/put.js', () => ({ putFile: vi.fn() }));

const client = await import('../lib/candidate-api.client.js');
const put = await import('../components/apply/upload/put.js');
const { ApplyScreen } = await import('../components/apply/ApplyScreen.js');

const saveDraftSection = vi.mocked(client.saveDraftSection);
const requestUploadLink = vi.mocked(client.requestUploadLink);
const confirmUpload = vi.mocked(client.confirmUpload);
const saveDeclaration = vi.mocked(client.saveDeclaration);
const loadFileLink = vi.mocked(client.loadFileLink);
const putFile = vi.mocked(put.putFile);
const CODE = 'wbp_cons_2024';
const LINK = {
  uploadId: 'a'.repeat(26),
  slot: 'document.madhyamik_admit',
  method: 'PUT' as const,
  url: 'http://127.0.0.1:9000/b/k',
  headers: { 'Content-Type': 'application/pdf' },
  expiresAt: '2024-03-10T06:35:00.000Z',
};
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

// The document as a row of the document table (R1-60): needed for each applicant.
const DOCUMENT_ROW: DraftDocument = {
  slot: DOCUMENT.slot,
  label: DOCUMENT.label,
  needed: true,
  requiredIf: null,
  limits: DOCUMENT.limits,
};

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

/** D3: the 3 sections complete, the files missing, and 1 document to upload. */
function complete(): DraftView {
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
    files: [...view.files, DOCUMENT],
    documents: [DOCUMENT_ROW],
  };
}

function screen(lang: Lang, view: DraftView, sectionParam: string) {
  return createElement(ApplyScreen, { lang, view, sectionParam });
}

function liveText(): string {
  return document.getElementById('rb-apply-live')?.textContent ?? '';
}

/** The page after the refresh: the drive is closed. The notice has the focus and its text is read. */
async function expectClosedSettle(
  page: ReturnType<typeof render>,
  lang: Lang,
  view: DraftView,
  sectionParam: string,
): Promise<void> {
  page.rerender(screen(lang, { ...view, window: 'closed' }, sectionParam));
  const closed = t(lang, 'apply.closed', { date: formatDateTime(view.closesAt, lang) });
  await waitFor(() => {
    expect(liveText()).toBe(closed);
  });
  const active = document.activeElement;
  expect(active?.id).toBe('rb-apply-closed');
  expect(active?.getAttribute('tabindex')).toBe('-1');
  expect(active?.textContent).toContain(closed);
  expect(page.container.querySelector('form')).toBeNull();
}

beforeEach(() => {
  loadFileLink.mockResolvedValue('http://127.0.0.1:9000/b/preview.jpg');
  putFile.mockResolvedValue('ok');
});

afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});

describe('the focus and the message after a refusal drive_not_open of a save or an upload', () => {
  for (const lang of ['en', 'bn'] as const) {
    it(`TC-R1-14-67 (a11y) a save refused for a closed drive: focus on the notice, its text in the live region (${lang})`, async () => {
      saveDraftSection.mockResolvedValue({ status: 'closed' });
      const view = complete();
      const page = render(screen(lang, view, 'service'));
      const form = page.container.querySelector('form');
      if (form === null) throw new Error('no form');
      fireEvent.submit(form);
      await waitFor(() => {
        expect(router.refresh).toHaveBeenCalledTimes(1);
      });
      expect(saveDraftSection).toHaveBeenCalledTimes(1);
      await expectClosedSettle(page, lang, view, 'service');
    });

    it(`TC-R1-15-71 (a11y) an upload link refused for a closed drive: focus on the notice, its text in the live region (${lang})`, async () => {
      requestUploadLink.mockResolvedValue({ status: 'refused', code: 'drive_not_open' });
      const view = complete();
      const page = render(screen(lang, view, 'uploads'));
      const input = page.container.querySelector(
        `[id="rb-upload-${DOCUMENT.slot}"] input[type="file"]`,
      );
      if (input === null) throw new Error('no chooser');
      fireEvent.change(input, {
        target: {
          files: [new File([new Uint8Array(204800)], 'a.pdf', { type: 'application/pdf' })],
        },
      });
      await waitFor(() => {
        expect(router.refresh).toHaveBeenCalledTimes(1);
      });
      await expectClosedSettle(page, lang, view, 'uploads');
    });

    it(`TC-R1-60-71 (a11y) a declaration tick refused for a closed drive: focus on the notice, its text in the live region (${lang})`, async () => {
      saveDeclaration.mockResolvedValue({ status: 'refused', code: 'drive_not_open' });
      // A stored photo declaration: the checkbox is enabled at the first render.
      const view: DraftView = {
        ...complete(),
        declarations: {
          photo: {
            textKey: DECLARATION_TEXTS.photo.textKey,
            textVersion: DECLARATION_TEXTS.photo.textVersion,
            lang,
            tickedAt: '2024-03-10T06:30:00.000Z',
          },
        },
      };
      const page = render(screen(lang, view, 'uploads'));
      const box = page.container.querySelector<HTMLInputElement>('#rb-upload-photo-declaration');
      if (box === null) throw new Error('no declaration');
      expect(box.disabled).toBe(false);
      box.focus();
      fireEvent.click(box);
      await waitFor(() => {
        expect(router.refresh).toHaveBeenCalledTimes(1);
      });
      expect(saveDeclaration).toHaveBeenCalledTimes(1);
      await expectClosedSettle(page, lang, view, 'uploads');
    });

    it(`TC-R1-15-71 (a11y) an upload confirm refused for a closed drive: focus on the notice, its text in the live region (${lang})`, async () => {
      requestUploadLink.mockResolvedValue({ status: 'ok', link: LINK });
      confirmUpload.mockResolvedValue({ status: 'refused', code: 'drive_not_open' });
      const view = complete();
      const page = render(screen(lang, view, 'uploads'));
      const input = page.container.querySelector(
        `[id="rb-upload-${DOCUMENT.slot}"] input[type="file"]`,
      );
      if (input === null) throw new Error('no chooser');
      fireEvent.change(input, {
        target: {
          files: [new File([new Uint8Array(204800)], 'a.pdf', { type: 'application/pdf' })],
        },
      });
      await waitFor(() => {
        expect(router.refresh).toHaveBeenCalledTimes(1);
      });
      await expectClosedSettle(page, lang, view, 'uploads');
    });
  }
});
