'use client';
// A native dialog element (Modal README, conflict C14). An effect calls showModal() when `open`
// becomes true and close() when it becomes false; the browser keeps the focus inside the dialog and
// returns it to the opener. In release 1 the only modal is the session warning (ux §5 p21, owner
// decision 3).
import { useEffect, useId, useRef, type ReactElement, type ReactNode } from 'react';
import { Icon } from '../primitives/Icon.js';
import { t, type Lang } from '../text/i18n.js';

export interface ModalProps {
  open: boolean;
  title: string;
  lang?: Lang;
  children: ReactNode;
  /** The safe action: primary, with the focus when the dialog opens. */
  safeAction: { label: string; onClick: () => void };
  otherAction?: { label: string; href: string };
  /** Escape, the Close button, or a close of the browser. The host sets `open` to false. */
  onClose: () => void;
}

export function Modal({
  open,
  title,
  lang = 'en',
  children,
  safeAction,
  otherAction,
  onClose,
}: ModalProps): ReactElement {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const safeRef = useRef<HTMLButtonElement>(null);
  const titleId = useId();

  useEffect(() => {
    const dialog = dialogRef.current;
    if (dialog === null) return;
    if (open && !dialog.open) {
      dialog.showModal();
      // React sets no autofocus attribute in the browser: move the focus to the safe action.
      safeRef.current?.focus();
    } else if (!open && dialog.open) {
      dialog.close();
    }
  }, [open]);

  return (
    <dialog
      ref={dialogRef}
      className="rb-modal"
      aria-labelledby={titleId}
      onCancel={(event) => {
        // Escape: the host closes the dialog through `open`.
        event.preventDefault();
        onClose();
      }}
      onClose={() => {
        // A close that did not come from `open` (for example a second Escape).
        if (open) onClose();
      }}
    >
      <div className="rb-modal-head">
        <h2 id={titleId}>{title}</h2>
        <button
          type="button"
          className="rb-modal-close"
          aria-label={t(lang, 'modal.close')}
          onClick={onClose}
        >
          <Icon name="close" />
        </button>
      </div>
      <div className="rb-modal-body">{children}</div>
      <div className="rb-modal-foot">
        {otherAction === undefined ? null : (
          <a className="rb-btn rb-btn-secondary" href={otherAction.href}>
            {otherAction.label}
          </a>
        )}
        <button
          ref={safeRef}
          type="button"
          className="rb-btn rb-btn-primary"
          autoFocus
          onClick={safeAction.onClick}
        >
          {safeAction.label}
        </button>
      </div>
    </dialog>
  );
}
