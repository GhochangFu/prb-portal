// @vitest-environment jsdom
// The rules and samples window of the upload step (R1-60, revamp §8.4, lead decision L7) and the
// rule lists of the photo and the signature (revamp §8.1, §8.2, §9.1 P and S). jsdom has no
// showModal: the test gives small fakes, as the CropDialog tests do.
import { t, type MessageKey } from '@prb/ui';
import { cleanup, fireEvent, render } from '@testing-library/react';
import { createElement, StrictMode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PhotoRules, SignatureRules } from '../components/apply/upload/RulesList.js';
import { RulesWindow, type RulesTab } from '../components/apply/upload/RulesWindow.js';

const NAME = 'ANANYA MONDAL';
const PHOTO_RULES_EN = [
  'A recent photo, facing forward and looking straight at the camera.',
  'Nothing covers the face.',
  'The background is in clear contrast to you.',
  'No head covering.',
  'Eyes open and visible, with no reflection or glare from glasses.',
  'No sunglasses, tinted glasses, glass frames or hair over the eyes.',
  'No "red eye".',
  'No shadows in the picture.',
  'A normal expression.',
];
const EXAMPLE_NAMES = ['MD. ABC DEF', 'Md. Abc Def', 'ABC DEF', 'Abc Def'];

// The order of the calls of close() and onClose: the dialog closes first, so the browser gives the
// focus back to the opener before the host unmounts the window.
let calls: string[];

beforeEach(() => {
  calls = [];
  HTMLDialogElement.prototype.showModal = function (this: HTMLDialogElement) {
    this.setAttribute('open', '');
  };
  HTMLDialogElement.prototype.close = function (this: HTMLDialogElement) {
    calls.push('close');
    this.removeAttribute('open');
  };
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

function textOf(node: Element | null | undefined): string {
  return (node?.textContent ?? '').replace(/\s+/g, ' ').trim();
}

function openWindow(options: { lang?: 'en' | 'bn'; initialTab?: RulesTab; name?: string } = {}): {
  page: ReturnType<typeof render>;
  onClose: ReturnType<typeof vi.fn>;
} {
  const onClose = vi.fn((viewed: readonly RulesTab[]) => {
    calls.push(`onClose:${viewed.join(',')}`);
  });
  const page = render(
    createElement(RulesWindow, {
      lang: options.lang ?? 'en',
      initialTab: options.initialTab ?? 'photo',
      applicantName: options.name ?? NAME,
      samples: {
        photo: createElement('svg', { 'data-testid': 'sample-photo' }),
        signature: createElement('svg', { 'data-testid': 'sample-signature' }),
      },
      onClose,
    }),
  );
  return { page, onClose };
}

function tabsOf(page: ReturnType<typeof render>): HTMLButtonElement[] {
  return [...page.container.ownerDocument.querySelectorAll<HTMLButtonElement>('[role="tab"]')];
}

function panelsOf(page: ReturnType<typeof render>): HTMLElement[] {
  return [...page.container.ownerDocument.querySelectorAll<HTMLElement>('[role="tabpanel"]')];
}

function selected(page: ReturnType<typeof render>): string {
  return textOf(tabsOf(page).find((tab) => tab.getAttribute('aria-selected') === 'true'));
}

describe('the rule lists', () => {
  it('TC-R1-60-07 the 9 photo rules, in order, in each language', () => {
    const en = render(createElement(PhotoRules, { lang: 'en' }));
    expect(en.container.querySelectorAll('ul')).toHaveLength(1);
    const items = [...en.container.querySelectorAll('ul > li')].map((li) => textOf(li));
    expect(items).toEqual(PHOTO_RULES_EN);
    cleanup();

    const bn = render(createElement(PhotoRules, { lang: 'bn' }));
    const bnItems = [...bn.container.querySelectorAll('ul > li')].map((li) => textOf(li));
    expect(bnItems).toHaveLength(9);
    bnItems.forEach((text, index) => {
      expect(text).toBe(t('bn', `upload.photo.rule${String(index + 1)}` as MessageKey));
      expect(text).not.toBe('');
      expect(text).not.toMatch(/[A-Za-z]/);
    });
  });

  it('TC-R1-60-12 the signature rule and the 2 examples', () => {
    const en = render(createElement(SignatureRules, { lang: 'en' }));
    expect(textOf(en.container.querySelector('p'))).toBe(
      'Sign your full name as you wrote it in "Applicant\'s name", in longhand.',
    );
    expect([...en.container.querySelectorAll('ul > li')].map((li) => textOf(li))).toEqual([
      "Example a) Applicant's name: ABC DEF. Signature: Abc Def",
      "Example b) Applicant's name: MD. ABC DEF. Signature: Md. Abc Def",
    ]);
    cleanup();

    const bn = render(createElement(SignatureRules, { lang: 'bn' }));
    const rule = textOf(bn.container.querySelector('p'));
    const [a, b] = [...bn.container.querySelectorAll('ul > li')].map((li) => textOf(li));
    expect(rule).toBe(t('bn', 'upload.signature.rule'));
    expect(a).toContain('ABC DEF');
    expect(a).toContain('Abc Def');
    expect(b).toContain('MD. ABC DEF');
    expect(b).toContain('Md. Abc Def');
    for (const text of [rule, a ?? '', b ?? '']) {
      const rest = EXAMPLE_NAMES.reduce((left, name) => left.split(name).join(''), text);
      expect(rest).not.toBe('');
      expect(rest).not.toMatch(/[A-Za-z]/);
    }
  });
});

describe('the rules and samples window', () => {
  it('TC-R1-60-15 (window) the content of each tab', () => {
    const { page } = openWindow();
    const dialog = page.container.querySelector('dialog');
    expect(dialog?.classList.contains('rb-modal')).toBe(true);
    expect(dialog?.classList.contains('rb-ruleswin')).toBe(true);
    expect(dialog?.hasAttribute('open')).toBe(true);
    const title = dialog?.getAttribute('aria-labelledby') ?? '';
    expect(textOf(page.container.ownerDocument.getElementById(title))).toBe('Rules and samples');
    expect(page.container.ownerDocument.getElementById(title)?.tagName).toBe('H2');
    expect(dialog?.querySelector('[role="tablist"]')).not.toBeNull();
    expect(tabsOf(page).map((tab) => textOf(tab))).toEqual(['Photo', 'Signature']);
    expect(selected(page)).toBe('Photo');
    const close = dialog?.querySelector('button.rb-modal-close');
    expect(close?.getAttribute('aria-label')).toBe('Close');
    expect(close?.getAttribute('type')).toBe('button');

    const [photo, signature] = panelsOf(page);
    const photoText = textOf(photo);
    expect(photo?.hidden).toBe(false);
    expect(signature?.hidden).toBe(true);
    expect(photoText).toContain(
      'Check how your uploaded photo must look. The pictures below are samples only.',
    );
    expect(photoText).toContain(t('en', 'upload.photo.lead2'));
    expect(photo?.querySelectorAll('li')).toHaveLength(9);
    expect(photo?.querySelector('[data-testid="sample-photo"]')).not.toBeNull();
    expect(photo?.querySelector('[data-testid="sample-signature"]')).toBeNull();
    expect(photoText).toContain(`Applicant name: ${NAME}`);
    // The order of the panel: lead-in 1, the samples, lead-in 2, the rules, the name.
    expect(photoText.indexOf('Check how')).toBeLessThan(photoText.indexOf('To prevent'));
    expect(photoText.indexOf('To prevent')).toBeLessThan(photoText.indexOf('A recent photo'));
    expect(photoText.indexOf('A normal expression.')).toBeLessThan(
      photoText.indexOf('Applicant name:'),
    );
    cleanup();

    const second = openWindow({ initialTab: 'signature' });
    expect(selected(second.page)).toBe('Signature');
    const [hiddenPhoto, shown] = panelsOf(second.page);
    expect(hiddenPhoto?.hidden).toBe(true);
    expect(shown?.hidden).toBe(false);
    const signText = textOf(shown);
    expect(signText).toContain('How to sign in longhand. The pictures below are samples only.');
    expect(signText).toContain(t('en', 'upload.signature.rule'));
    expect(signText).toContain(t('en', 'upload.signature.exampleA'));
    expect(signText).toContain(t('en', 'upload.signature.exampleB'));
    expect(shown?.querySelector('[data-testid="sample-signature"]')).not.toBeNull();
    expect(signText).toContain(`Applicant name: ${NAME}`);
    cleanup();

    const bn = openWindow({ lang: 'bn' });
    const bnDialog = bn.page.container.querySelector('dialog');
    const bnTitle = bnDialog?.getAttribute('aria-labelledby') ?? '';
    expect(textOf(bn.page.container.ownerDocument.getElementById(bnTitle))).toBe(
      t('bn', 'upload.rules.title'),
    );
    expect(tabsOf(bn.page).map((tab) => textOf(tab))).toEqual([
      t('bn', 'upload.rules.tabPhoto'),
      t('bn', 'upload.rules.tabSignature'),
    ]);
    expect(textOf(panelsOf(bn.page)[0])).toContain(NAME);
    expect(textOf(panelsOf(bn.page)[0])).toContain(t('bn', 'upload.applicantName', { name: NAME }));
  });

  it('TC-R1-60-16 the tabs with the keyboard', () => {
    const { page } = openWindow();
    const [photo, signature] = tabsOf(page);
    if (photo === undefined || signature === undefined) throw new Error('no tabs');
    // The first focus is on the selected tab.
    expect(page.container.ownerDocument.activeElement).toBe(photo);
    const check = (name: 'Photo' | 'Signature') => {
      const on = name === 'Photo' ? photo : signature;
      const off = name === 'Photo' ? signature : photo;
      expect(on.getAttribute('aria-selected')).toBe('true');
      expect(off.getAttribute('aria-selected')).toBe('false');
      expect(on.getAttribute('tabindex')).toBe('0');
      expect(off.getAttribute('tabindex')).toBe('-1');
      expect(page.container.ownerDocument.activeElement).toBe(on);
      const panels = panelsOf(page);
      expect(panels.find((panel) => !panel.hidden)?.id).toBe(on.getAttribute('aria-controls'));
      expect(panels.filter((panel) => panel.hidden)).toHaveLength(1);
    };
    fireEvent.keyDown(photo, { key: 'ArrowRight' });
    check('Signature');
    fireEvent.keyDown(signature, { key: 'ArrowRight' });
    check('Photo');
    fireEvent.keyDown(photo, { key: 'ArrowLeft' });
    check('Signature');
    fireEvent.keyDown(signature, { key: 'Home' });
    check('Photo');
    fireEvent.keyDown(photo, { key: 'End' });
    check('Signature');
    // The pairs of aria-controls and aria-labelledby.
    for (const tab of [photo, signature]) {
      const panel = page.container.ownerDocument.getElementById(
        tab.getAttribute('aria-controls') ?? '',
      );
      expect(panel?.getAttribute('role')).toBe('tabpanel');
      expect(panel?.getAttribute('aria-labelledby')).toBe(tab.id);
      expect(tab.id).not.toBe('');
      expect(tab.getAttribute('type')).toBe('button');
    }
    // A click selects a tab too.
    fireEvent.click(photo);
    expect(photo.getAttribute('aria-selected')).toBe('true');
  });

  it('TC-R1-60-20 the Close button, Escape and the backdrop', () => {
    // (a) Close with only the first tab shown.
    const a = openWindow();
    const close = () => a.page.container.querySelector<HTMLButtonElement>('.rb-modal-close');
    fireEvent.click(close() as HTMLButtonElement);
    expect(a.onClose).toHaveBeenCalledTimes(1);
    expect(a.onClose).toHaveBeenCalledWith(['photo']);
    // The dialog closes before the host gets the answer (the focus goes back to the opener).
    expect(calls).toEqual(['close', 'onClose:photo']);
    fireEvent.click(close() as HTMLButtonElement);
    expect(a.onClose).toHaveBeenCalledTimes(1);
    cleanup();

    // (a) after a change of tab.
    const b = openWindow();
    const tab = tabsOf(b.page)[0];
    fireEvent.keyDown(tab as HTMLElement, { key: 'ArrowRight' });
    fireEvent.keyDown(tabsOf(b.page)[1] as HTMLElement, { key: 'ArrowLeft' });
    fireEvent.click(b.page.container.querySelector('.rb-modal-close') as HTMLElement);
    expect(b.onClose).toHaveBeenCalledWith(['photo', 'signature']);
    cleanup();

    // (b) Escape: the cancel event of the dialog.
    const c = openWindow({ initialTab: 'signature' });
    const dialog = c.page.container.querySelector('dialog') as HTMLDialogElement;
    const cancel = new Event('cancel', { cancelable: true });
    dialog.dispatchEvent(cancel);
    expect(cancel.defaultPrevented).toBe(true);
    expect(c.onClose).toHaveBeenCalledTimes(1);
    expect(c.onClose).toHaveBeenCalledWith(['signature']);
    // A close event of the browser after it makes no second call.
    dialog.dispatchEvent(new Event('close'));
    expect(c.onClose).toHaveBeenCalledTimes(1);
    cleanup();

    // (c) A click on the backdrop (the dialog element itself) does nothing.
    const d = openWindow();
    const own = d.page.container.querySelector('dialog') as HTMLDialogElement;
    fireEvent.click(own);
    expect(d.onClose).toHaveBeenCalledTimes(0);
    expect(own.hasAttribute('open')).toBe(true);
    // Only its own dialog handles Escape: a key or a cancel event outside does nothing.
    fireEvent.keyDown(document.body, { key: 'Escape' });
    const other = document.createElement('dialog');
    document.body.append(other);
    other.dispatchEvent(new Event('cancel', { cancelable: true }));
    other.remove();
    expect(d.onClose).toHaveBeenCalledTimes(0);
    // A close of the browser (not from the window) gives the answer too. The browser closes the
    // dialog before the close event (an open dialog ignores the event: the StrictMode case).
    own.removeAttribute('open');
    own.dispatchEvent(new Event('close'));
    expect(d.onClose).toHaveBeenCalledTimes(1);
    expect(d.onClose).toHaveBeenCalledWith(['photo']);
  });

  it('TC-R1-60-17 (window) Tab and Shift+Tab stay inside the window', () => {
    const { page } = openWindow();
    const doc = page.container.ownerDocument;
    const close = doc.querySelector<HTMLButtonElement>('.rb-modal-close');
    const shown = panelsOf(page).find((panel) => !panel.hidden);
    expect(close).not.toBeNull();
    expect(shown).toBeDefined();
    // Tab on the last element goes to the first; Shift+Tab on the first goes to the last.
    shown?.focus();
    const tab = fireEvent.keyDown(shown as HTMLElement, { key: 'Tab' });
    expect(tab).toBe(false);
    expect(doc.activeElement).toBe(close);
    const back = fireEvent.keyDown(close as HTMLElement, { key: 'Tab', shiftKey: true });
    expect(back).toBe(false);
    expect(doc.activeElement).toBe(shown);
    // A Tab inside the list is the browser's own move.
    const first = tabsOf(page)[0];
    first?.focus();
    expect(fireEvent.keyDown(first as HTMLElement, { key: 'Tab' })).toBe(true);
    expect(doc.activeElement).toBe(first);
  });

  it('TC-R1-60-68 (window) the window renders and acts with no console call', () => {
    const spies = (['log', 'info', 'warn', 'error', 'debug'] as const).map((name) =>
      vi.spyOn(console, name).mockImplementation(() => undefined),
    );
    for (const lang of ['en', 'bn'] as const) {
      render(createElement(PhotoRules, { lang }));
      render(createElement(SignatureRules, { lang }));
      const { page, onClose } = openWindow({ lang });
      const [photo] = tabsOf(page);
      fireEvent.keyDown(photo as HTMLElement, { key: 'End' });
      fireEvent.keyDown(tabsOf(page)[1] as HTMLElement, { key: 'Home' });
      fireEvent.click(page.container.querySelector('.rb-modal-close') as HTMLElement);
      expect(onClose).toHaveBeenCalledTimes(1);
      cleanup();
    }
    for (const spy of spies) expect(spy).not.toHaveBeenCalled();
  });

  it('TC-R1-60-20 (window) the window stays open in StrictMode (the close event of the first effect run)', async () => {
    // As a browser: close() queues a close event; the second effect run opens the window again
    // before the event runs.
    HTMLDialogElement.prototype.close = function (this: HTMLDialogElement) {
      this.removeAttribute('open');
      setTimeout(() => this.dispatchEvent(new Event('close')), 0);
    };
    const onClose = vi.fn();
    const page = render(
      createElement(
        StrictMode,
        null,
        createElement(RulesWindow, {
          lang: 'en',
          initialTab: 'photo',
          applicantName: NAME,
          samples: { photo: createElement('svg'), signature: createElement('svg') },
          onClose,
        }),
      ),
    );
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(page.baseElement.querySelector('dialog')?.hasAttribute('open')).toBe(true);
    expect(onClose).not.toHaveBeenCalled();
  });
});
