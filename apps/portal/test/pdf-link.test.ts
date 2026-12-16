// @vitest-environment jsdom
// The download link of the application PDF on the page of a submitted application (R1-17 Task
// 11): the map of each answer of the download route to its page text, the new texts of the 2
// translation files, and the component with a fetch mock.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { act, cleanup, fireEvent, render } from '@testing-library/react';
import { createElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ApplicationListItem } from '@prb/summary/applications-response';
import { ApplicationItemCard } from '../components/applications/ApplicationItemCard.js';
import { ApplicationPdfLink } from '../components/apply/preview/ApplicationPdfLink.js';
import { pdfAnswerOf, pdfNoteKey, pdfPath } from '../components/apply/preview/pdfLink.js';

function messages(lang: 'en' | 'bn'): Record<string, string> {
  // The test runs in apps/portal (jsdom gives import.meta.url no file path).
  const file = join(process.cwd(), '..', '..', 'packages', 'ui', 'i18n', `${lang}.json`);
  return JSON.parse(readFileSync(file, 'utf8')) as Record<string, string>;
}

const TEXTS = {
  en: {
    'pdf.download': 'Download the application form (PDF)',
    'pdf.note': 'The portal makes the form in about a minute after you submit.',
    'pdf.notReady': 'The form is not ready yet. Try again in a minute.',
    'pdf.unavailable': 'We cannot get the form now. Try again later.',
    'pdf.form.title': 'Application form',
    'pdf.form.advertisementNo': 'Advertisement number',
    'pdf.form.submittedOn': 'Submitted on',
    'pdf.form.photo': 'Photograph',
    'pdf.form.signature': 'Signature',
  },
  bn: {
    'pdf.download': 'আবেদনপত্র ডাউনলোড করুন (পিডিএফ)',
    'pdf.note': 'জমা দেওয়ার প্রায় এক মিনিটের মধ্যে পোর্টাল আবেদনপত্রটি তৈরি করে।',
    'pdf.notReady': 'আবেদনপত্রটি এখনও তৈরি হয়নি। এক মিনিট পরে আবার চেষ্টা করুন।',
    'pdf.unavailable': 'এখন আবেদনপত্রটি পাওয়া যাচ্ছে না। পরে আবার চেষ্টা করুন।',
    'pdf.form.title': 'আবেদনপত্র',
    'pdf.form.advertisementNo': 'বিজ্ঞাপন নম্বর',
    'pdf.form.submittedOn': 'জমা দেওয়ার সময়',
    'pdf.form.photo': 'ছবি',
    'pdf.form.signature': 'স্বাক্ষর',
  },
} as const;

const PATH = '/candidate/v1/drives/wbp_cons_2024/application/pdf';

/** The text of an answer comes 100 ms after the text is cleared (as ApplyLive). */
async function settle(): Promise<void> {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 150));
  });
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('the download link of the application PDF', () => {
  it('TC-R1-17-38 each answer of the download route has its page text', () => {
    expect(pdfAnswerOf({ type: 'opaqueredirect', status: 0 })).toBe('ready');
    expect(pdfAnswerOf({ type: 'basic', status: 404 })).toBe('not_ready');
    expect(pdfAnswerOf({ type: 'basic', status: 401 })).toBe('unauthorized');
    for (const status of [503, 500, 200, 429, 302]) {
      expect(pdfAnswerOf({ type: 'basic', status }), String(status)).toBe('unavailable');
    }
    expect(pdfNoteKey(null)).toBe('pdf.note');
    expect(pdfNoteKey('not_ready')).toBe('pdf.notReady');
    expect(pdfNoteKey('unavailable')).toBe('pdf.unavailable');
    expect(pdfNoteKey('ready')).toBe('pdf.note');
    expect(pdfNoteKey('unauthorized')).toBe('pdf.note');
  });

  it('TC-R1-17-38 the 2 translation files have the new keys', () => {
    const en = messages('en');
    const bn = messages('bn');
    expect(Object.keys(bn).sort()).toEqual(Object.keys(en).sort());
    for (const lang of ['en', 'bn'] as const) {
      const file = lang === 'en' ? en : bn;
      for (const [key, value] of Object.entries(TEXTS[lang])) {
        expect(file[key], `${lang} ${key}`).toBe(value);
        expect(/[0-9]{3}|_|Error/.test(value), `${lang} ${key}`).toBe(false);
      }
    }
    expect(pdfPath('wbp_cons_2024')).toBe(PATH);
  });

  it('TC-R1-17-38 the component shows the link and the text of each answer', async () => {
    const fetchMock = vi.fn<typeof fetch>();
    vi.stubGlobal('fetch', fetchMock);
    const { container } = render(
      createElement(ApplicationPdfLink, { lang: 'en', driveCode: 'wbp_cons_2024' }),
    );
    const link = container.querySelector('a');
    if (link === null) throw new Error('no link');
    expect(link.getAttribute('href')).toBe(PATH);
    expect(link.textContent).toBe(TEXTS.en['pdf.download']);
    expect(link.getAttribute('data-ready')).toBe('true');
    // A secondary button with the download icon (as the acknowledgement slip, the a11y review).
    expect(link.className).toBe('rb-btn rb-btn-secondary');
    expect(link.querySelector('svg.rb-icon')?.getAttribute('aria-hidden')).toBe('true');
    const status = (): string => container.querySelector('[role="status"]')?.textContent ?? '';
    expect(status()).toBe(TEXTS.en['pdf.note']);
    expect(container.innerHTML).not.toContain('X-Amz-');

    const click = async (): Promise<void> => {
      await act(async () => {
        fireEvent.click(link);
        await Promise.resolve();
        await Promise.resolve();
      });
    };

    // 404: not ready.
    fetchMock.mockResolvedValueOnce(new Response(null, { status: 404 }));
    await click();
    expect(fetchMock).toHaveBeenLastCalledWith(PATH, {
      redirect: 'manual',
      credentials: 'same-origin',
      cache: 'no-store',
    });
    await settle();
    expect(status()).toBe(TEXTS.en['pdf.notReady']);
    // The same answer again: the text is cleared, then set again, so a screen reader reads it.
    fetchMock.mockResolvedValueOnce(new Response(null, { status: 404 }));
    await click();
    expect(status()).toBe('');
    await settle();
    expect(status()).toBe(TEXTS.en['pdf.notReady']);
    // A fetch that throws: unavailable.
    fetchMock.mockRejectedValueOnce(new TypeError('network'));
    await click();
    await settle();
    expect(status()).toBe(TEXTS.en['pdf.unavailable']);
    // 503: unavailable.
    fetchMock.mockResolvedValueOnce(new Response(null, { status: 503 }));
    await click();
    await settle();
    expect(status()).toBe(TEXTS.en['pdf.unavailable']);
  });

  it('TC-R1-17-38 a second click during a request sends no second request', async () => {
    const fetchMock = vi.fn<typeof fetch>();
    vi.stubGlobal('fetch', fetchMock);
    let answer: (response: Response) => void = () => undefined;
    fetchMock.mockReturnValueOnce(
      new Promise<Response>((resolve) => {
        answer = resolve;
      }),
    );
    const { container } = render(
      createElement(ApplicationPdfLink, { lang: 'en', driveCode: 'wbp_cons_2024' }),
    );
    const link = container.querySelector('a');
    if (link === null) throw new Error('no link');
    await act(async () => {
      fireEvent.click(link);
      fireEvent.click(link);
      await Promise.resolve();
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    await act(async () => {
      answer(new Response(null, { status: 404 }));
      await Promise.resolve();
      await Promise.resolve();
    });
    await settle();
    expect(container.querySelector('[role="status"]')?.textContent).toBe(TEXTS.en['pdf.notReady']);
    // The request ended: the next click sends a request.
    fetchMock.mockResolvedValueOnce(new Response(null, { status: 404 }));
    await act(async () => {
      fireEvent.click(link);
      await Promise.resolve();
    });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('TC-R1-17-38 an opaque redirect starts the download and 401 reloads the page', async () => {
    const assign = vi.fn();
    const reload = vi.fn();
    vi.stubGlobal('location', { href: window.location.href, assign, reload });
    const fetchMock = vi.fn<typeof fetch>();
    vi.stubGlobal('fetch', fetchMock);
    const { container } = render(
      createElement(ApplicationPdfLink, { lang: 'bn', driveCode: 'wbp_cons_2024' }),
    );
    const link = container.querySelector('a');
    if (link === null) throw new Error('no link');
    expect(link.textContent).toBe(TEXTS.bn['pdf.download']);
    expect(container.querySelector('[role="status"]')?.textContent).toBe(TEXTS.bn['pdf.note']);

    fetchMock.mockResolvedValueOnce(new Response(null, { status: 404 }));
    await act(async () => {
      fireEvent.click(link);
      await Promise.resolve();
      await Promise.resolve();
    });
    await settle();
    expect(container.querySelector('[role="status"]')?.textContent).toBe(TEXTS.bn['pdf.notReady']);
    fetchMock.mockResolvedValueOnce({ type: 'opaqueredirect', status: 0 } as Response);
    await act(async () => {
      fireEvent.click(link);
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(assign).toHaveBeenCalledWith(PATH);
    expect(reload).not.toHaveBeenCalled();
    // The download does not change the text: no second reading of the note.
    await settle();
    expect(container.querySelector('[role="status"]')?.textContent).toBe(TEXTS.bn['pdf.notReady']);

    fetchMock.mockResolvedValueOnce(new Response(null, { status: 401 }));
    await act(async () => {
      fireEvent.click(link);
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(reload).toHaveBeenCalledTimes(1);
  });
});

// TC-R1-17-64 (lead request of 2026-12-16): the card of a complete application on "My
// applications" (R1-23) offers the download of the application PDF with the behaviour of the link
// on the confirmation page.
const COMPLETE: ApplicationListItem = {
  driveCode: 'wbp_cons_2024',
  names: {
    en: 'WBP Constable / Lady Constable 2024',
    bn: 'পশ্চিমবঙ্গ পুলিশ কনস্টেবল / লেডি কনস্টেবল ২০২৪',
  },
  applicationNo: 'WC000001',
  state: 'submitted',
  paymentState: 'not_required',
  changedAt: '2024-03-10T06:30:00.000Z',
  nextAction: { kind: 'download', href: '/candidate/v1/drives/wbp_cons_2024/application/pdf' },
};

const CARD_TEXTS = {
  en: 'Download the application',
  bn: 'আবেদনপত্র ডাউনলোড করুন',
} as const;

describe('the download of the application PDF on My applications', () => {
  it('TC-R1-17-64 the 2 translation files have the text of the card action', () => {
    const en = messages('en');
    const bn = messages('bn');
    expect(en['applications.action.download']).toBe(CARD_TEXTS.en);
    expect(bn['applications.action.download']).toBe(CARD_TEXTS.bn);
    expect(bn['applications.action.download']).not.toMatch(/[A-Za-z]/);
    // The key of R1-23 does not change.
    expect(en['applications.action.view']).toBe('View the application');
  });

  it('TC-R1-17-64 the card of a complete application links to the PDF route and shows the text of each answer', async () => {
    const fetchMock = vi.fn<typeof fetch>();
    vi.stubGlobal('fetch', fetchMock);
    const { container } = render(
      createElement('div', null, [
        createElement(ApplicationItemCard, { key: 1, lang: 'en', item: COMPLETE }),
        createElement(ApplicationItemCard, {
          key: 2,
          lang: 'en',
          item: { ...COMPLETE, driveCode: 'kp_cons_2024', applicationNo: 'KC000007' },
        }),
      ]),
    );
    const cards = Array.from(container.querySelectorAll('article'));
    expect(cards).toHaveLength(2);
    const card = cards[0] as HTMLElement;
    const links = Array.from(card.querySelectorAll('a'));
    expect(links).toHaveLength(1);
    const link = links[0] as HTMLAnchorElement;
    expect(link.textContent).toBe(`${CARD_TEXTS.en} ${COMPLETE.names.en}`);
    expect(link.textContent.startsWith('Download the application')).toBe(true);
    expect(link.textContent).not.toContain('View the application');
    expect(link.getAttribute('href')).toBe(PATH);
    expect(link.getAttribute('data-ready')).toBe('true');
    expect(link.className).toBe('rb-btn rb-btn-primary');
    expect(link.querySelector('svg.rb-icon')?.getAttribute('aria-hidden')).toBe('true');
    // The status of each card has its own id; it is empty until an answer.
    const noteId = link.getAttribute('aria-describedby') ?? '';
    const otherId = cards[1]?.querySelector('a')?.getAttribute('aria-describedby') ?? '';
    expect(noteId).not.toBe('');
    expect(otherId).not.toBe(noteId);
    const status = (): string => {
      const note = card.querySelector(`[id="${noteId}"]`);
      expect(note?.getAttribute('role')).toBe('status');
      return note?.textContent ?? '';
    };
    expect(status()).toBe('');

    fetchMock.mockResolvedValueOnce(new Response(null, { status: 404 }));
    await act(async () => {
      fireEvent.click(link);
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(fetchMock).toHaveBeenLastCalledWith(PATH, {
      redirect: 'manual',
      credentials: 'same-origin',
      cache: 'no-store',
    });
    await settle();
    expect(status()).toBe(TEXTS.en['pdf.notReady']);
    expect(cards[1]?.querySelector('[role="status"]')?.textContent).toBe('');
    fetchMock.mockResolvedValueOnce(new Response(null, { status: 503 }));
    await act(async () => {
      fireEvent.click(link);
      await Promise.resolve();
      await Promise.resolve();
    });
    await settle();
    expect(status()).toBe(TEXTS.en['pdf.unavailable']);
  });

  it('TC-R1-17-64 the Bengali card has the Bengali text and the same PDF route (no language part)', async () => {
    const assign = vi.fn();
    const reload = vi.fn();
    vi.stubGlobal('location', { href: window.location.href, assign, reload });
    const fetchMock = vi.fn<typeof fetch>();
    vi.stubGlobal('fetch', fetchMock);
    const { container } = render(
      createElement(ApplicationItemCard, { lang: 'bn', item: COMPLETE }),
    );
    const link = container.querySelector('a');
    if (link === null) throw new Error('no link');
    expect(link.textContent).toBe(`${CARD_TEXTS.bn} ${COMPLETE.names.bn}`);
    expect(link.getAttribute('href')).toBe(PATH);
    fetchMock.mockResolvedValueOnce(new Response(null, { status: 404 }));
    await act(async () => {
      fireEvent.click(link);
      await Promise.resolve();
      await Promise.resolve();
    });
    await settle();
    expect(container.querySelector('[role="status"]')?.textContent).toBe(TEXTS.bn['pdf.notReady']);
    fetchMock.mockResolvedValueOnce({ type: 'opaqueredirect', status: 0 } as Response);
    await act(async () => {
      fireEvent.click(link);
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(assign).toHaveBeenCalledWith(PATH);
  });

  it('TC-R1-17-64 a card with another action has no PDF link', () => {
    const { container } = render(
      createElement(ApplicationItemCard, {
        lang: 'en',
        item: { ...COMPLETE, paymentState: 'pending', nextAction: { kind: 'pay', inactive: true } },
      }),
    );
    expect(container.querySelector('a')).toBeNull();
    expect(container.textContent).not.toContain('Download the application');
  });
});
