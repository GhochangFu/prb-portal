'use client';

// The upload zone for the photograph, the signature and the certificates (design system
// FileUpload). The host owns the state and the upload. The progress is a native `progress`
// element: a bar with an inline width breaks the Content-Security-Policy (ux §12).
import { useId, type ChangeEvent, type ReactElement, type ReactNode } from 'react';
import { Icon, type IconName } from '../primitives/Icon.js';
import { formatFileSize, formatNumber } from '../text/format.js';
import { t, type Lang, type MessageKey } from '../text/i18n.js';
import { KeepUnits } from './KeepUnits.js';
import { describedBy, ErrorMessage } from './parts.js';

export type FileUploadKind = 'photo' | 'signature' | 'document';
export type FileUploadState = 'empty' | 'dragover' | 'uploading' | 'done' | 'error';

export interface FileUploadProps {
  kind: FileUploadKind;
  /** "Photograph", "Signature", "OBC-A certificate". */
  title: string;
  lang?: Lang | undefined;
  /** The rules of the advertisement: format, size, dimensions, background. */
  spec?: readonly string[] | undefined;
  accept: string;
  required?: boolean | undefined;
  name?: string | undefined;
  state: FileUploadState;
  file?: { name: string; size: number } | undefined;
  /** 0 to 100. Another value throws `RangeError`. */
  progress?: number | undefined;
  error?: string | undefined;
  onChoose?: ((file: File) => void) | undefined;
  onRemove?: (() => void) | undefined;
  /** `false` shows no Remove button in the state done. The default is `true`. */
  removable?: boolean | undefined;
  /** Shows the button Try again in the state error. */
  onRetry?: (() => void) | undefined;
  /**
   * A picture or other node in place of the icon of the kind. The thumb is aria-hidden: the host
   * announces the file (the text of the state done does).
   */
  preview?: ReactNode;
  /** The text of the chooser in the state done. The default is `t(lang, 'upload.replace')`. */
  replaceLabel?: string | undefined;
  /**
   * `true`: the host shows the title and the rules. The title stays for the screen reader only
   * (class `rb-sr`, no `*`), and there is no list of rules.
   */
  headless?: boolean | undefined;
  /** More ids for `aria-describedby` of the chooser, after the ids of the zone. */
  describedBy?: string | undefined;
  /** The size text of the file (R1-60: the unit of the chips of the host). Default formatFileSize. */
  formatSize?: ((bytes: number) => string) | undefined;
}

const CHOOSE: Readonly<Record<FileUploadKind, MessageKey>> = {
  photo: 'upload.choosePhoto',
  signature: 'upload.chooseSignature',
  document: 'upload.chooseFile',
};

const THUMB: Readonly<Record<FileUploadKind, IconName>> = {
  photo: 'user',
  signature: 'pen',
  document: 'file',
};

export function FileUpload(props: FileUploadProps): ReactElement {
  const { kind, title, lang = 'en', spec, accept, required = false, name, state, file } = props;
  const { progress, error, onChoose, onRemove, removable = true, onRetry, preview } = props;
  const { replaceLabel, headless = false, describedBy: moreIds } = props;
  const id = useId();
  if (progress !== undefined && !(progress >= 0 && progress <= 100)) {
    throw new RangeError('progress must be 0 to 100');
  }
  const titleId = `${id}-title`;
  // The rules of the slot are a part of the description of the chooser (Accessibility.md).
  const specId = headless || spec === undefined || spec.length === 0 ? undefined : `${id}-spec`;
  const errorId = state === 'error' && error !== undefined ? `${id}-error` : undefined;
  const size =
    file === undefined
      ? ''
      : props.formatSize === undefined
        ? formatFileSize(file.size, lang)
        : props.formatSize(file.size);

  function choose(event: ChangeEvent<HTMLInputElement>): void {
    const chosen = event.currentTarget.files?.[0];
    if (chosen !== undefined) onChoose?.(chosen);
  }

  const chooser = (label: string, needed: boolean): ReactElement => (
    <label className="rb-btn rb-btn-secondary rb-btn-sm">
      <Icon name="upload" />
      {label}
      <input
        type="file"
        accept={accept}
        className="rb-sr"
        name={name}
        required={needed}
        aria-invalid={errorId === undefined ? undefined : 'true'}
        aria-describedby={describedBy(titleId, specId, errorId, moreIds)}
        onChange={choose}
      />
    </label>
  );

  const line = file === undefined ? '' : t(lang, 'upload.fileLine', { name: file.name, size });
  let status: ReactElement | null = null;
  let actions: ReactElement | null = null;
  if (state === 'uploading') {
    const percent = Math.round(progress ?? 0);
    status = (
      <>
        {file === undefined ? null : (
          <p className="rb-upload-file">
            {t(lang, 'upload.uploading', {
              name: file.name,
              size,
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
  } else if (state === 'done') {
    status =
      file === undefined ? null : (
        <p className="rb-upload-file">
          <Icon name="check" />
          <span>{headless ? <KeepUnits text={line} /> : line}</span>
        </p>
      );
    actions = (
      <div className="rb-actions">
        {chooser(replaceLabel ?? t(lang, 'upload.replace'), false)}
        {removable ? (
          <button type="button" className="rb-btn rb-btn-tertiary rb-btn-sm" onClick={onRemove}>
            {t(lang, 'upload.remove')}
          </button>
        ) : null}
      </div>
    );
  } else {
    actions = (
      <div className="rb-actions">
        {chooser(t(lang, CHOOSE[kind]), required)}
        {state === 'error' && onRetry !== undefined ? (
          // The name has the title: a page with 2 fields in error has 2 different buttons.
          <button
            type="button"
            className="rb-btn rb-btn-tertiary rb-btn-sm"
            aria-label={t(lang, 'upload.tryAgainNamed', { title })}
            onClick={onRetry}
          >
            {t(lang, 'upload.tryAgain')}
          </button>
        ) : null}
      </div>
    );
  }

  return (
    <div className="rb-upload" data-state={state}>
      <div
        className={
          kind === 'signature' ? 'rb-upload-thumb rb-upload-thumb-sign' : 'rb-upload-thumb'
        }
        aria-hidden="true"
      >
        {preview ?? <Icon name={THUMB[kind]} />}
      </div>
      <div className="rb-upload-body">
        <p className={headless ? 'rb-upload-title rb-sr' : 'rb-upload-title'} id={titleId}>
          {title}
          {required && !headless ? (
            <span className="rb-req" aria-hidden="true">
              *
            </span>
          ) : null}
        </p>
        {errorId === undefined ? null : (
          <ErrorMessage id={errorId}>
            {headless ? (
              <span>
                <KeepUnits text={error ?? ''} />
              </span>
            ) : (
              (error ?? '')
            )}
          </ErrorMessage>
        )}
        {status}
        {specId === undefined || spec === undefined ? null : (
          <ul className="rb-upload-spec" id={specId}>
            {spec.map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
        )}
        {actions}
      </div>
    </div>
  );
}
