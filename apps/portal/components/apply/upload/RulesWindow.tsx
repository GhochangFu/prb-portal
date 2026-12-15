'use client';
// The rules and samples window of the upload step (R1-60, revamp §8.4, lead decision L7): a native
// dialog opened with showModal(), as Modal.tsx of @prb/ui. The browser keeps the focus inside the
// dialog, makes the page behind it inert, and gives the focus back to the opener at the close.
// 2 tabs (Photo, Signature; the WAI-ARIA tabs pattern with a roving tabindex); each panel has the
// lead-in, the sample pictures of the tab, the second lead-in, the rules and the applicant name.
// The close (the Close button, Escape, or a close of the browser) tells the host which tabs were
// shown, so the host enables the declaration of each (TC-R1-60-20, -21). A click on the backdrop
// does nothing. Tab and Shift+Tab wrap inside the window. Only the dialog handles its keys: no
// listener on the document. The host mounts the window only while it is open, as CropDialog.
import { Icon, t, type Lang } from '@prb/ui';
import {
  useEffect,
  useId,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactElement,
  type ReactNode,
} from 'react';
import { PhotoRules, SignatureRules } from './RulesList';

export type RulesTab = 'photo' | 'signature';

const TABS: readonly RulesTab[] = ['photo', 'signature'];

const TAB_KEYS = {
  photo: 'upload.rules.tabPhoto',
  signature: 'upload.rules.tabSignature',
} as const;

const LEAD_KEYS = {
  photo: ['upload.photo.lead1', 'upload.photo.lead2'],
  signature: ['upload.signature.lead1', 'upload.signature.lead2'],
} as const;

export interface RulesWindowProps {
  lang: Lang;
  initialTab: RulesTab;
  applicantName: string;
  /** The sample pictures of each tab (the step gives the 4 components of @prb/ui). */
  samples: Readonly<Record<RulesTab, ReactNode>>;
  /** The tabs that were shown, in the order of the first show. Called 1 time. */
  onClose: (viewed: readonly RulesTab[]) => void;
}

export function RulesWindow(props: RulesWindowProps): ReactElement {
  const { lang, initialTab, applicantName, samples, onClose } = props;
  const dialogRef = useRef<HTMLDialogElement>(null);
  const tabRefs = useRef<Partial<Record<RulesTab, HTMLButtonElement | null>>>({});
  const [tab, setTab] = useState<RulesTab>(initialTab);
  // The tabs that were shown, in the order of the first show.
  const viewed = useRef<RulesTab[]>([initialTab]);
  // 1 answer only: a second close does nothing.
  const closed = useRef(false);
  const base = useId();
  const titleId = `${base}-title`;
  const tabId = (item: RulesTab): string => `${base}-tab-${item}`;
  const panelId = (item: RulesTab): string => `${base}-panel-${item}`;

  useEffect(() => {
    const dialog = dialogRef.current;
    if (dialog === null) return;
    if (!dialog.open) dialog.showModal();
    // React sets no autofocus attribute in the browser: the first focus is on the selected tab.
    tabRefs.current[initialTab]?.focus();
    return () => {
      if (dialog.open) dialog.close();
    };
    // The window opens 1 time, on its first tab.
  }, []);

  const select = (next: RulesTab, focus: boolean): void => {
    if (!viewed.current.includes(next)) viewed.current = [...viewed.current, next];
    setTab(next);
    if (focus) tabRefs.current[next]?.focus();
  };

  // The dialog closes first: the browser gives the focus back to the opener.
  const close = (): void => {
    if (closed.current) return;
    closed.current = true;
    const dialog = dialogRef.current;
    if (dialog?.open === true) dialog.close();
    onClose([...viewed.current]);
  };

  // Tab after the last element and Shift+Tab before the first one stay in the window: a native
  // modal dialog lets the focus go to the browser there (TC-R1-60-17).
  const onDialogKeyDown = (event: KeyboardEvent<HTMLDialogElement>): void => {
    if (event.key !== 'Tab') return;
    const dialog = dialogRef.current;
    if (dialog === null) return;
    const focusable = Array.from(
      dialog.querySelectorAll<HTMLElement>('button, [href], input, select, textarea, [tabindex]'),
    ).filter((element) => element.tabIndex >= 0 && element.closest('[hidden]') === null);
    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    if (first === undefined || last === undefined) return;
    const active = dialog.ownerDocument.activeElement;
    if (event.shiftKey ? active === first : active === last) {
      event.preventDefault();
      (event.shiftKey ? last : first).focus();
    }
  };

  const onTabKeyDown = (event: KeyboardEvent<HTMLButtonElement>): void => {
    const index = TABS.indexOf(tab);
    const moves: Record<string, number> = {
      ArrowRight: (index + 1) % TABS.length,
      ArrowLeft: (index - 1 + TABS.length) % TABS.length,
      Home: 0,
      End: TABS.length - 1,
    };
    const to = moves[event.key];
    const next = to === undefined ? undefined : TABS[to];
    if (next === undefined) return;
    event.preventDefault();
    select(next, true);
  };

  return (
    <dialog
      ref={dialogRef}
      className="rb-modal rb-ruleswin"
      aria-labelledby={titleId}
      onKeyDown={onDialogKeyDown}
      onCancel={(event) => {
        // Escape: the window closes through close().
        event.preventDefault();
        close();
      }}
      onClose={() => {
        // A close that did not come from the window. In StrictMode the cleanup of the first effect
        // run closes the dialog and the second run opens it again before this event runs: an
        // open dialog ignores it (lead review).
        if (dialogRef.current?.open === true) return;
        close();
      }}
    >
      <div className="rb-modal-head">
        <h2 id={titleId}>{t(lang, 'upload.rules.title')}</h2>
        <button
          type="button"
          className="rb-modal-close"
          aria-label={t(lang, 'modal.close')}
          onClick={close}
        >
          <Icon name="close" />
        </button>
      </div>
      <div className="rb-modal-body">
        <div role="tablist" className="rb-ruleswin-tabs" aria-labelledby={titleId}>
          {TABS.map((item) => (
            <button
              key={item}
              ref={(node) => {
                tabRefs.current[item] = node;
              }}
              id={tabId(item)}
              type="button"
              role="tab"
              className="rb-ruleswin-tab"
              aria-selected={item === tab}
              aria-controls={panelId(item)}
              tabIndex={item === tab ? 0 : -1}
              onClick={() => {
                select(item, false);
              }}
              onKeyDown={onTabKeyDown}
            >
              {t(lang, TAB_KEYS[item])}
            </button>
          ))}
        </div>
        {TABS.map((item) => (
          <div
            key={item}
            id={panelId(item)}
            role="tabpanel"
            className="rb-ruleswin-panel"
            aria-labelledby={tabId(item)}
            tabIndex={0}
            hidden={item !== tab}
          >
            <p>{t(lang, LEAD_KEYS[item][0])}</p>
            <div className="rb-ruleswin-samples">{samples[item]}</div>
            <p>{t(lang, LEAD_KEYS[item][1])}</p>
            {item === 'photo' ? <PhotoRules lang={lang} /> : <SignatureRules lang={lang} />}
            <p className="rb-ruleswin-name">
              {t(lang, 'upload.applicantName', { name: applicantName })}
            </p>
          </div>
        ))}
      </div>
    </dialog>
  );
}
