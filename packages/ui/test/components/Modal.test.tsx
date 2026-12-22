// @vitest-environment jsdom
// Fact F10 is false: jsdom 31 has no HTMLDialogElement.prototype.showModal. The test adds a stub of
// showModal and close; TC-R1-38-65 (e2e, Task 9) is the real check in Chromium.
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { readFileSync } from 'node:fs';
import { useState } from 'react';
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

// R1-52: the alert variant for the staff session warning of the console. The default (no `alert`)
// keeps the markup of R1-38.
function staffWarning(
  options: {
    safe?: boolean;
    onStay?: () => void;
    onSignOut?: () => void;
    onClose?: () => void;
  } = {},
) {
  const { safe = true, onStay = vi.fn(), onSignOut = vi.fn(), onClose = vi.fn() } = options;
  return (
    <Modal
      open
      alert
      title="Your session will end soon"
      {...(safe ? { safeAction: { label: 'Stay signed in', onClick: onStay } } : {})}
      otherAction={{ label: 'Sign out', onClick: onSignOut }}
      onClose={onClose}
    >
      <p>Your session ends in 2 minutes.</p>
    </Modal>
  );
}

describe('Modal alert variant (R1-52)', () => {
  it('TC-R1-52-30 (unit) Modal alert: alertdialog, modal, labelled, described, no Close button, 2 buttons', () => {
    const onStay = vi.fn();
    const onSignOut = vi.fn();
    const { container } = render(staffWarning({ onStay, onSignOut }));
    const dialog = dialogOf(container);
    expect(showModal).toHaveBeenCalledTimes(1);
    expect(dialog.getAttribute('class')).toBe('rb-modal');
    expect(dialog.getAttribute('role')).toBe('alertdialog');
    expect(dialog.getAttribute('aria-modal')).toBe('true');
    expect(screen.getByRole('alertdialog', { name: 'Your session will end soon' })).toBe(dialog);

    const titleId = dialog.getAttribute('aria-labelledby') ?? '';
    expect(titleId).not.toBe('');
    expect(document.getElementById(titleId)?.tagName).toBe('H2');
    expect(document.getElementById(titleId)?.textContent).toBe('Your session will end soon');

    const bodyId = dialog.getAttribute('aria-describedby') ?? '';
    expect(bodyId).not.toBe('');
    expect(bodyId).not.toBe(titleId);
    const body = document.getElementById(bodyId);
    expect(body?.getAttribute('class')).toBe('rb-modal-body');
    expect(body?.textContent).toBe('Your session ends in 2 minutes.');
    expect(body?.closest('dialog')).toBe(dialog);
    // The body is not a live region (the dialog role announces it one time).
    expect(dialog.querySelector('[aria-live]')).toBeNull();

    expect(dialog.querySelector('.rb-modal-close')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Close' })).toBeNull();
    const buttons = dialog.querySelectorAll('button');
    expect(buttons).toHaveLength(2);
    expect(dialog.querySelectorAll('a')).toHaveLength(0);

    const safe = screen.getByRole('button', { name: 'Stay signed in' });
    expect(safe.getAttribute('class')).toBe('rb-btn rb-btn-primary');
    expect(document.activeElement).toBe(safe);

    const signOut = screen.getByRole('button', { name: 'Sign out' });
    expect(signOut.tagName).toBe('BUTTON');
    expect(signOut.getAttribute('type')).toBe('button');
    expect(signOut.getAttribute('class')).toBe('rb-btn rb-btn-secondary');
    fireEvent.click(signOut);
    expect(onSignOut).toHaveBeenCalledTimes(1);
    expect(onStay).not.toHaveBeenCalled();
    fireEvent.click(safe);
    expect(onStay).toHaveBeenCalledTimes(1);
  });

  it('TC-R1-52-30 (unit) Modal alert: Escape calls onClose; the host decides what it does', () => {
    const onClose = vi.fn();
    const { container } = render(staffWarning({ onClose }));
    const cancel = new Event('cancel', { cancelable: true });
    act(() => {
      dialogOf(container).dispatchEvent(cancel);
    });
    expect(cancel.defaultPrevented).toBe(true);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('TC-R1-52-37 (unit) a close of the browser while the host keeps open shows the dialog again', () => {
    // Chromium closes a modal dialog with no cancel event on a second Escape with no user
    // activation in between. At the time limit the host keeps `open` (planner decision P12).
    const onClose = vi.fn();
    const { container } = render(staffWarning({ safe: false, onClose }));
    const dialog = dialogOf(container);
    expect(showModal).toHaveBeenCalledTimes(1);
    act(() => {
      dialog.removeAttribute('open');
      dialog.dispatchEvent(new Event('close'));
    });
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(showModal).toHaveBeenCalledTimes(2);
    expect(dialog.open).toBe(true);
  });

  it('TC-R1-52-37 (unit) a close of the browser that the host accepts does not show the dialog again', () => {
    function Host() {
      const [open, setOpen] = useState(true);
      return (
        <Modal
          open={open}
          alert
          title="Your session will end soon"
          otherAction={{ label: 'Sign out', onClick: vi.fn() }}
          onClose={() => {
            setOpen(false);
          }}
        >
          <p>Your session ends in 2 minutes.</p>
        </Modal>
      );
    }
    const { container } = render(<Host />);
    const dialog = dialogOf(container);
    act(() => {
      dialog.removeAttribute('open');
      dialog.dispatchEvent(new Event('close'));
    });
    expect(showModal).toHaveBeenCalledTimes(1);
    expect(dialog.open).toBe(false);
  });

  // The close() of a browser: the close event comes later, as a queued task (Chromium: up to 1
  // frame later). `deliver` sends the oldest event that waits.
  function queuedClose(): { deliver: () => void; waiting: () => number } {
    const queue: HTMLDialogElement[] = [];
    Object.defineProperty(proto, 'close', {
      configurable: true,
      value: function (this: HTMLDialogElement) {
        if (!this.hasAttribute('open')) return;
        this.removeAttribute('open');
        queue.push(this);
      },
    });
    return {
      deliver: () => {
        const dialog = queue.shift();
        if (dialog === undefined) throw new Error('no close event waits');
        act(() => {
          dialog.dispatchEvent(new Event('close'));
        });
      },
      waiting: () => queue.length,
    };
  }

  it('TC-R1-52-31 (unit) a late close event of the close from `open` does not call onClose', () => {
    const events = queuedClose();
    const onClose = vi.fn();
    const { container, rerender } = render(session(true, onClose));
    const dialog = dialogOf(container);
    // 2 times: the host closes the dialog and opens it again before the close event comes.
    for (let i = 0; i < 2; i += 1) {
      rerender(session(false, onClose));
      expect(dialog.open).toBe(false);
      rerender(session(true, onClose));
      expect(dialog.open).toBe(true);
    }
    expect(events.waiting()).toBe(2);
    events.deliver();
    events.deliver();
    expect(onClose).not.toHaveBeenCalled();
    expect(dialog.open).toBe(true);
  });

  it('TC-R1-52-31 (unit) a close of the browser after a close from `open` calls onClose', () => {
    const events = queuedClose();
    const onClose = vi.fn();
    const { container, rerender } = render(session(true, onClose));
    const dialog = dialogOf(container);
    rerender(session(false, onClose));
    rerender(session(true, onClose));
    // A second Escape: the browser closes the dialog before the first close event comes.
    dialog.close();
    expect(events.waiting()).toBe(2);
    events.deliver();
    expect(onClose).not.toHaveBeenCalled();
    events.deliver();
    expect(onClose).toHaveBeenCalledTimes(1);
    // The host keeps `open`: the dialog shows again.
    expect(dialog.open).toBe(true);
  });

  it('TC-R1-52-30 (unit) Modal alert: an otherAction with href stays a link', () => {
    const { container } = render(
      <Modal
        open
        alert
        title="Your session will end soon"
        safeAction={{ label: 'Stay signed in', onClick: vi.fn() }}
        otherAction={{ label: 'Sign out', href: '/sign-out' }}
        onClose={vi.fn()}
      >
        <p>Text</p>
      </Modal>,
    );
    const link = screen.getByRole('link', { name: 'Sign out' });
    expect(link.getAttribute('href')).toBe('/sign-out');
    expect(dialogOf(container).querySelectorAll('button')).toHaveLength(1);
  });

  it('TC-R1-52-37 (unit) Modal alert with no safeAction: exactly 1 button, with the focus', () => {
    const onSignOut = vi.fn();
    const { container } = render(staffWarning({ safe: false, onSignOut }));
    const dialog = dialogOf(container);
    expect(dialog.getAttribute('role')).toBe('alertdialog');
    const buttons = dialog.querySelectorAll('button');
    expect(buttons).toHaveLength(1);
    expect(screen.queryByRole('button', { name: 'Stay signed in' })).toBeNull();
    const signOut = screen.getByRole('button', { name: 'Sign out' });
    expect(document.activeElement).toBe(signOut);
    fireEvent.click(signOut);
    expect(onSignOut).toHaveBeenCalledTimes(1);

    const html = renderToStaticMarkup(staffWarning({ safe: false }));
    expect(html).toContain(
      '<button type="button" class="rb-btn rb-btn-secondary" autofocus="">Sign out</button>',
    );
  });

  it('TC-R1-52-30 (unit) Modal default does not change: the markup of today', () => {
    const html = renderToStaticMarkup(
      <Modal
        open
        title="T"
        safeAction={{ label: 'Stay logged in', onClick: () => undefined }}
        otherAction={{ label: 'Log out', href: '/log-out' }}
        onClose={() => undefined}
      >
        <p>Body</p>
      </Modal>,
    );
    const id = /aria-labelledby="([^"]+)"/.exec(html)?.[1] ?? '';
    expect(id).not.toBe('');
    expect(html.split(id).join('ID')).toBe(
      '<dialog class="rb-modal" aria-labelledby="ID"><div class="rb-modal-head"><h2 id="ID">T</h2>' +
        '<button type="button" class="rb-modal-close" aria-label="Close"><svg class="rb-icon" viewBox="0 0 24 24" aria-hidden="true">' +
        '<path d="M18 6 6 18"></path><path d="m6 6 12 12"></path></svg></button></div>' +
        '<div class="rb-modal-body"><p>Body</p></div><div class="rb-modal-foot">' +
        '<a class="rb-btn rb-btn-secondary" href="/log-out">Log out</a>' +
        '<button type="button" class="rb-btn rb-btn-primary" autofocus="">Stay logged in</button></div></dialog>',
    );
  });
});
