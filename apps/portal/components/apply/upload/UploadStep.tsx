'use client';
// The upload step of the application page (R1-15, ux §5.2, Application-form.md step 4): 1 field
// for each required file of the draft, in the order of the view. "Save and continue" checks that
// each file is there: a missing file gives the error summary with a link to its field, and the
// field shows the error too (Application-form.md). With each
// file there, the page goes to the preview step (R1-16) and the live region reads upload.stepDone.
// The uploads of the page run one after the other (useUploadQueue). R1-59
// W6: the link of a field in the summary has the error that the field shows now (UploadField
// onError); a field with no error now keeps its "Add: <title>" text.
import type { DraftView } from '@prb/application/form';
import { ErrorSummary, FormSection, formatNumber, t, type Lang } from '@prb/ui';
import { useRouter } from 'next/navigation';
import { useCallback, useState, type ReactElement, type SyntheticEvent } from 'react';
import { flushSync } from 'react-dom';
import { useDocumentTitle } from '../../account/useDocumentTitle';
import { PREVIEW_STEP, sectionHref } from '../../../lib/drive-paths';
import { requestSettle, useSettleOnMount } from '../ApplyLive';
import { fieldIdOf } from './slot';
import { UploadField } from './UploadField';
import { useUploadQueue } from './useUpload';

export function UploadStep({
  lang,
  view,
  step,
  total,
}: {
  lang: Lang;
  view: DraftView;
  /** With both, the head shows "Step n of N" (the `lead` of FormSection). */
  step?: number | undefined;
  total?: number | undefined;
}): ReactElement {
  const { queue, versionOf, setVersion } = useUploadQueue(view.version);
  const router = useRouter();
  // The slots that this page checked (the view of the server can come later).
  const [checked, setChecked] = useState<readonly string[]>([]);
  const [errors, setErrors] = useState<readonly { field: string; slot: string; message: string }[]>(
    [],
  );
  // The error that each field shows now (W6): the link of the field in the summary has it.
  const [current, setCurrent] = useState<ReadonlyMap<string, string>>(() => new Map());
  const title = t(lang, 'upload.stepTitle');
  useDocumentTitle([title, view.names[lang]], errors.length > 0, lang);
  // A save of the last section comes here: the focus goes to the heading.
  useSettleOnMount();

  // The links of the error summary are the result of the last "Save and continue": an upload does
  // not change their count, because a change of the count gives the summary the focus (the user is
  // in a field). Only the message of a link follows its field (W6). The field of
  // a checked slot shows no error.
  const onChecked = useCallback((slot: string) => {
    setChecked((before) => (before.includes(slot) ? before : [...before, slot]));
  }, []);

  const onError = useCallback((slot: string, message: string | undefined) => {
    setCurrent((before) => {
      if (before.get(slot) === message) return before;
      const next = new Map(before);
      if (message === undefined) next.delete(slot);
      else next.set(slot, message);
      return next;
    });
  }, []);

  const onSubmit = (event: SyntheticEvent<HTMLFormElement>): void => {
    event.preventDefault();
    // The old errors go first, so the error summary mounts again and takes the focus.
    flushSync(() => {
      setErrors([]);
    });
    const missing = view.files.filter(
      (file) => file.state !== 'checked' && !checked.includes(file.slot),
    );
    if (missing.length > 0) {
      setErrors(
        missing.map((file) => ({
          field: fieldIdOf(file.slot),
          slot: file.slot,
          message: t(lang, 'upload.missing', { title: file.label[lang] }),
        })),
      );
      return;
    }
    requestSettle(t(lang, 'upload.stepDone'));
    router.push(sectionHref(view.driveCode, PREVIEW_STEP, lang));
    router.refresh();
  };

  return (
    <form id="rb-apply-form" tabIndex={-1} method="post" noValidate onSubmit={onSubmit}>
      <ErrorSummary
        lang={lang}
        errors={errors.map((error) => ({
          field: error.field,
          message: current.get(error.slot) ?? error.message,
        }))}
      />
      <FormSection
        lang={lang}
        id="rb-apply-section"
        title={title}
        lead={
          step === undefined || total === undefined
            ? undefined
            : t(lang, 'frame.stepOf', {
                n: formatNumber(step, lang),
                total: formatNumber(total, lang),
              })
        }
        primaryLabel={t(lang, 'apply.saveContinue')}
      >
        <div className="rb-uploads">
          {view.files.map((file) => (
            <UploadField
              key={file.slot}
              lang={lang}
              driveCode={view.driveCode}
              closesAt={view.closesAt}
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
              onError={onError}
            />
          ))}
        </div>
      </FormSection>
    </form>
  );
}
