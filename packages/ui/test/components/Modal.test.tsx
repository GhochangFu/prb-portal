// @vitest-environment jsdom
// Fact F10 is false: jsdom 31 has no HTMLDialogElement.prototype.showModal. The test adds a stub of
// showModal and close; TC-R1-38-65 (e2e, Task 9) is the real check in Chromium.
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Modal } from '../../src/content/index.js';
import { contentFixtures } from '../../src/fixtures/content.js';
import { fixtureQuery } from '../support/content-dom.js';

const proto = HTMLDialogElement.prototype;
const original = {
  showModal: Object.getOwnPropertyDescriptor(proto, 'showModal'),
  close: Object.getOwnPropertyDescriptor(proto, 'close'),
};
const showModal = vi.fn(function (this: HTMLDialogElement) {
  this.setAttribute('open', '');
});
const close = vi.fn(function (this: HTMLDialogElement) {
  if (!this.hasAttribute('open')) return;
  this.removeAttribute('open');
  this.dispatchEvent(new Event('close'));
});

beforeEach(() => {
  showModal.mockClear();
  close.mockClear();
  Object.defineProperty(proto, 'showModal', { value: showModal, configurable: true });
  Object.defineProperty(proto, 'close', { value: close, configurable: true });
});

afterEach(() => {
  cleanup();
  for (const [name, descriptor] of Object.entries(original)) {
    if (descriptor === undefined) Reflect.deleteProperty(proto, name);
    else Object.defineProperty(proto, name, descriptor);
  }
});

function session(open: boolean, onClose = vi.fn(), onStay = vi.fn()) {
  return (
    <Modal
      open={open}
      title="Your session ends in 2 minutes"
      safeAction={{ label: 'Stay logged in', onClick: onStay }}
      otherAction={{ label: 'Log out', href: '/log-out' }}
      onClose={onClose}
    >
      <p>We saved your answers up to the last Save and continue.</p>
    </Modal>
  );
}

function dialogOf(container: HTMLElement): HTMLDialogElement {
  const dialog = container.querySelector('dialog');
  if (!(dialog instanceof HTMLDialogElement)) throw new Error('no dialog');
  return dialog;
}

describe('Modal', () => {
  it('TC-R1-38-65 (unit) the modal is a native dialog with a labelled title and a Close button', () => {
    const { container } = render(session(true));
    const dialog = dialogOf(container);
    expect(dialog.getAttribute('class')).toBe('rb-modal');
    expect(showModal).toHaveBeenCalledTimes(1);
    expect(dialog.hasAttribute('open')).toBe(true);
    const titleId = dialog.getAttribute('aria-labelledby') ?? '';
    expect(titleId).not.toBe('');
    const title = document.getElementById(titleId);
    expect(title?.tagName).toBe('H2');
    expect(title?.textContent).toBe('Your session ends in 2 minutes');
    expect(title?.closest('dialog')).toBe(dialog);

    const closeButton = dialog.querySelector('button.rb-modal-close');
    expect(closeButton?.getAttribute('type')).toBe('button');
    expect(closeButton?.getAttribute('aria-label')).toBe('Close');
    expect(closeButton?.querySelector('svg.rb-icon')?.getAttribute('aria-hidden')).toBe('true');

    const safe = screen.getByRole('button', { name: 'Stay logged in' });
    expect(safe.getAttribute('class')).toBe('rb-btn rb-btn-primary');
    // The focus goes to the safe action.
    expect(document.activeElement).toBe(safe);
    const other = screen.getByRole('link', { name: 'Log out' });
    expect(other.getAttribute('href')).toBe('/log-out');
    expect(other.getAttribute('class')).toBe('rb-btn rb-btn-secondary');
    expect(dialog.textContent).not.toMatch(/withdraw/i);
  });

  it('TC-R1-38-65 (unit) the server markup: autofocus on the safe action, no open attribute', () => {
    const html = renderToStaticMarkup(session(true));
    expect(html).toMatch(/^<dialog class="rb-modal" aria-labelledby="[^"]+">/);
    expect(html).toContain('<button type="button" class="rb-btn rb-btn-primary" autofocus="">');
    expect(html).not.toContain(' open=""');
    expect(html).not.toContain(' style="');
  });

  it('TC-R1-38-65 (unit) open and close follow the prop; Escape and the Close button call onClose', () => {
    const onClose = vi.fn();
    const onStay = vi.fn();
    const { container, rerender } = render(session(false, onClose, onStay));
    const dialog = dialogOf(container);
    expect(showModal).not.toHaveBeenCalled();
    expect(dialog.hasAttribute('open')).toBe(false);

    rerender(session(true, onClose, onStay));
    expect(showModal).toHaveBeenCalledTimes(1);

    // Escape: the cancel event.
    const cancel = new Event('cancel', { cancelable: true });
    act(() => {
      dialog.dispatchEvent(cancel);
    });
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(cancel.defaultPrevented).toBe(true);

    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    expect(onClose).toHaveBeenCalledTimes(2);

    fireEvent.click(screen.getByRole('button', { name: 'Stay logged in' }));
    expect(onStay).toHaveBeenCalledTimes(1);

    // The host closes it: close() runs, and the close event does not call onClose again.
    rerender(session(false, onClose, onStay));
    expect(close).toHaveBeenCalledTimes(1);
    expect(dialog.hasAttribute('open')).toBe(false);
    expect(onClose).toHaveBeenCalledTimes(2);
  });

  it('TC-R1-38-65 (unit) a close event of the browser while open calls onClose', () => {
    const onClose = vi.fn();
    const { container } = render(session(true, onClose));
    act(() => {
      dialogOf(container).dispatchEvent(new Event('close'));
    });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('TC-R1-38-65 (unit) the source has the client directive', () => {
    const path = join(import.meta.dirname, '../../src/content/Modal.tsx');
    expect(readFileSync(path, 'utf8')).toMatch(/^'use client';/);
  });

  it('TC-R1-38-65 (fixture) the modal fixture opens the session warning and closes it', () => {
    const { container } = render(contentFixtures.modal?.render(fixtureQuery()) ?? <></>);
    const dialog = dialogOf(container);
    expect(dialog.hasAttribute('open')).toBe(false);
    fireEvent.click(screen.getByRole('button', { name: 'Show session warning' }));
    expect(showModal).toHaveBeenCalledTimes(1);
    expect(dialog.querySelector('h2')?.textContent).toBe('Your session ends in 2 minutes');
    expect(screen.getByRole('link', { name: 'Log out' })).not.toBeNull();
    expect(document.activeElement?.textContent).toBe('Stay logged in');
    fireEvent.click(screen.getByRole('button', { name: 'Stay logged in' }));
    expect(close).toHaveBeenCalledTimes(1);
    expect(dialog.hasAttribute('open')).toBe(false);
    expect(container.textContent).not.toMatch(/withdraw/i);
  });
});
