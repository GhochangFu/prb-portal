'use client';
// The upload step of the application page (R1-15, ux §5.2, Application-form.md step 4): 1 field
// for each required file of the draft, in the order of the view. "Save and continue" checks that
// each file is there: a missing file gives the error summary with a link to its field, and the
// field shows the error too (Application-form.md). With each
// file there, the step shows the notice upload.stepDone and stays (planner decision P17: R1-16
// adds the next step). The uploads of the page run one after the other (useUploadQueue).
import type { DraftView } from '@prb/application/form';
import { ErrorSummary, FormSection, Notice, t, type Lang } from '@prb/ui';
import { useCallback, useState, type ReactElement, type SyntheticEvent } from 'react';
import { flushSync } from 'react-dom';
import { useDocumentTitle } from '../../account/useDocumentTitle';
import { useAnnounce, useSettleOnMount } from '../ApplyLive';
import { fieldIdOf } from './slot';
import { UploadField } from './UploadField';
import { useUploadQueue } from './useUpload';

export function UploadStep({ lang, view }: { lang: Lang; view: DraftView }): ReactElement {
  const { queue, versionOf, setVersion } = useUploadQueue(view.version);
  const announce = useAnnounce();
  // The slots that this page checked (the view of the server can come later).
  const [checked, setChecked] = useState<readonly string[]>([]);
  const [errors, setErrors] = useState<readonly { field: string; message: string }[]>([]);
  const [complete, setComplete] = useState(false);
  const title = t(lang, 'upload.stepTitle');
  useDocumentTitle([title, view.names[lang]], errors.length > 0, lang);
  // A save of the last section comes here: the focus goes to the heading.
  useSettleOnMount();

  // The error summary is the result of the last "Save and continue": an upload does not change
  // it, because a change of its count gives it the focus (the user is in a field). The field of
  // a checked slot shows no error.
  const onChecked = useCallback((slot: string) => {
    setChecked((before) => (before.includes(slot) ? before : [...before, slot]));
  }, []);

  const onSubmit = (event: SyntheticEvent<HTMLFormElement>): void => {
    event.preventDefault();
    // The old errors go first, so the error summary mounts again and takes the focus.
    flushSync(() => {
      setErrors([]);
      setComplete(false);
    });
    const missing = view.files.filter(
      (file) => file.state !== 'checked' && !checked.includes(file.slot),
    );
    if (missing.length > 0) {
      setErrors(
        missing.map((file) => ({
          field: fieldIdOf(file.slot),
          message: t(lang, 'upload.missing', { title: file.label[lang] }),
        })),
      );
      return;
    }
    setComplete(true);
    announce(t(lang, 'upload.stepDone'));
  };

  return (
    <form id="rb-apply-form" tabIndex={-1} method="post" noValidate onSubmit={onSubmit}>
      {complete ? <Notice tone="success">{t(lang, 'upload.stepDone')}</Notice> : null}
      <ErrorSummary lang={lang} errors={errors} />
      <FormSection
        lang={lang}
        id="rb-apply-section"
        title={title}
        primaryLabel={t(lang, 'apply.saveContinue')}
      >
        <div className="rb-uploads">
          {view.files.map((file) => (
            <UploadField
              key={file.slot}
              lang={lang}
              driveCode={view.driveCode}
              file={file}
              missing={
                checked.includes(file.slot)
                  ? undefined
                  : errors.find((error) => error.field === fieldIdOf(file.slot))?.message
              }
              queue={queue}
              versionOf={versionOf}
              setVersion={setVersion}
              onChecked={onChecked}
            />
          ))}
        </div>
      </FormSection>
    </form>
  );
}
