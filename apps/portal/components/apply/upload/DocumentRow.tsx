'use client';
// 1 row of the document table (R1-60, revamp §8.6, planner decision P16): the label, the "Needed
// because" text, the file rules, the status and the action. A needed row of an open draft has its
// own chooser with useUpload (no FileUpload): "Choose file", the progress, the error with "Try
// again", and for an uploaded file "Download" and then "Replace" (a new file replaces the old one,
// R1-15 L7). A row that is not needed shows "Not needed" and has no action. The browser file name
// stays in the state of the row (P18): it is not sent and not logged.
import type { DraftDocument, DraftFile, FormModel } from '@prb/application/form';
import { formatNumber, Icon, KeepUnits, t, type Lang } from '@prb/ui';
import {
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  type ChangeEvent,
  type FocusEvent,
  type ReactElement,
  type ReactNode,
} from 'react';
import { captionIdOf, noteIdOf } from './DetailsRow';
import { DocumentPreview } from '../files/DocumentPreview';
import { DownloadButton } from './DownloadButton';
import { EarlierButtons, EarlierText } from './EarlierDocument';
import { shownFileName } from './file-name';
import { fileRulesText } from './file-rules';
import { fileSizeText } from './messages';
import { neededBecauseOf } from './needed-because';
import { fieldIdOf } from './slot';
import { checkDocumentSource } from './source';
import type { EarlierControl } from './useEarlierDocuments';
import { useUpload, type UploadCalls, type UploadQueue } from './useUpload';

export interface DocumentRowProps {
  lang: Lang;
  driveCode: string;
  /** The last date of the drive: the text of the notice after a refusal drive_not_open. */
  closesAt: string;
  /** true: the candidate can change some answers after the submit (R1-97). */
  editLater: boolean;
  form: FormModel;
  document: DraftDocument;
  /** The file of `view.files` with the slot of the document, if there is one. */
  file: DraftFile | undefined;
  /** false: no chooser (the read-only view); Download stays. */
  editable: boolean;
  /** The error of "Save and continue" for a missing file. */
  missing?: string | undefined;
  queue: UploadQueue;
  versionOf: () => number;
  setVersion: (next: number) => void;
  onChecked: (slot: string) => void;
  onError?: ((slot: string, message: string | undefined) => void) | undefined;
  /** true from the start of an upload to its end, or until the row goes (R1-85). */
  onBusy?: ((slot: string, busy: boolean) => void) | undefined;
  /** true: no file can be chosen now (R1-85). */
  locked?: boolean | undefined;
  onDownloadFailed: () => void;
  /** false: no Download (the edit page before the save, R1-85). The default is true. */
  download?: boolean | undefined;
  /** The API calls of the edit window (R1-85). The default is the calls of the draft. */
  calls?: UploadCalls | undefined;
  /** R1-172: the documents of an earlier application (only the upload step). */
  earlier?: EarlierControl | undefined;
}

/** The file of a document with no file in the view: missing, with the limits of the document. */
function missingFileOf(document: DraftDocument): DraftFile {
  return {
    slot: document.slot,
    label: document.label,
    required: true,
    state: 'missing',
    sizeBytes: null,
    contentType: null,
    checkedAt: null,
    limits: document.limits,
  };
}

function Cells(props: {
  lang: Lang;
  form: FormModel;
  document: DraftDocument;
  headId: string;
  rulesId: string;
  /** R1-174: the row can take a PDF, so the rule of the password shows. */
  takesPdf?: boolean;
  status: ReactNode;
  action: ReactNode;
  /** A needed document with no file: the row has the dashed box (R1-96). */
  isMissing: boolean;
  /** R1-172: the row offers a document of an earlier application. */
  hasEarlier?: boolean;
}): ReactElement {
  const { lang, form, document, headId, rulesId, status, action, isMissing } = props;
  return (
    <tr
      data-state={isMissing ? 'missing' : undefined}
      data-earlier={props.hasEarlier === true ? '' : undefined}
    >
      <th scope="row" id={headId}>
        {document.label[lang]}
      </th>
      <td data-label={t(lang, 'upload.docs.colNeeded')}>
        {neededBecauseOf(document.requiredIf, form, lang)}
      </td>
      <td data-label={t(lang, 'upload.docs.colRules')} id={rulesId}>
        <span>
          <KeepUnits text={fileRulesText(document.limits, lang)} />
        </span>
        {props.takesPdf === true ? <span>{`, ${t(lang, 'upload.rules.noPassword')}`}</span> : null}
      </td>
      <td data-label={t(lang, 'upload.docs.colStatus')}>{status}</td>
      <td data-label={t(lang, 'upload.docs.colAction')}>{action}</td>
    </tr>
  );
}

function uploadedStatus(
  lang: Lang,
  name: string,
  size: number,
  preview: ReactElement | null,
): ReactElement {
  return (
    <>
      {preview}
      <p className="rb-upload-file">
        <Icon name="check" />
        <span>
          <KeepUnits text={t(lang, 'upload.fileLine', { name, size: fileSizeText(size, lang) })} />
        </span>
      </p>
      <p className="rb-docstate">{t(lang, 'upload.docs.uploaded')}</p>
    </>
  );
}

/** A row with no chooser: not needed, or the read-only view. */
function StaticRow(props: DocumentRowProps): ReactElement {
  const { lang, driveCode, form, document, file, onDownloadFailed } = props;
  const id = useId();
  const title = document.label[lang];
  let status: ReactNode = t(lang, 'upload.docs.notNeeded');
  let action: ReactNode = null;
  if (document.needed) {
    if (file?.state === 'checked' && file.sizeBytes !== null) {
      const name = shownFileName(title, file.contentType);
      status = uploadedStatus(
        lang,
        name,
        file.sizeBytes,
        <DocumentPreview
          lang={lang}
          driveCode={driveCode}
          slot={document.slot}
          title={title}
          fileName={name}
          checkedAt={file.checkedAt}
          maxBytes={document.limits.maxBytes}
        />,
      );
      action = (
        <DownloadButton
          lang={lang}
          driveCode={driveCode}
          slot={document.slot}
          title={title}
          onFailed={onDownloadFailed}
        />
      );
    } else {
      status = t(lang, 'upload.docs.notUploaded');
    }
  }
  return (
    <Cells
      lang={lang}
      form={form}
      document={document}
      headId={`${id}-head`}
      rulesId={`${id}-rules`}
      status={status}
      action={action}
      isMissing={document.needed && file?.state !== 'checked'}
    />
  );
}

/** A needed row of an open draft: the chooser and the upload. */
function UploadRow(props: DocumentRowProps): ReactElement {
  const {
    lang,
    driveCode,
    closesAt,
    editLater,
    form,
    document,
    missing,
    queue,
    versionOf,
    setVersion,
  } = props;
  const { onChecked, onError, onBusy, onDownloadFailed, download = true, calls } = props;
  const { earlier } = props;
  // A copy runs: a new file waits, because the row starts again after the copy.
  const locked = props.locked === true || earlier?.isBusy(document.slot) === true;
  const file = props.file ?? missingFileOf(document);
  const title = document.label[lang];
  const id = useId();
  const headId = `${id}-head`;
  const rulesId = `${id}-rules`;
  const errorId = `${id}-error`;
  const upload = useUpload({
    lang,
    driveCode,
    closesAt,
    editLater,
    file,
    title,
    savedName: shownFileName(title, file.contentType),
    queue,
    versionOf,
    setVersion,
    onChecked,
    calls,
  });
  const box = useRef<HTMLDivElement>(null);
  // The box keeps the focus during the upload; the chooser takes it again at the end.
  const refocus = useRef(false);

  const shownError = upload.state === 'error' ? upload.error : undefined;
  useEffect(() => {
    onError?.(document.slot, shownError);
  }, [onError, document.slot, shownError]);

  // A layout effect: the page knows of the upload in the same commit that shows it.
  const busy = upload.state === 'uploading';
  useLayoutEffect(() => {
    if (!busy) return;
    onBusy?.(document.slot, true);
    return () => {
      onBusy?.(document.slot, false);
    };
  }, [onBusy, document.slot, busy]);

  const chooserInput = (): HTMLInputElement | null =>
    box.current?.querySelector<HTMLInputElement>('input[type="file"]') ?? null;

  useEffect(() => {
    const focused = window.document.activeElement;
    const here =
      focused === null ||
      focused === window.document.body ||
      box.current?.contains(focused) === true;
    if (upload.state === 'uploading') {
      if (!here) return;
      refocus.current = true;
      if (focused !== box.current) box.current?.focus();
      return;
    }
    if (!refocus.current) return;
    refocus.current = false;
    if (here) chooserInput()?.focus();
  }, [upload.state]);

  const onChange = (event: ChangeEvent<HTMLInputElement>): void => {
    const input = event.currentTarget;
    const chosen = input.files?.[0];
    // The same file can be chosen again.
    input.value = '';
    // The file window can be open since before the lock.
    if (chosen === undefined || locked) return;
    const code = checkDocumentSource(file.limits, { type: chosen.type, sizeBytes: chosen.size });
    if (code === null) upload.send(chosen, chosen.type, chosen.name);
    else upload.refuse(code, chosen.size);
  };

  // A link of the error summary puts the focus on the box: the chooser takes it.
  const onFocus = (event: FocusEvent<HTMLDivElement>): void => {
    if (event.target === event.currentTarget && upload.state !== 'uploading') {
      chooserInput()?.focus();
    }
  };

  const missingNow = missing !== undefined && upload.state === 'empty';
  const error = missingNow ? missing : shownError;
  const uploaded =
    upload.state === 'done' || (upload.state === 'empty' && file.state === 'checked');

  const chooser = (label: string, hidden?: string): ReactElement => (
    <label className="rb-btn rb-btn-secondary rb-btn-sm">
      <Icon name="upload" />
      {label}
      {hidden === undefined ? null : (
        <>
          {' '}
          <span className="rb-sr">{hidden}</span>
        </>
      )}
      <input
        type="file"
        className="rb-sr"
        accept={file.limits.contentTypes.join(',')}
        name={document.slot}
        disabled={locked}
        aria-invalid={error === undefined ? undefined : 'true'}
        aria-describedby={[
          headId,
          rulesId,
          ...(document.caption === undefined ? [] : [captionIdOf(document.slot)]),
          ...(document.note === undefined ? [] : [noteIdOf(document.slot)]),
          ...(error === undefined ? [] : [errorId]),
        ].join(' ')}
        onChange={onChange}
      />
    </label>
  );

  const offer =
    uploaded || upload.state === 'uploading' ? undefined : earlier?.offerOf(document.slot);
  const earlierText =
    offer === undefined ? null : (
      <EarlierText lang={lang} form={form} document={document} offer={offer} />
    );
  const earlierButtons =
    offer === undefined || earlier === undefined ? null : (
      <EarlierButtons
        lang={lang}
        driveCode={driveCode}
        document={document}
        offer={offer}
        control={earlier}
      />
    );
  const earlierMessage = earlier?.messageOf(document.slot);
  const chooseText = t(
    lang,
    offer === undefined ? 'upload.chooseFile' : 'upload.earlier.uploadNew',
  );

  let status: ReactNode;
  let action: ReactNode = null;
  if (upload.state === 'uploading') {
    const percent = Math.round(upload.progress);
    status = (
      <>
        {upload.file === undefined ? null : (
          <p className="rb-upload-file">
            {t(lang, 'upload.uploading', {
              name: upload.file.name,
              size: fileSizeText(upload.file.size, lang),
              percent: formatNumber(percent, lang),
            })}
          </p>
        )}
        <progress
          className="rb-upload-progress"
          max={100}
          value={percent}
          aria-label={t(lang, 'upload.progressLabel', { title })}
        >
          {formatNumber(percent, lang)}%
        </progress>
      </>
    );
  } else if (error !== undefined) {
    status = (
      <>
        <p className="rb-error-msg" id={errorId}>
          <Icon name="alert" />
          <span>
            <KeepUnits text={error} />
          </span>
        </p>
        {earlierText}
      </>
    );
    action = (
      <>
        {earlierButtons}
        {chooser(chooseText)}
        {upload.state === 'error' && upload.canRetry ? (
          <button
            type="button"
            className="rb-btn rb-btn-tertiary rb-btn-sm"
            aria-label={t(lang, 'upload.tryAgainNamed', { title })}
            disabled={locked}
            onClick={upload.retry}
          >
            {t(lang, 'upload.tryAgain')}
          </button>
        ) : null}
      </>
    );
  } else if (uploaded) {
    const name = upload.file?.name ?? shownFileName(title, file.contentType);
    // The edit window has no read route for a file that is not saved yet: only the file of the
    // browser has a preview there.
    const preview =
      download || upload.blob !== undefined ? (
        <DocumentPreview
          lang={lang}
          driveCode={driveCode}
          slot={document.slot}
          title={title}
          fileName={name}
          checkedAt={file.checkedAt}
          maxBytes={document.limits.maxBytes}
          local={upload.blob}
        />
      ) : null;
    status = uploadedStatus(lang, name, upload.file?.size ?? file.sizeBytes ?? 0, preview);
    action = (
      <>
        {download ? (
          <DownloadButton
            lang={lang}
            driveCode={driveCode}
            slot={document.slot}
            title={title}
            onFailed={onDownloadFailed}
          />
        ) : null}
        {chooser(t(lang, 'upload.replace'), title)}
      </>
    );
  } else {
    status =
      earlierText === null && earlierMessage === undefined ? (
        t(lang, 'upload.docs.notUploaded')
      ) : (
        <>
          <p>{t(lang, 'upload.docs.notUploaded')}</p>
          {earlierText}
        </>
      );
    action = (
      <>
        {earlierButtons}
        {chooser(chooseText)}
      </>
    );
  }

  return (
    <Cells
      lang={lang}
      form={form}
      document={document}
      headId={headId}
      rulesId={rulesId}
      status={
        earlierMessage === undefined || uploaded || upload.state === 'uploading' ? (
          status
        ) : (
          <>
            {status}
            <p className="rb-error-msg">
              <Icon name="alert" />
              <span>{earlierMessage}</span>
            </p>
          </>
        )
      }
      hasEarlier={offer !== undefined}
      takesPdf={document.limits.contentTypes.includes('application/pdf')}
      action={
        <div
          id={fieldIdOf(document.slot)}
          ref={box}
          tabIndex={-1}
          className="rb-actions"
          onFocus={onFocus}
        >
          {action}
        </div>
      }
      isMissing={!uploaded && upload.state === 'empty'}
    />
  );
}

/** A row of the document table: a needed row of an open draft can upload. */
export function DocumentRow(props: DocumentRowProps): ReactElement {
  return props.editable && props.document.needed ? (
    <UploadRow {...props} />
  ) : (
    <StaticRow {...props} />
  );
}
