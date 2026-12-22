'use client';
// A native dialog element (Modal README, conflict C14). An effect calls showModal() when `open`
// becomes true and close() when it becomes false; the browser keeps the focus inside the dialog and
// returns it to the opener. In release 1 the only modal is the session warning (ux §5 p21, owner
// decision 3). R1-52 adds the alert variant for the staff session warning of the console: the role
// `alertdialog`, the body as the description, no Close button, and an optional safe action.
import { useEffect, useId, useRef, useState, type ReactElement, type ReactNode } from 'react';
import { Icon } from '../primitives/Icon.js';
import { t, type Lang } from '../text/i18n.js';

export interface ModalAction {
  label: string;
  onClick: () => void;
}

/** A link (`href`) or, in the alert variant, a button (`onClick`). */
export type ModalOtherAction = { label: string; href: string } | ModalAction;

interface ModalBaseProps {
  open: boolean;
  title: string;
  lang?: Lang;
  children: ReactNode;
  otherAction?: ModalOtherAction;
  /** Escape, the Close button, or a close of the browser. The host sets `open` to false. */
  onClose: () => void;
}

interface ModalDefaultProps extends ModalBaseProps {
  alert?: false;
  /** The safe action: primary, with the focus when the dialog opens. */
  safeAction: ModalAction;
}

interface ModalAlertProps extends ModalBaseProps {
  /** role="alertdialog", aria-modal="true", the body is the description, no Close button. */
  alert: true;
  /** Optional: with no safe action, the other action gets the focus. */
  safeAction?: ModalAction;
}

export type ModalProps = ModalDefaultProps | ModalAlertProps;

export function Modal({
  open,
  title,
  lang = 'en',
  children,
  alert = false,
  safeAction,
  otherAction,
  onClose,
}: ModalProps): ReactElement {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const safeRef = useRef<HTMLButtonElement>(null);
  const otherLinkRef = useRef<HTMLAnchorElement>(null);
  const otherButtonRef = useRef<HTMLButtonElement>(null);
  const titleId = useId();
  const bodyId = useId();
  // The action that gets the focus when the dialog opens.
  const otherFirst = safeAction === undefined;

  // Counts the closes of the browser, so that the effect runs again (see onClose below).
  const [reopen, setReopen] = useState(0);
  // The close events of our own dialog.close() that did not come yet. The browser queues 1 event
  // for each close() and sends them in order, so the dialog can be open again when one comes.
  const ownCloses = useRef(0);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (dialog === null) return;
    if (open && !dialog.open) {
      dialog.showModal();
      // React sets no autofocus attribute in the browser: move the focus to the first action.
      (otherFirst ? (otherLinkRef.current ?? otherButtonRef.current) : safeRef.current)?.focus();
    } else if (!open && dialog.open) {
      ownCloses.current += 1;
      dialog.close();
    }
  }, [open, otherFirst, reopen]);

  return (
    <dialog
      ref={dialogRef}
      className="rb-modal"
      {...(alert ? { role: 'alertdialog', 'aria-modal': true } : {})}
      aria-labelledby={titleId}
      {...(alert ? { 'aria-describedby': bodyId } : {})}
      onCancel={(event) => {
        // Escape: the host closes the dialog through `open`.
        event.preventDefault();
        onClose();
      }}
      onClose={() => {
        // The late event of a close from `open`: the host asked for that close.
        if (ownCloses.current > 0) {
          ownCloses.current -= 1;
          return;
        }
        // A close that did not come from `open` (for example a second Escape: Chromium closes the
        // dialog with no cancel event). If the host keeps `open`, the effect shows it again.
        if (open) {
          onClose();
          setReopen((n) => n + 1);
        }
      }}
    >
      <div className="rb-modal-head">
        <h2 id={titleId}>{title}</h2>
        {alert ? null : (
          <button
            type="button"
            className="rb-modal-close"
            aria-label={t(lang, 'modal.close')}
            onClick={onClose}
          >
            <Icon name="close" />
          </button>
        )}
      </div>
      <div className="rb-modal-body" {...(alert ? { id: bodyId } : {})}>
        {children}
      </div>
      <div className="rb-modal-foot">
        {otherAction === undefined ? null : 'href' in otherAction ? (
          <a
            ref={otherLinkRef}
            className="rb-btn rb-btn-secondary"
            href={otherAction.href}
            {...(otherFirst ? { autoFocus: true } : {})}
          >
            {otherAction.label}
          </a>
        ) : (
          <button
            ref={otherButtonRef}
            type="button"
            className="rb-btn rb-btn-secondary"
            {...(otherFirst ? { autoFocus: true } : {})}
            onClick={otherAction.onClick}
          >
            {otherAction.label}
          </button>
        )}
        {safeAction === undefined ? null : (
          <button
            ref={safeRef}
            type="button"
            className="rb-btn rb-btn-primary"
            autoFocus
            onClick={safeAction.onClick}
          >
            {safeAction.label}
          </button>
        )}
      </div>
    </dialog>
  );
}
