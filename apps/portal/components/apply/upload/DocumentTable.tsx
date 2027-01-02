'use client';
// The document table of the upload step (R1-60, revamp §8.6, W9, W10): each document of the drive,
// in the order of the drive file, with the "Needed because" text, the file rules, the status and
// the action. A document that is not needed now shows "Not needed" with the reason. A failed
// "Download" shows 1 notice above the table. The photo and the signature are not rows.
import type { DraftView } from '@prb/application/form';
import { Notice, t, type Lang } from '@prb/ui';
import { Fragment, useCallback, useState, type ReactElement } from 'react';
import { DetailsRow, type DetailInputs } from './DetailsRow';
import { DocumentRow } from './DocumentRow';
import type { EarlierControl } from './useEarlierDocuments';
import { useUploadQueue, type UploadCalls, type UploadQueue } from './useUpload';

export interface DocumentTableProps {
  lang: Lang;
  view: DraftView;
  /** false: the read-only view (no chooser; Download stays). */
  editable: boolean;
  /** The error of "Save and continue" of a slot. */
  missingOf?: ((slot: string) => string | undefined) | undefined;
  queue?: UploadQueue | undefined;
  versionOf?: (() => number) | undefined;
  setVersion?: ((next: number) => void) | undefined;
  onChecked?: ((slot: string) => void) | undefined;
  onError?: ((slot: string, message: string | undefined) => void) | undefined;
  /** true from the start of an upload of a slot to its end, or until its row goes. */
  onBusy?: ((slot: string, busy: boolean) => void) | undefined;
  /** true: no file can be chosen now (the edit page during a save, R1-85). */
  locked?: boolean | undefined;
  /** false: no Download for an uploaded file (the edit page before the save, R1-85). */
  download?: boolean | undefined;
  /** The details as inputs (R1-153). undefined: as text. */
  details?: DetailInputs | undefined;
  /** The API calls of the edit window (R1-85). */
  calls?: UploadCalls | undefined;
  /** R1-172: the documents of an earlier application (only the upload step). */
  earlier?: EarlierControl | undefined;
}

const NO_CHECK = (): void => undefined;

/** null when view.documents is []. */
export function DocumentTable(props: DocumentTableProps): ReactElement | null {
  const { lang, view, editable, missingOf, onChecked, onError } = props;
  // A table with no queue of the step has its own (1 upload at a time in the table).
  const own = useUploadQueue(view.version);
  const queue = props.queue ?? own.queue;
  const versionOf = props.versionOf ?? own.versionOf;
  const setVersion = props.setVersion ?? own.setVersion;
  // The count of failed downloads: each failure mounts the notice again, so it is announced again.
  const [failures, setFailures] = useState(0);
  const onDownloadFailed = useCallback(() => {
    setFailures((count) => count + 1);
  }, []);

  if (view.documents.length === 0) return null;
  const heads = [
    t(lang, 'upload.docs.colDocument'),
    t(lang, 'upload.docs.colNeeded'),
    t(lang, 'upload.docs.colRules'),
    t(lang, 'upload.docs.colStatus'),
    t(lang, 'upload.docs.colAction'),
  ];
  return (
    <>
      {failures === 0 ? null : (
        <Notice key={failures} tone="danger" announce>
          {t(lang, 'upload.docs.downloadFailed')}
        </Notice>
      )}
      <div className="rb-doctable-wrap">
        <table className="rb-doctable">
          <caption>{t(lang, 'upload.docs.caption')}</caption>
          <thead>
            <tr>
              {heads.map((head) => (
                <th key={head} scope="col">
                  {head}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {view.documents.map((document) => (
              <Fragment key={document.slot}>
                <DocumentRow
                  // After a copy the row starts again: an old upload error goes away.
                  key={props.details?.copies?.get(document.slot) ?? 0}
                  lang={lang}
                  driveCode={view.driveCode}
                  closesAt={view.closesAt}
                  editLater={view.editWindow !== null}
                  form={view.form}
                  document={document}
                  file={view.files.find((file) => file.slot === document.slot)}
                  editable={editable}
                  missing={missingOf?.(document.slot)}
                  queue={queue}
                  versionOf={versionOf}
                  setVersion={setVersion}
                  onChecked={onChecked ?? NO_CHECK}
                  onError={onError}
                  onBusy={props.onBusy}
                  locked={props.locked}
                  onDownloadFailed={onDownloadFailed}
                  download={props.download}
                  calls={props.calls}
                  earlier={props.earlier}
                />
                <DetailsRow
                  lang={lang}
                  view={view}
                  document={document}
                  editable={editable}
                  inputs={props.details}
                />
              </Fragment>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}
