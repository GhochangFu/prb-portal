// @vitest-environment jsdom
// R1-69 (lead decisions L4, L5): the confirmation of a zero-fee application, the strip of the
// application page and the drive card. A fee of 0 never shows "₹0". The API files and
// next/navigation are mocks, as in submitted-screen.test.ts.
import type { DraftView } from '@prb/application/form';
import { cleanup, render } from '@testing-library/react';
import { createElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { declaredBoth, draftView, driveItem } from './apply-fixtures.js';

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
const { SubmittedScreen } = await import('../components/apply/preview/SubmittedScreen.js');
const { ApplyHead } = await import('../components/apply/ApplyFrame.js');
const { stripOfItem, stripOfView } = await import('../components/apply/steps.js');
const { DriveCard } = await import('../components/drives/DriveCard.js');

const loadFileLink = vi.mocked(client.loadFileLink);
const CODE = 'wbp_cons_2024';
const COMPLETE_EN = 'Your application is complete. No fee is required for this application.';
const COMPLETE_BN = 'আপনার আবেদন সম্পূর্ণ হয়েছে। এই আবেদনের জন্য কোনো ফি লাগবে না।';

function shown(changes: Partial<DraftView> = {}): DraftView {
  const view = draftView(CODE);
  return {
    ...view,
    sections: view.sections.map((section) => ({ id: section.id, state: 'complete' as const })),
    files: view.files.map((file) => ({
      ...file,
      state: 'checked' as const,
      sizeBytes: 20000,
      contentType: 'image/jpeg',
      checkedAt: '2024-03-10T06:00:00.000Z',
    })),
    declarations: declaredBoth(),
    state: 'submitted',
    applicationNo: 'TN24000001',
    submittedAt: '2024-03-10T06:30:00.000Z',
    place: 'Kolkata',
    paymentState: 'not_required',
    fee: { onlinePaise: 0 },
    ...changes,
  };
}

function textOf(element: Element | null | undefined): string {
  return (element?.textContent ?? '').replace(/\s+/g, ' ').trim();
}

function panelOf(container: HTMLElement): Element | null {
  return container.querySelector('section[aria-labelledby="rb-apply-section-title"]');
}

beforeEach(() => {
  loadFileLink.mockResolvedValue('http://127.0.0.1:9000/b/preview.jpg');
});

afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});

describe('the confirmation of a zero-fee application', () => {
  it('TC-R1-69-23 confirmation with no fee', () => {
    let page = render(createElement(SubmittedScreen, { lang: 'en', view: shown() }));
    let { container } = page;
    expect([...container.querySelectorAll('h2')].map((h) => textOf(h))).toContain(
      'Application submitted',
    );
    const panel = textOf(panelOf(container));
    expect(panel).toContain('TN24000001');
    expect(panel).toContain('Submitted on 10 March 2024, 12:00 pm');
    expect(panel).toContain(COMPLETE_EN);
    expect(page.queryAllByRole('button', { name: 'Pay the fee' })).toHaveLength(0);
    expect(textOf(container)).not.toContain('Payment is not open yet.');
    expect(container.querySelector('#rb-pay-note')).toBeNull();
    expect(container.querySelector('[aria-describedby="rb-pay-note"]')).toBeNull();
    expect(textOf(container)).not.toContain('₹');
    cleanup();

    page = render(createElement(SubmittedScreen, { lang: 'bn', view: shown() }));
    ({ container } = page);
    const bn = textOf(panelOf(container));
    expect(bn).toContain(COMPLETE_BN);
    expect(bn).toContain('TN24000001');
    expect(textOf(container)).not.toContain('ফি জমা দিন');
    expect(textOf(container)).not.toContain('ফি জমা দেওয়ার ব্যবস্থা এখনও চালু হয়নি।');
  });

  it('TC-R1-69-24 confirmation with a fee does not change', () => {
    let page = render(
      createElement(SubmittedScreen, {
        lang: 'en',
        view: shown({
          paymentState: 'pending',
          applicationNo: 'WC24000001',
          fee: { onlinePaise: 17000 },
        }),
      }),
    );
    const pay = page.getAllByRole('button', { name: 'Pay the fee' });
    expect(pay).toHaveLength(1);
    expect(pay[0]?.getAttribute('aria-disabled')).toBe('true');
    expect(pay[0]?.getAttribute('aria-describedby')).toBe('rb-pay-note');
    expect(textOf(page.container.querySelector('#rb-pay-note'))).toBe('Payment is not open yet.');
    expect(textOf(page.container)).not.toContain(COMPLETE_EN);
    cleanup();

    // The page decides by the payment state of the application, not by the fee of the view.
    page = render(
      createElement(SubmittedScreen, {
        lang: 'en',
        view: shown({ paymentState: 'pending', fee: { onlinePaise: 0 } }),
      }),
    );
    expect(page.getAllByRole('button', { name: 'Pay the fee' })).toHaveLength(1);
    expect(textOf(page.container)).not.toContain(COMPLETE_EN);
    cleanup();

    page = render(
      createElement(SubmittedScreen, {
        lang: 'en',
        view: shown({ paymentState: 'not_required', fee: { onlinePaise: 17000 } }),
      }),
    );
    expect(textOf(page.container)).toContain(COMPLETE_EN);
    expect(page.queryAllByRole('button', { name: 'Pay the fee' })).toHaveLength(0);
  });
});

describe('the strip and the drive card of a zero fee', () => {
  it('TC-R1-69-26 the strip values of the page', () => {
    const fromView = stripOfView(draftView(CODE, { fee: { onlinePaise: 0 } }), 'en');
    const fromItem = stripOfItem(driveItem(CODE, { fee: { onlinePaise: 0 } }), 'en');
    expect(fromView.feePaise).toBe(0);
    expect(fromItem.feePaise).toBe(0);
    for (const strip of [fromView, fromItem]) {
      const page = render(createElement(ApplyHead, { lang: 'en', name: 'Drive', strip }));
      const pairs = [...page.container.querySelectorAll('.rb-strip-item')].map((pair) => [
        textOf(pair.querySelector('dt')),
        textOf(pair.querySelector('.rb-strip-value')),
      ]);
      // R1-151 (a request of the Board): a fee of 0 has no Fee pair.
      expect(pairs.map(([label]) => label)).not.toContain('Fee');
      expect(textOf(page.container)).not.toContain('No fee');
      expect(textOf(page.container)).not.toContain('₹');
      cleanup();
    }
    const none = stripOfView(draftView(CODE, { fee: null }), 'en');
    expect(none.feePaise).toBeUndefined();
    const page = render(createElement(ApplyHead, { lang: 'en', name: 'Drive', strip: none }));
    expect([...page.container.querySelectorAll('dt')].map((dt) => textOf(dt))).not.toContain('Fee');
  });

  it('TC-R1-69-27 drive card: no ₹0', () => {
    const card = (lang: 'en' | 'bn', fee: { onlinePaise: number } | null): string => {
      const page = render(createElement(DriveCard, { lang, drive: driveItem(CODE, { fee }) }));
      const text = textOf(page.container);
      cleanup();
      return text;
    };
    const en0 = card('en', { onlinePaise: 0 });
    // R1-151 (a request of the Board): a fee of 0 has no text on the card.
    expect(en0).not.toContain('No fee');
    expect(en0).not.toContain('₹');
    const bn0 = card('bn', { onlinePaise: 0 });
    expect(bn0).not.toContain('আপনার শ্রেণির জন্য কোনো ফি নেই');
    expect(bn0).not.toContain('₹');
    expect(card('en', { onlinePaise: 2000 })).toContain('Fee for your category: ₹20');
    expect(card('bn', { onlinePaise: 2000 })).toContain('আপনার শ্রেণির ফি: ₹২০');
    const none = card('en', null);
    expect(none).not.toContain('Fee for your category');
    expect(none).not.toContain('No fee');
  });

  it('TC-R1-69-40 drive card of a zero-fee drive: last date to apply, no pay', () => {
    const card = (lang: 'en' | 'bn', fee: { onlinePaise: number } | null): string => {
      const page = render(createElement(DriveCard, { lang, drive: driveItem(CODE, { fee }) }));
      const text = textOf(page.container);
      cleanup();
      return text;
    };
    const en0 = card('en', { onlinePaise: 0 });
    expect(en0).toContain('Last date to apply: ');
    expect(en0).not.toContain('apply and pay');
    const bn0 = card('bn', { onlinePaise: 0 });
    expect(bn0).toContain('আবেদনের শেষ তারিখ: ');
    expect(bn0).not.toContain('আবেদন ও ফি জমার শেষ তারিখ');
    expect(card('en', { onlinePaise: 17000 })).toContain('Last date to apply and pay: ');
    expect(card('bn', { onlinePaise: 17000 })).toContain('আবেদন ও ফি জমার শেষ তারিখ: ');
    // R1-151: a fee that is not known gives no text with "pay".
    expect(card('en', null)).toContain('Last date to apply: ');
  });
});
