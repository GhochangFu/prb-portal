// @vitest-environment jsdom
// The upload step in the R1-59 step card with the legacy content (R1-60, revamp §6.2 item 4, §8.1
// to §8.3, §8.7): the head with "Step n of N" and the saved text, the warning, the photo card and
// the signature card in their order, the chips and the caution with the limits of the drive, the
// applicant name of the view, the declaration checkbox that a close of the rules window enables,
// the refusal of "Save and continue", and the read-only view after the close. The calls of the API
// are mocks (the harness of upload-step.test.ts).
import {
  DECLARATION_TEXTS,
  type DraftDocument,
  type DraftFile,
  type DraftView,
  type StoredDeclaration,
} from '@prb/application/form';
import { formatTime, t } from '@prb/ui';
import { act, cleanup, fireEvent, render, waitFor } from '@testing-library/react';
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
  saveDeclaration: vi.fn(),
}));
vi.mock('../components/apply/upload/put.js', () => ({ putFile: vi.fn() }));

const client = await import('../lib/candidate-api.client.js');
const { ApplyLive, requestSettle } = await import('../components/apply/ApplyLive.js');
const { UploadStep } = await import('../components/apply/upload/UploadStep.js');
const { PictureCard } = await import('../components/apply/upload/PictureCard.js');
const { ReadOnlyFiles } = await import('../components/apply/upload/ReadOnlyFiles.js');
const { ApplyScreen } = await import('../components/apply/ApplyScreen.js');
const { useUploadQueue } = await import('../components/apply/upload/useUpload.js');

const requestUploadLink = vi.mocked(client.requestUploadLink);
const loadFileLink = vi.mocked(client.loadFileLink);
const saveDeclaration = vi.mocked(client.saveDeclaration);

const CODE = 'wbp_cons_2024';
const T1 = '2024-03-10T06:30:00.000Z';
const T1_5 = '2024-03-10T06:35:00.000Z';
const DP = 'I have seen how the photo must look, and I uploaded and cropped it accordingly.';
const DS = 'I have seen how to sign, and I uploaded and cropped it accordingly.';
const WARNING =
  'Upload a recent passport-size photograph, taken in the last 3 months before the date of your application. The Board compares it with the photographs taken at each stage of the recruitment. If one does not match, your candidature can be rejected.';
const OPEN_PHOTO = 'Open the photo rules and samples, then tick the declaration.';
const OPEN_SIGNATURE = 'Open the signature rules and samples, then tick the declaration.';
const LONG_NAME = 'SUBHANKAR CHATTOPADHYAY BANDYOPADHYAY MUKHERJE';
const DOCUMENT: DraftDocument = {
  slot: 'document.madhyamik_admit',
  label: { en: 'Madhyamik admit card', bn: 'মাধ্যমিক প্রবেশপত্র' },
  needed: true,
  requiredIf: null,
  limits: {
    contentTypes: ['application/pdf'],
    minBytes: 102400,
    maxBytes: 307200,
    widthPx: null,
    heightPx: null,
  },
};

function stored(id: 'photo' | 'signature'): StoredDeclaration {
  return {
    textKey: DECLARATION_TEXTS[id].textKey,
    textVersion: DECLARATION_TEXTS[id].textVersion,
    lang: 'en',
    tickedAt: T1,
  };
}

const BOTH = { photo: stored('photo'), signature: stored('signature') };

/** D3: the draft of P1 with no file (version 5, saved at T1). */
function d3(changes: Partial<DraftView> = {}): DraftView {
  return draftView(CODE, { version: 5, savedAt: T1, ...changes });
}

/** D3F: D3 with a checked photo and a checked signature (version 6). */
function d3f(changes: Partial<DraftView> = {}): DraftView {
  const view = d3({ version: 6 });
  return {
    ...view,
    files: view.files.map((file): DraftFile => ({
      ...file,
      state: 'checked',
      sizeBytes: 20000,
      contentType: 'image/jpeg',
      checkedAt: T1,
    })),
    ...changes,
  };
}

function show(view: DraftView, lang: 'en' | 'bn' = 'en', step?: number, total?: number) {
  return render(
    createElement(ApplyLive, null, createElement(UploadStep, { lang, view, step, total })),
  );
}

function textOf(node: Element | null | undefined): string {
  return (node?.textContent ?? '').replace(/\s+/g, ' ').trim();
}

function cardOf(container: HTMLElement, kind: 'photo' | 'signature'): HTMLElement {
  const card = container.querySelector(`#rb-upload-${kind}`)?.closest('section.rb-upload-card');
  if (!(card instanceof HTMLElement)) throw new Error(`no card ${kind}`);
  return card;
}

function checkbox(container: HTMLElement, kind: 'photo' | 'signature'): HTMLInputElement {
  const box = container.querySelector(`#rb-upload-${kind}-declaration`);
  if (!(box instanceof HTMLInputElement)) throw new Error(`no checkbox ${kind}`);
  return box;
}

function submit(container: HTMLElement): void {
  const form = container.querySelector('form#rb-apply-form');
  if (form === null) throw new Error('no form');
  fireEvent.submit(form);
}

function links(container: HTMLElement): [string, string | null][] {
  return [...container.querySelectorAll('.rb-errsum a')].map((link) => [
    textOf(link),
    link.getAttribute('href'),
  ]);
}

/** Opens the rules window from the card, selects the tabs, and closes it with Close. */
function viewRules(
  container: HTMLElement,
  from: 'photo' | 'signature',
  select: readonly string[] = [],
): void {
  const opener = container.querySelector(`#rb-upload-${from}-rules`);
  if (!(opener instanceof HTMLButtonElement)) throw new Error('no rules button');
  fireEvent.click(opener);
  const dialog = container.querySelector('dialog.rb-ruleswin');
  if (dialog === null) throw new Error('no window');
  for (const name of select) {
    const tab = [...dialog.querySelectorAll('[role="tab"]')].find((item) => textOf(item) === name);
    if (tab === undefined) throw new Error(`no tab ${name}`);
    fireEvent.click(tab);
  }
  const close = dialog.querySelector('button.rb-modal-close');
  if (close === null) throw new Error('no close');
  fireEvent.click(close);
}

let consoleCalls: ReturnType<typeof vi.spyOn>[] = [];

beforeEach(() => {
  router.refresh.mockReset();
  router.push.mockReset();
  HTMLDialogElement.prototype.showModal = function (this: HTMLDialogElement) {
    this.setAttribute('open', '');
  };
  HTMLDialogElement.prototype.close = function (this: HTMLDialogElement) {
    this.removeAttribute('open');
  };
  vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:test');
  vi.spyOn(URL, 'revokeObjectURL').mockReturnValue(undefined);
  vi.stubGlobal('location', { assign: vi.fn() });
  loadFileLink.mockResolvedValue('http://127.0.0.1:9000/b/k?X-Amz-Signature=x');
  consoleCalls = (['log', 'info', 'warn', 'error', 'debug'] as const).map((method) =>
    vi.spyOn(console, method),
  );
});

afterEach(() => {
  cleanup();
  vi.resetAllMocks();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('the upload step in the step card', () => {
  it('TC-R1-60-04 the upload step in the StepCard', () => {
    const check = (page: ReturnType<typeof render>, lang: 'en' | 'bn') => {
      const forms = page.container.querySelectorAll('form#rb-apply-form');
      expect(forms).toHaveLength(1);
      const submits = page.container.querySelectorAll('button[type="submit"]');
      expect(submits).toHaveLength(1);
      expect(submits[0]?.closest('form#rb-apply-form')).toBe(forms[0]);
      expect(page.container.querySelectorAll('.rb-form-section')).toHaveLength(0);
      expect(page.container.querySelectorAll('section.rb-stepcard.rb-compact')).toHaveLength(1);
      // TC-R1-60-05: the warning is the first child of the body; it is not a live region.
      const first = page.container.querySelector('.rb-stepcard-body')?.firstElementChild;
      expect(first?.classList.contains('rb-notice')).toBe(true);
      expect(first?.classList.contains('rb-notice-danger')).toBe(true);
      expect(first?.querySelectorAll('svg[aria-hidden="true"]')).toHaveLength(1);
      expect(first?.hasAttribute('role')).toBe(false);
      expect(first?.hasAttribute('aria-live')).toBe(false);
      expect(textOf(first)).toBe(t(lang, 'upload.warning.recentPhoto'));
    };

    // (a)
    const a = show(d3(), 'en', 4, 5);
    expect(
      a.getByRole('heading', { level: 2, name: 'Photo, signature and documents' }),
    ).toBeTruthy();
    expect(textOf(a.container.querySelector('.rb-stepcard-step'))).toBe('Step 4 of 5');
    const saved = a.container.querySelector('.rb-stepcard-saved');
    expect(saved?.getAttribute('role')).toBe('status');
    expect(textOf(saved)).toBe('Draft saved at 12:00 pm');
    expect(textOf(a.container.querySelector('.rb-stepcard-body')?.firstElementChild)).toBe(WARNING);
    check(a, 'en');
    cleanup();

    // (b)
    const b = show(d3({ savedAt: null }), 'en', 4, 5);
    const empty = b.container.querySelector('.rb-stepcard-saved[role="status"]');
    expect(empty).not.toBeNull();
    expect(empty?.textContent).toBe('');
    check(b, 'en');
    cleanup();

    // (c)
    const c = show(d3(), 'bn', 4, 5);
    expect(textOf(c.container.querySelector('.rb-stepcard-step'))).toBe(
      t('bn', 'frame.stepOf', { n: '৪', total: '৫' }),
    );
    expect(textOf(c.container.querySelector('.rb-stepcard-saved'))).toBe(
      t('bn', 'apply.savedAt', { time: formatTime(T1, 'bn') }),
    );
    expect(textOf(c.container.querySelector('.rb-stepcard-head'))).not.toMatch(/[0-9]/);
    check(c, 'bn');
    cleanup();

    // With no step and total the head has the position of the upload step in the view.
    const d = show(d3());
    expect(textOf(d.container.querySelector('.rb-stepcard-step'))).toBe('Step 4 of 5');
  });

  it('TC-R1-60-02 (step) the saved text follows a new view', async () => {
    const page = show(d3(), 'en', 4, 5);
    const saved = () => textOf(page.container.querySelector('.rb-stepcard-saved'));
    expect(saved()).toBe('Draft saved at 12:00 pm');
    page.rerender(
      createElement(
        ApplyLive,
        null,
        createElement(UploadStep, {
          lang: 'en',
          view: d3({ version: 6, savedAt: T1_5 }),
          step: 4,
          total: 5,
        }),
      ),
    );
    expect(saved()).toBe('Draft saved at 12:05 pm');
    expect(document.getElementById('rb-apply-live')?.textContent).not.toContain('Draft saved');
    for (const notice of page.container.querySelectorAll('.rb-notice')) {
      expect(notice.textContent).not.toContain('Draft saved');
    }
    cleanup();

    // A save of the last section asks for a settle: the saved text comes after the mount (W4).
    requestSettle(undefined, true);
    const next = show(d3(), 'en', 4, 5);
    expect(next.container.querySelector('.rb-stepcard-saved')?.textContent).toBe('');
    await waitFor(() => {
      expect(textOf(next.container.querySelector('.rb-stepcard-saved'))).toBe(
        'Draft saved at 12:00 pm',
      );
    });
    expect(document.activeElement?.id).toBe('rb-apply-section-title');
    expect(document.getElementById('rb-apply-live')?.textContent).not.toContain('Draft saved');
  });
});

describe('the photo card and the signature card', () => {
  it('TC-R1-60-08 the photo chips and caution use the drive limits', () => {
    const chips = (page: ReturnType<typeof render>) =>
      [...page.container.querySelectorAll('#rb-upload-photo-chips > li.rb-chip')].map((li) =>
        textOf(li),
      );
    const a = show(d3());
    expect(chips(a)).toEqual(['JPEG', '10 KB to 50 KB', '138 × 177 pixels', '3.5 cm × 4.5 cm']);
    const caution = a.container.querySelector('#rb-upload-photo-caution');
    expect(textOf(caution)).toBe(
      'Caution: Check that your photo fits well inside the white box. If it does not, scan the photo again and upload it again. Keep the proportion: 138 × 177 pixels, or 3.5 cm × 4.5 cm.',
    );
    expect(textOf(caution?.querySelector('strong'))).toBe('Caution:');
    expect(caution?.closest('.rb-notice')?.classList.contains('rb-notice-warning')).toBe(true);
    expect(caution?.closest('section.rb-upload-card')).toBe(cardOf(a.container, 'photo'));
    cleanup();

    const view = d3();
    const b = show({
      ...view,
      files: view.files.map((file) =>
        file.slot === 'photo'
          ? {
              ...file,
              limits: {
                ...file.limits,
                minBytes: 20480,
                maxBytes: 40960,
                widthPx: 150,
                heightPx: 200,
              },
            }
          : file,
      ),
    });
    expect(chips(b)).toEqual(['JPEG', '20 KB to 40 KB', '150 × 200 pixels', '3.5 cm × 4.5 cm']);
    const text = textOf(b.container.querySelector('#rb-upload-photo-caution'));
    expect(text).toContain('150 × 200 pixels');
    expect(text).toContain('3.5 cm × 4.5 cm');
  });

  it('TC-R1-60-13 the signature chips and caution', () => {
    const chips = (page: ReturnType<typeof render>) =>
      [...page.container.querySelectorAll('#rb-upload-signature-chips > li.rb-chip')].map((li) =>
        textOf(li),
      );
    const a = show(d3());
    expect(chips(a)).toEqual(['JPEG', '10 KB to 30 KB', '350 × 90 pixels', '9.2 cm × 2.4 cm']);
    const caution = a.container.querySelector('#rb-upload-signature-caution');
    expect(textOf(caution)).toBe(
      'Caution: Check that your signature fits inside the white box. The tails of letters such as y, g and p, and the tops of letters such as T, E, B and P, must not be cut. If they are cut, scan the signature again and upload it again. Size 10 KB to 30 KB; 350 × 90 pixels, or 9.2 cm × 2.4 cm.',
    );
    expect(caution?.closest('.rb-notice')?.classList.contains('rb-notice-warning')).toBe(true);
    cleanup();

    const view = d3();
    const b = show({
      ...view,
      files: view.files.map((file) =>
        file.slot === 'signature'
          ? { ...file, limits: { ...file.limits, minBytes: 5120, maxBytes: 20480, heightPx: 63 } }
          : file,
      ),
    });
    expect(chips(b)).toEqual(['JPEG', '5 KB to 20 KB', '350 × 63 pixels', '9.2 cm × 2.4 cm']);
    const text = textOf(b.container.querySelector('#rb-upload-signature-caution'));
    expect(text).toContain('5 KB to 20 KB');
    expect(text).toContain('350 × 63 pixels');
  });

  it('TC-R1-60-06, -11 (card) the content of each card in order', async () => {
    const page = show(d3());
    const inOrder = (nodes: (Element | null | undefined)[]) => {
      nodes.forEach((node, index) => {
        expect(node, `part ${String(index)}`).toBeInstanceOf(Element);
        const next = nodes[index + 1];
        if (next === undefined || node === null || node === undefined || next === null) return;
        expect(
          node.compareDocumentPosition(next) & Node.DOCUMENT_POSITION_FOLLOWING,
          `part ${String(index)} before part ${String(index + 1)}`,
        ).toBeTruthy();
      });
    };
    const cards = [...page.container.querySelectorAll('section.rb-upload-card')];
    expect(cards).toEqual([cardOf(page.container, 'photo'), cardOf(page.container, 'signature')]);

    // The photo card.
    const photo = cardOf(page.container, 'photo');
    const heading = photo.querySelector('h3');
    expect(photo.getAttribute('aria-labelledby')).toBe(heading?.id);
    expect(heading?.id).not.toBe('');
    expect(textOf(heading)).toBe('Photograph* (required)');
    expect(heading?.querySelector('.rb-sr')?.textContent).toBe(' (required)');
    expect(heading?.querySelector('.rb-req')?.getAttribute('aria-hidden')).toBe('true');
    const alt = photo.querySelector('p.rb-upload-card-alt');
    expect(alt?.getAttribute('lang')).toBe('bn');
    expect(textOf(alt)).toBe('ছবি');
    const ruleLine = [...photo.querySelectorAll('p')].find(
      (p) =>
        textOf(p) ===
        'Face forward, eyes open, no head covering, no dark glasses, background in clear contrast.',
    );
    const rules = photo.querySelector('button#rb-upload-photo-rules');
    expect(rules?.getAttribute('type')).toBe('button');
    expect(rules?.classList.contains('rb-btn-tertiary')).toBe(true);
    expect(textOf(rules)).toBe('See the rules and samples');
    const box = checkbox(page.container, 'photo');
    expect(textOf(box.closest('label'))).toBe(DP);
    expect(box.checked).toBe(false);
    expect(box.disabled).toBe(true);
    expect(box.getAttribute('aria-describedby')).toBe('rb-upload-photo-hint');
    expect(textOf(document.getElementById('rb-upload-photo-hint'))).toBe(
      'Open "See the rules and samples" first.',
    );
    const details = photo.querySelector('details');
    expect(details?.hasAttribute('open')).toBe(true);
    expect(textOf(details?.querySelector('summary'))).toBe('Photo rules');
    expect(details?.querySelectorAll('li')).toHaveLength(9);
    expect(textOf(photo.querySelector('#rb-upload-photo label'))).toBe('Choose photo');
    // The chooser is described by the chips and the caution.
    const chooser = photo.querySelector('#rb-upload-photo input[type="file"]');
    expect(chooser?.getAttribute('aria-describedby')?.split(' ')).toEqual(
      expect.arrayContaining(['rb-upload-photo-chips', 'rb-upload-photo-caution']),
    );
    // The title shows 1 time in the card: FileUpload has it for the screen reader only.
    expect(
      photo.querySelector('#rb-upload-photo .rb-upload-title')?.classList.contains('rb-sr'),
    ).toBe(true);
    expect(photo.querySelector('.rb-upload-spec')).toBeNull();
    inOrder([
      heading,
      alt,
      photo.querySelector('#rb-upload-photo-chips'),
      ruleLine,
      photo.querySelector('#rb-upload-photo'),
      rules,
      box,
      details,
      photo.querySelector('#rb-upload-photo-caution'),
    ]);

    // The signature card.
    const signature = cardOf(page.container, 'signature');
    const sHeading = signature.querySelector('h3');
    expect(textOf(sHeading)).toBe('Full signature in longhand* (required)');
    expect(sHeading?.querySelector('.rb-req')?.getAttribute('aria-hidden')).toBe('true');
    const sAlt = signature.querySelector('p.rb-upload-card-alt');
    expect(textOf(sAlt)).toBe('পূর্ণাঙ্গ স্বাক্ষর');
    const name = [...signature.querySelectorAll('p')].find(
      (p) => textOf(p) === 'Applicant name: ANANYA MONDAL',
    );
    const match = [...signature.querySelectorAll('p')].find(
      (p) => textOf(p) === 'Check that the signature matches the name in your application.',
    );
    const sBox = checkbox(page.container, 'signature');
    expect(textOf(sBox.closest('label'))).toBe(DS);
    expect([sBox.checked, sBox.disabled]).toEqual([false, true]);
    const sDetails = signature.querySelector('details');
    expect(sDetails?.hasAttribute('open')).toBe(true);
    expect(textOf(sDetails?.querySelector('summary'))).toBe('Signature rules');
    expect(sDetails?.querySelectorAll('li')).toHaveLength(2);
    expect(textOf(signature.querySelector('#rb-upload-signature label'))).toBe('Choose signature');
    inOrder([
      sHeading,
      sAlt,
      signature.querySelector('#rb-upload-signature-chips'),
      signature.querySelector('#rb-upload-signature'),
      name,
      match,
      signature.querySelector('#rb-upload-signature-rules'),
      sBox,
      sDetails,
      signature.querySelector('#rb-upload-signature-caution'),
    ]);
    // The photo card only has the short rule line.
    expect(signature.textContent).not.toContain('Face forward');
    cleanup();

    // TC-R1-60-09: a checked photo gives "Replace photo" and no "Remove"; the order stays.
    const done = show(d3f());
    const card = cardOf(done.container, 'photo');
    expect(textOf(card)).toContain('Replace photo');
    expect(textOf(card)).not.toContain('Choose photo');
    expect(textOf(card)).not.toContain('Remove');
    expect(textOf(cardOf(done.container, 'signature'))).toContain('Replace signature');
    await waitFor(() => {
      expect(done.container.querySelectorAll('img.rb-file-preview')).toHaveLength(2);
    });
    expect(
      card
        .querySelector('#rb-upload-photo-chips')
        ?.compareDocumentPosition(card.querySelector('#rb-upload-photo') as Node),
    ).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
  });

  it('TC-R1-60-14 (card) the applicant name comes from the view', async () => {
    const name = (page: ReturnType<typeof render>) => textOf(cardOf(page.container, 'signature'));
    // A name value in the answers is not the applicant name.
    const view = d3({ applicantName: 'MD. ABC DEF' });
    const a = show({ ...view, values: { ...view.values, name: 'WRONG NAME' } });
    expect(name(a)).toContain('Applicant name: MD. ABC DEF');
    expect(name(a)).toContain('Check that the signature matches the name in your application.');
    expect(a.container.textContent).not.toContain('WRONG NAME');
    cleanup();

    const b = show(d3f({ applicantName: 'MD. ABC DEF' }));
    await waitFor(() => {
      expect(cardOf(b.container, 'signature').querySelector('img.rb-file-preview')).not.toBeNull();
    });
    expect(name(b)).toContain('Applicant name: MD. ABC DEF');
    expect(name(b)).toContain('Check that the signature matches the name in your application.');
    cleanup();

    const c = show(d3f({ applicantName: LONG_NAME }));
    expect(name(c)).toContain(`Applicant name: ${LONG_NAME}`);
  });
});

describe('the declarations of the step', () => {
  it('TC-R1-60-21 (step) a close of the rules window enables the checkbox of each tab seen', () => {
    const page = show(d3f());
    viewRules(page.container, 'photo');
    expect(page.container.querySelector('dialog')).toBeNull();
    expect(checkbox(page.container, 'photo').disabled).toBe(false);
    expect(checkbox(page.container, 'photo').checked).toBe(false);
    expect(checkbox(page.container, 'photo').hasAttribute('aria-describedby')).toBe(false);
    expect(document.getElementById('rb-upload-photo-hint')).toBeNull();
    expect(checkbox(page.container, 'signature').disabled).toBe(true);
    expect(document.getElementById('rb-upload-signature-hint')).not.toBeNull();
    // The window from the photo card, with the tab "Signature" seen: both are enabled.
    viewRules(page.container, 'photo', ['Signature']);
    expect(checkbox(page.container, 'signature').disabled).toBe(false);
    expect(checkbox(page.container, 'photo').disabled).toBe(false);
    // A click on a disabled checkbox sent nothing.
    expect(saveDeclaration).not.toHaveBeenCalled();
    cleanup();

    // The window from the signature card opens on the tab "Signature".
    const fromSignature = show(d3f());
    fireEvent.click(fromSignature.container.querySelector('#rb-upload-signature-rules') as Element);
    const selected = fromSignature.container.querySelector('[role="tab"][aria-selected="true"]');
    expect(textOf(selected)).toBe('Signature');
    expect(textOf(fromSignature.container.querySelector('dialog'))).toContain(
      'Applicant name: ANANYA MONDAL',
    );
    // The sample pictures of @prb/ui are in the window.
    expect(
      fromSignature.container.querySelectorAll('dialog [role="tabpanel"] svg[role="img"]').length,
    ).toBeGreaterThanOrEqual(4);
    cleanup();

    // A stored declaration: checked and enabled at the first render.
    const stored1 = show(d3f({ declarations: { photo: stored('photo') } }));
    expect(checkbox(stored1.container, 'photo').checked).toBe(true);
    expect(checkbox(stored1.container, 'photo').disabled).toBe(false);
    expect(checkbox(stored1.container, 'signature').disabled).toBe(true);
  });

  it('TC-R1-60-21 (step) a tick of an enabled checkbox saves it through the queue of the step', async () => {
    const view = d3f();
    saveDeclaration.mockResolvedValue({
      status: 'ok',
      view: { ...view, version: 7, declarations: { photo: stored('photo') } },
    });
    const page = show(view);
    viewRules(page.container, 'photo');
    fireEvent.click(checkbox(page.container, 'photo'));
    await waitFor(() => {
      expect(saveDeclaration).toHaveBeenCalledTimes(1);
    });
    expect(saveDeclaration).toHaveBeenCalledWith(CODE, 'photo', {
      version: 6,
      textVersion: 1,
      lang: 'en',
      ticked: true,
    });
    await waitFor(() => {
      expect(router.refresh).toHaveBeenCalledTimes(1);
    });
    expect(checkbox(page.container, 'photo').checked).toBe(true);
    // A failed tick: 1 alert with a plain text; the box goes back.
    saveDeclaration.mockResolvedValueOnce({ status: 'failed' });
    viewRules(page.container, 'signature');
    fireEvent.click(checkbox(page.container, 'signature'));
    await waitFor(() => {
      expect(textOf(page.container.querySelector('.rb-notice-danger[role="alert"]'))).toBe(
        'We could not save your tick. Try again.',
      );
    });
    expect(checkbox(page.container, 'signature').checked).toBe(false);
    expect(saveDeclaration.mock.calls[1]?.[2].version).toBe(7);
  });

  it('TC-R1-60-27 (step) Save and continue refuses a missing file or tick', () => {
    // (a) D3F, no declaration, the window never opened.
    const a = show(d3f());
    submit(a.container);
    expect(textOf(a.container.querySelector('.rb-errsum h2'))).toBe('There are 2 problems');
    expect(document.activeElement).toBe(a.container.querySelector('.rb-errsum'));
    expect(links(a.container)).toEqual([
      [OPEN_PHOTO, '#rb-upload-photo-rules'],
      [OPEN_SIGNATURE, '#rb-upload-signature-rules'],
    ]);
    fireEvent.click(a.container.querySelector('.rb-errsum a') as Element);
    expect(document.activeElement).toBe(a.container.querySelector('#rb-upload-photo-rules'));
    cleanup();

    // (b) The photo declaration stored; the signature checkbox enabled and not ticked.
    const b = show(d3f({ declarations: { photo: stored('photo') } }));
    viewRules(b.container, 'signature');
    submit(b.container);
    expect(textOf(b.container.querySelector('.rb-errsum h2'))).toBe('There is a problem');
    expect(links(b.container)).toEqual([
      ['Tick the declaration: Full signature in longhand', '#rb-upload-signature-declaration'],
    ]);
    fireEvent.click(b.container.querySelector('.rb-errsum a') as Element);
    expect(document.activeElement).toBe(checkbox(b.container, 'signature'));
    cleanup();

    // (c) D3 with both declarations: the 2 files, no declaration link.
    const c = show(d3({ declarations: BOTH }));
    submit(c.container);
    expect(links(c.container)).toEqual([
      ['Add: Photograph', '#rb-upload-photo'],
      ['Add: Full signature in longhand', '#rb-upload-signature'],
    ]);
    // The field shows the error too.
    expect(textOf(c.container.querySelector('#rb-upload-signature .rb-error-msg'))).toBe(
      'Add: Full signature in longhand',
    );
    // A needed document without a file is a problem after the pictures.
    cleanup();
    const docs = show(d3({ declarations: BOTH, documents: [DOCUMENT] }));
    submit(docs.container);
    expect(links(docs.container).at(-1)).toEqual([
      'Add: Madhyamik admit card',
      '#rb-upload-document.madhyamik_admit',
    ]);
    // A document that is not needed is not a problem.
    cleanup();
    const notNeeded = show(
      d3f({ declarations: BOTH, documents: [{ ...DOCUMENT, needed: false }] }),
    );
    submit(notNeeded.container);
    expect(notNeeded.container.querySelector('.rb-errsum')).toBeNull();
    cleanup();

    // In (a) to (c) no request went out.
    expect(saveDeclaration).not.toHaveBeenCalled();
    expect(requestUploadLink).not.toHaveBeenCalled();

    // (d) Each file and both declarations: R1-16 goes to the preview step (no notice of R1-15 P17).
    const d = show(d3f({ declarations: BOTH }));
    submit(d.container);
    expect(d.container.querySelector('.rb-errsum')).toBeNull();
    expect(router.push).toHaveBeenCalledWith('/drives/wbp_cons_2024/apply?section=preview');
    expect(saveDeclaration).not.toHaveBeenCalled();
  });

  it('TC-R1-60-27 (step) a tick that is still saving does not go on (R1-16: to the preview), and a failed save does not after', async () => {
    let answer: (value: { status: 'failed' }) => void = () => undefined;
    saveDeclaration.mockReturnValueOnce(
      new Promise((resolve) => {
        answer = resolve;
      }),
    );
    const page = show(d3f({ declarations: { photo: stored('photo') } }));
    viewRules(page.container, 'signature');
    fireEvent.click(checkbox(page.container, 'signature'));
    await waitFor(() => {
      expect(saveDeclaration).toHaveBeenCalledTimes(1);
    });
    submit(page.container);
    expect(page.container.querySelector('.rb-errsum')).toBeNull();
    expect(router.push).not.toHaveBeenCalled();
    answer({ status: 'failed' });
    await waitFor(() => {
      expect(textOf(page.container.querySelector('.rb-notice-danger[role="alert"]'))).toBe(
        'We could not save your tick. Try again.',
      );
    });
    expect(router.push).not.toHaveBeenCalled();
  });
});

describe('the size of a file in Bengali', () => {
  it('TC-R1-60-11 (card) the file line uses the unit of the chips (কেবি)', () => {
    const page = show(d3f(), 'bn');
    const line = textOf(page.container.querySelector('#rb-upload-photo .rb-upload-file'));
    expect(line).toContain('২০ কেবি');
    expect(line).not.toContain('KB');
    cleanup();
    const en = show(d3f());
    expect(textOf(en.container.querySelector('#rb-upload-photo .rb-upload-file'))).toContain(
      '20 KB',
    );
  });
});

describe('the read-only view', () => {
  it('TC-R1-60-56 (page) the read-only view after the close', async () => {
    const page = render(
      createElement(ApplyScreen, {
        lang: 'en',
        view: d3f({ window: 'closed', declarations: BOTH, documents: [DOCUMENT] }),
        sectionParam: 'uploads',
      }),
    );
    const ticked = [...page.container.querySelectorAll('p')]
      .map((p) => textOf(p))
      .filter((text) => text.startsWith('Ticked: '));
    expect(ticked).toEqual([`Ticked: ${DP}`, `Ticked: ${DS}`]);
    expect(page.container.querySelector('input')).toBeNull();
    for (const name of ['Choose photo', 'Replace photo', 'Choose file', 'Save and continue']) {
      expect(page.queryByRole('button', { name })).toBeNull();
    }
    expect(page.container.querySelector('form')).toBeNull();
    const rules = page.getAllByRole('button', { name: 'See the rules and samples' });
    expect(rules).toHaveLength(2);
    expect(textOf(page.container)).toContain('Applicant name: ANANYA MONDAL');
    // The titles of the cards and the 2 previews.
    expect(textOf(page.container)).toContain('Photograph');
    expect(textOf(page.container)).toContain('Full signature in longhand');
    await waitFor(() => {
      expect(page.container.querySelectorAll('img.rb-file-preview')).toHaveLength(2);
    });
    // The document table, with no chooser.
    expect(page.container.querySelector('table.rb-doctable')).not.toBeNull();
    // The window only shows the rules.
    fireEvent.click(rules[1] as Element);
    const selected = page.container.querySelector('dialog [role="tab"][aria-selected="true"]');
    expect(textOf(selected)).toBe('Signature');
    fireEvent.click(page.container.querySelector('dialog button.rb-modal-close') as Element);
    expect(page.container.querySelector('dialog')).toBeNull();
    cleanup();

    // A stored declaration at an old text version does not show as ticked.
    const old = render(
      createElement(ReadOnlyFiles, {
        lang: 'en',
        view: d3f({
          window: 'closed',
          declarations: { photo: { ...stored('photo'), textVersion: 0 } },
        }),
      }),
    );
    expect(old.container.textContent).not.toContain('Ticked:');
  });
});

describe('each new component of the step', () => {
  it('TC-R1-60-68 (cards) each new component renders in en and bn with no console call', async () => {
    for (const lang of ['en', 'bn'] as const) {
      const view = d3f();
      saveDeclaration.mockResolvedValue({
        status: 'ok',
        view: { ...view, version: 7, declarations: { photo: stored('photo') } },
      });
      const page = show(view, lang);
      viewRules(page.container, 'photo', [
        lang === 'en' ? 'Signature' : t('bn', 'upload.rules.tabSignature'),
      ]);
      fireEvent.click(checkbox(page.container, 'photo'));
      await waitFor(() => {
        expect(saveDeclaration).toHaveBeenCalled();
      });
      submit(page.container);
      expect(page.container.querySelector('.rb-errsum')).not.toBeNull();
      cleanup();
      saveDeclaration.mockReset();

      // The card alone, with its own queue.
      function Card() {
        const { queue, versionOf, setVersion } = useUploadQueue(1);
        const file = view.files[1];
        if (file === undefined) throw new Error('no signature');
        return createElement(PictureCard, {
          lang,
          kind: 'signature',
          driveCode: CODE,
          closesAt: view.closesAt,
          editLater: false,
          file,
          applicantName: 'ANANYA MONDAL',
          queue,
          versionOf,
          setVersion,
          onChecked: () => undefined,
          onError: () => undefined,
          declaration: { checked: false, enabled: false, onChange: () => undefined },
          onOpenRules: () => undefined,
        });
      }
      const card = render(createElement(ApplyLive, null, createElement(Card)));
      expect(card.container.querySelector('section.rb-upload-card')).not.toBeNull();
      expect(textOf(card.container.querySelector('h3'))).toContain(
        t(lang, 'upload.signature.title'),
      );
      cleanup();

      const closed = render(
        createElement(ReadOnlyFiles, {
          lang,
          view: d3f({ window: 'closed', declarations: BOTH, documents: [DOCUMENT] }),
        }),
      );
      await act(async () => {
        await Promise.resolve();
      });
      expect(closed.container.querySelectorAll('button').length).toBeGreaterThanOrEqual(2);
      cleanup();
    }
    for (const spy of consoleCalls) expect(spy).not.toHaveBeenCalled();
  });
});
