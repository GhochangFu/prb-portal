'use client';
// The box of a document of an earlier application in a row of the document table (R1-172): the
// number of the application with the details, "View" and "Use the earlier one". The chooser of the
// row stays beside it ("Upload a new one"). "View" opens the larger view of R1-153; the file is not
// in the file memory of the page, because it is not a file of this draft.
import { detailColumnsOf, type DraftDocument, type FormModel } from '@prb/application/form';
import { Icon, t, type Lang } from '@prb/ui';
import { useEffect, useLayoutEffect, useRef, useState, type ReactElement } from 'react';
import { flushSync } from 'react-dom';
import { loadEarlierLink, type EarlierOffer } from '../../../lib/candidate-api.client';
import { displayValue } from '../display';
import { FileWindow } from '../files/FileWindow';
import { fetchLink } from '../files/load';
import type { LoadedFile } from '../files/memory';
import { shownFileName } from './file-name';
import { digits } from './messages';
import { fieldIdOf } from './slot';
import type { EarlierControl } from './useEarlierDocuments';

/** "No. 1234 | 12-05-2026 | Test Office", or '' for a document with no details. */
export function earlierDetailsText(
  lang: Lang,
  form: FormModel,
  document: DraftDocument,
  details: Readonly<Record<string, unknown>>,
): string {
  const fields = (document.details ?? []).flatMap(
    (id) => form.fields.find((field) => field.id === id) ?? [],
  );
  const { number, date, authority } = detailColumnsOf(fields);
  const textOf = (field: (typeof fields)[number] | undefined): string =>
    field === undefined ? '' : displayValue(field, details[field.id], lang);
  const no = textOf(number);
  const day = date === undefined ? undefined : details[date.id];
  return [
    no === '' ? '' : t(lang, 'upload.earlier.number', { number: no }),
    typeof day === 'string' ? digits(day.split('-').reverse().join('-'), lang) : '',
    textOf(authority),
  ]
    .filter((part) => part !== '')
    .join(' | ');
}

/** The text of the box, in the status cell. */
export function EarlierText({
  lang,
  form,
  document,
  offer,
}: {
  lang: Lang;
  form: FormModel;
  document: DraftDocument;
  offer: EarlierOffer;
}): ReactElement {
  const details = earlierDetailsText(lang, form, document, offer.details);
  return (
    <div className="rb-earlier">
      <p>{t(lang, 'upload.earlier.line', { applicationNo: offer.applicationNo })}</p>
      {details === '' ? null : <p className="rb-earlier-details">{details}</p>}
    </div>
  );
}

/** The 2 buttons of the box, in the action cell. */
export function EarlierButtons({
  lang,
  driveCode,
  document,
  offer,
  control,
}: {
  lang: Lang;
  driveCode: string;
  document: DraftDocument;
  offer: EarlierOffer;
  control: EarlierControl;
}): ReactElement {
  const { slot } = document;
  const title = document.label[lang];
  const busy = control.isBusy(slot);
  const [open, setOpen] = useState(false);
  const [file, setFile] = useState<LoadedFile | undefined>(undefined);
  // A number for each load: an answer after the close, or of an older load, is not used.
  const round = useRef(0);
  useEffect(
    () => () => {
      round.current += 1;
    },
    [],
  );

  // The box can go away with the focus in it (a new view of the server, or a load with no offer):
  // the row keeps the focus. A layout effect ends before its buttons leave the page.
  const copyRef = useRef<HTMLButtonElement>(null);
  const viewRef = useRef<HTMLButtonElement>(null);
  useLayoutEffect(() => {
    const buttons = [viewRef.current, copyRef.current];
    return () => {
      const active = window.document.activeElement;
      if (buttons.some((button) => button !== null && button === active)) {
        window.document.getElementById(fieldIdOf(slot))?.focus();
      }
    };
  }, [slot]);

  const load = async (): Promise<void> => {
    round.current += 1;
    const mine = round.current;
    setFile(undefined);
    const link = await loadEarlierLink(driveCode, slot);
    if (mine !== round.current) return;
    if (link === undefined) {
      setFile({ status: 'failed' });
      return;
    }
    if (link === 'gone' || link.applicationNo !== offer.applicationNo) {
      // The window closes first: the focus goes back to the button.
      flushSync(() => {
        setOpen(false);
      });
      if (link === 'gone') control.onGone(slot);
      else control.onChanged(slot);
      return;
    }
    const next = await fetchLink(link.url, document.limits.maxBytes);
    if (mine === round.current) setFile(next);
  };

  return (
    <>
      <button
        ref={viewRef}
        type="button"
        className="rb-btn rb-btn-tertiary rb-btn-sm"
        aria-disabled={busy}
        onClick={() => {
          if (busy) return;
          setOpen(true);
          void load();
        }}
      >
        {t(lang, 'upload.earlier.view')} <span className="rb-sr">{title}</span>
      </button>
      <button
        ref={copyRef}
        type="button"
        className="rb-btn rb-btn-secondary rb-btn-sm"
        aria-disabled={busy}
        onClick={() => {
          control.use(document);
        }}
      >
        <Icon name="check" />
        {t(lang, 'upload.earlier.use')} <span className="rb-sr">{title}</span>
      </button>
      {open ? (
        <FileWindow
          lang={lang}
          title={title}
          fileName={shownFileName(title, offer.contentType)}
          file={file}
          onRetry={() => {
            void load();
          }}
          onClose={() => {
            round.current += 1;
            setOpen(false);
          }}
        />
      ) : null}
    </>
  );
}
