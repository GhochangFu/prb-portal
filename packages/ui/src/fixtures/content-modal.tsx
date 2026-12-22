'use client';
// The client fixture of the modal (Task 7): a button opens the session warning, the only modal of
// release 1 (ux §5 p21). The browser returns the focus to this button when the dialog closes.
import { useState, type ReactElement } from 'react';
import { flushSync } from 'react-dom';
import { Modal } from '../content/Modal.js';
import type { Lang } from '../text/i18n.js';

export function SessionWarningFixture({ lang }: { lang: Lang }): ReactElement {
  const [open, setOpen] = useState(false);
  const close = (): void => {
    setOpen(false);
  };
  return (
    <>
      <button
        type="button"
        className="rb-btn rb-btn-secondary"
        onClick={() => {
          setOpen(true);
        }}
      >
        Show session warning
      </button>
      <Modal
        open={open}
        lang={lang}
        title="Your session ends in 2 minutes"
        safeAction={{ label: 'Stay logged in', onClick: close }}
        otherAction={{ label: 'Log out', href: '/' }}
        onClose={close}
      >
        <p>We saved your answers up to the last Save and continue. Stay logged in to continue.</p>
      </Modal>
    </>
  );
}

/**
 * The host of the tests TC-R1-101-01 to TC-R1-101-03: it counts the onClose calls and keeps the
 * dialog open. "Close and open again" does both in 1 task, before the browser sends the close event:
 * flushSync runs the effect of the Modal each time.
 */
export function KeepOpenFixture({ lang }: { lang: Lang }): ReactElement {
  const [open, setOpen] = useState(false);
  const [calls, setCalls] = useState(0);
  const show = (value: boolean): void => {
    flushSync(() => {
      setOpen(value);
    });
  };
  return (
    <>
      <button
        type="button"
        className="rb-btn rb-btn-secondary"
        onClick={() => {
          show(true);
        }}
      >
        Show session warning
      </button>
      <p>Calls of onClose: {calls}</p>
      <Modal
        open={open}
        lang={lang}
        title="Your session ends in 2 minutes"
        safeAction={{
          label: 'Close and open again',
          onClick: () => {
            show(false);
            show(true);
          },
        }}
        onClose={() => {
          setCalls((n) => n + 1);
        }}
      >
        <p>This dialog stays open.</p>
      </Modal>
    </>
  );
}
