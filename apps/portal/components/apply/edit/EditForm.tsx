'use client';
// R1-22 (planner decision P22, layout A): the edit panel of a submitted application. The heading
// takes the focus at the load. The state text says if the window is open, when it closes or
// closed, and the edits that are left. While the page can edit: each visible field of
// `editWindow.fields` is an input (FieldControl), "Send OTP", then the 2 OTP fields (the code of
// the SMS and the code of the e-mail, owner answer Q5 (b)) and "Save changes". Each other value shows as text (ReadOnlyAnswers). The panel shows the application
// number (TC-R1-22-81). The form has the React key of the
// version: after a save or a change in another window the inputs get the latest values.
// R1-85: while the changes make a document necessary that the submitted application does not need,
// the form shows its upload row. The rules of the drive (requiredIf) decide it, as the API does.
import {
  detailFieldsOf,
  effectiveValues,
  editFormRulesOf,
  type DraftDocument,
  type DraftView,
} from '@prb/application/form';
import { EDIT_PROFILE_FIELDS } from '@prb/drives';
import {
  Button,
  ErrorSummary,
  FieldGrid,
  FieldGridItem,
  Notice,
  OtpInput,
  t,
  type Lang,
} from '@prb/ui';
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactElement,
  type SyntheticEvent,
} from 'react';
import { confirmEditUpload, requestEditUploadLink } from '../../../lib/candidate-api.client';
import type { EditView } from '../../../lib/edit-view';
import { helpdeskContact } from '../../../lib/helpdesk-contact';
import { browserDayOf } from '../../../lib/browser-day';
import { EmailCodeHint } from '../../account/EmailCodeHint';
import type { FieldConfig } from '../display';
import { FieldControl } from '../FieldControl';
import { readSectionValues } from '../formValues';
import { ruleRowText } from '../messages';
import { withRules } from '../preview/notice';
import { ReadOnlyAnswers } from '../ReadOnlyAnswers';
import { spanOf } from '../span';
import { DetailFields } from '../upload/DetailFields';
import { hasShownDetails, shownDetailsOf } from '../upload/details';
import { DetailsWarning } from '../upload/DetailsWarning';
import { DocumentTable } from '../upload/DocumentTable';
import { ReadOnlyFiles } from '../upload/ReadOnlyFiles';
import { fieldIdOf } from '../upload/slot';
import type { UploadCalls } from '../upload/useUpload';
import { profileOf, type ShownError } from '../useDraftSave';
import { editStateTextOf, isEditable } from './state';
import {
  EDIT_EMAIL_OTP_ID,
  EDIT_EMAIL_OTP_NAME,
  EDIT_OTP_ID,
  EDIT_OTP_NAME,
  changesOf,
  useEdit,
  type EditControl,
} from './useEdit';

const HEADING_ID = 'rb-edit-title';
const NOTICE_ID = 'rb-edit-notice';

/**
 * The view for the inputs: the editable fields are not values of the profile (they are inputs),
 * and their options are those of the form. With `categoryChanges`, the category field shows the
 * stored option and the options of its pair (planner decision P5).
 */
export function editViewOf(edit: EditView): DraftView {
  const fields = edit.fields ?? [];
  const view = edit.view;
  const allowed = Object.entries(view.allowedOptions).filter(([id]) => !fields.includes(id));
  const category = EDIT_PROFILE_FIELDS.category;
  const pairs = edit.categoryChanges ?? [];
  const current = Object.hasOwn(view.values, category) ? view.values[category] : undefined;
  if (fields.includes(category) && pairs.length > 0 && typeof current === 'string') {
    const pair = pairs.find((item) => item.from === current);
    allowed.push([category, [current, ...(pair?.to ?? [])]]);
  }
  return {
    ...view,
    fromProfile: view.fromProfile.filter((id) => !fields.includes(id)),
    allowedOptions: Object.fromEntries(allowed),
  };
}

/** The latest day of a date in the browser: a slow clock never gives a day before the window. */
function dayOfEdit(edit: EditView): string {
  const { opensAt } = edit;
  return browserDayOf(
    opensAt === undefined
      ? edit.view
      : { closesAt: edit.view.closesAt, latestDay: browserDayOf(edit.view, new Date(opensAt)) },
  );
}

/**
 * The view of the table of the upload rows: only the documents that the change makes necessary,
 * with their checked files. A document of the submitted application has no row.
 */
function uploadViewOf(edit: EditView, documents: readonly DraftDocument[]): DraftView {
  return {
    ...edit.view,
    documents: documents.map((document) => ({ ...document, needed: true })),
    files: documents.flatMap(({ slot, label, limits }) => {
      const file = edit.uploads.find((upload) => upload.slot === slot);
      return file === undefined
        ? []
        : [{ ...file, label, limits, required: true, state: 'checked' as const }];
    }),
  };
}

/** The text of each rule: from the current values, or from the other rules of the drive. */
function ruleTextsOf(lang: Lang, edit: EditView, ruleIds: readonly string[]): string[] {
  const { rules } = edit.view.eligibility;
  return ruleIds.flatMap((id) => {
    const rule = rules.find((item) => item.ruleId === id);
    if (rule !== undefined) return [ruleRowText(lang, rule)];
    const other = edit.ruleTexts?.find((item) => item.ruleId === id);
    return other === undefined ? [] : [other.text[lang]];
  });
}

export function EditForm({ lang, edit }: { lang: Lang; edit: EditView }): ReactElement {
  const control = useEdit({ lang, edit });
  const editable = isEditable(edit);
  const state = editStateTextOf(lang, edit);
  const heading = useRef<HTMLHeadingElement>(null);
  const noticeRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    heading.current?.focus();
  }, []);
  const notice = control.notice;
  useEffect(() => {
    if (notice !== undefined) noticeRef.current?.focus();
  }, [notice]);
  const editableIds = editable ? (edit.fields ?? []) : [];
  return (
    <>
      <section className="rb-panel" aria-labelledby={HEADING_ID}>
        <div className="rb-panel-head">
          <h2 id={HEADING_ID} tabIndex={-1} ref={heading}>
            {t(lang, 'edit.title')}
          </h2>
        </div>
        <div className="rb-panel-body">
          <dl className="rb-kv">
            <div>
              <dt>{t(lang, 'submitted.number')}</dt>
              <dd>
                <span className="rb-id">{edit.applicationNo}</span>
              </dd>
            </div>
          </dl>
          {state === null ? null : <p>{state}</p>}
          {notice === undefined ? null : (
            // The box takes the focus, and a screen reader reads it then (as the submit notice).
            <div id={NOTICE_ID} className="rb-notice-wrap" tabIndex={-1} ref={noticeRef}>
              <Notice tone={notice.tone}>
                <p>
                  {withRules(
                    lang,
                    t(lang, notice.key, { contact: helpdeskContact() }),
                    ruleTextsOf(lang, edit, notice.rules),
                  )}
                </p>
              </Notice>
            </div>
          )}
          {editable ? (
            <EditFields key={edit.version} lang={lang} edit={edit} control={control} />
          ) : null}
        </div>
      </section>
      <ReadOnlyAnswers
        lang={lang}
        view={edit.view}
        sections={edit.view.form.sections.map((section) => section.id)}
        omit={editableIds}
      />
      <ReadOnlyFiles lang={lang} view={edit.view} omit={editableIds} />
    </>
  );
}

function EditFields({
  lang,
  edit,
  control,
}: {
  lang: Lang;
  edit: EditView;
  control: EditControl;
}): ReactElement {
  const view = useMemo(() => editViewOf(edit), [edit]);
  const rules = useMemo(
    () => editFormRulesOf(view.form, view.documents),
    [view.form, view.documents],
  );
  const editable = useMemo(
    () => view.form.fields.filter((field) => (edit.fields ?? []).includes(field.id)),
    [view.form, edit.fields],
  );
  const [visible, setVisible] = useState<readonly string[]>(view.visibleFields);
  const shown: readonly FieldConfig[] = editable.filter((field) => visible.includes(field.id));
  // The slots of the documents that the changes make necessary, and the slots with a file that
  // this page uploaded (the next view of the server has them too).
  const [needed, setNeeded] = useState<readonly string[]>([]);
  const [uploaded, setUploaded] = useState<readonly string[]>([]);
  // The slots with an upload that runs now.
  const [busy, setBusy] = useState<readonly string[]>([]);
  const onBusy = useCallback((slot: string, isBusy: boolean) => {
    setBusy((before) => [...before.filter((item) => item !== slot), ...(isBusy ? [slot] : [])]);
  }, []);
  const form = useRef<HTMLFormElement>(null);
  const documents = view.documents.filter((document) => needed.includes(document.slot));
  // R1-153: a detail shows with its document: under the upload row of a document that the change
  // makes necessary, else in the group of the document.
  const detailIds = useMemo(() => detailFieldsOf(view), [view]);
  const shownIds = shown.map((field) => field.id);
  const detailGroups = view.documents
    .filter((document) => !needed.includes(document.slot))
    .map((document) => ({ document, fields: shownDetailsOf(view, document, shownIds) }))
    .filter(({ fields }) => fields.length > 0);
  const hasFile = (slot: string): boolean =>
    uploaded.includes(slot) || edit.uploads.some((upload) => upload.slot === slot);
  // The documents that stop the save: no file, or an upload that runs. A save during the upload of
  // a new file would keep the old file, and after the save no file can be replaced.
  const unready: readonly ShownError[] = documents
    .filter(({ slot }) => !hasFile(slot) || busy.includes(slot))
    .map((document) => ({
      field: fieldIdOf(document.slot),
      fieldId: document.slot,
      message: t(lang, busy.includes(document.slot) ? 'edit.error.uploading' : 'upload.missing', {
        title: document.label[lang],
      }),
    }));
  // "Send OTP" needs a file only: an upload of a new file does not stop the codes.
  const missing = unready.filter(({ fieldId }) => !hasFile(fieldId));
  // The errors of the files go together, when no file of the list stops the save. Before that the
  // count stays, because a change of the count gives the summary the focus (as in UploadStep).
  const unreadyOf = (slot: string) => unready.find((error) => error.fieldId === slot);
  const isSlot = (id: string) => view.documents.some((document) => document.slot === id);
  const filesOpen = control.errors.some(({ fieldId }) => unreadyOf(fieldId) !== undefined);
  const errors = control.errors
    .filter(({ fieldId }) => !isSlot(fieldId) || filesOpen)
    .map((error) => unreadyOf(error.fieldId) ?? error);

  /** The engine run on the answers of the form now: the visible fields and the documents. */
  const evaluate = (element: HTMLFormElement) => {
    const answers = readSectionValues(new FormData(element), editable);
    const values: Record<string, unknown> = Object.fromEntries(
      Object.entries(view.values).filter(([id]) => !editable.some((field) => field.id === id)),
    );
    Object.assign(values, answers);
    return effectiveValues(rules, values, profileOf(view), dayOfEdit(edit)).result;
  };

  // A changed answer can show or hide a field (showIf) and can make a document necessary
  // (requiredIf): the rules of the form decide it.
  const onChange = (event: SyntheticEvent<HTMLFormElement>): void => {
    const result = evaluate(event.currentTarget);
    const next = result.visibleFields;
    if (next.length !== visible.length || next.some((id, index) => visible[index] !== id)) {
      setVisible(next);
    }
    const slots = view.documents
      .filter(
        (document) =>
          !document.needed &&
          result.requiredDocuments.some((id) => document.slot === `document.${id}`),
      )
      .map((document) => document.slot);
    if (slots.join() !== needed.join()) setNeeded(slots);
  };

  const calls: UploadCalls = {
    link: (file) => {
      // The changes of the form when the upload starts: it can wait in the queue.
      const element = form.current;
      const visibleNow = element === null ? [] : evaluate(element).visibleFields;
      const fields = editable.filter((field) => visibleNow.includes(field.id));
      const changes =
        element === null
          ? {}
          : changesOf(edit.view, fields, readSectionValues(new FormData(element), fields));
      return requestEditUploadLink(view.driveCode, { version: edit.version, changes }, file);
    },
    confirm: (uploadId) => confirmEditUpload(view.driveCode, uploadId, edit.version),
    refused: control.uploadRefused,
  };

  // A resend sends both codes again. A send that is not accepted ends the busy state of the resend
  // button.
  const resend = async (): Promise<void> => {
    if (!(await control.send(missing))) throw new Error('not_sent');
  };

  const onSubmit = (event: SyntheticEvent<HTMLFormElement>): void => {
    event.preventDefault();
    // No OTP yet: the Enter key in a field asks for the OTP, as "Send OTP" (review fix 5). A
    // request that runs already sends nothing more.
    if (!control.sent) {
      void control.send(missing);
      return;
    }
    control.save(event.currentTarget, shown, unready);
  };

  return (
    <form
      id="rb-edit-form"
      ref={form}
      tabIndex={-1}
      method="post"
      noValidate
      onChange={onChange}
      onSubmit={onSubmit}
      aria-busy={control.saving ? 'true' : undefined}
    >
      <ErrorSummary
        key={control.errorsId}
        lang={lang}
        errors={errors.map((error) => ({ field: error.field, message: error.message }))}
      />
      <FieldGrid>
        {shown
          .filter((field) => !detailIds.has(field.id))
          .map((field) => (
            <FieldGridItem key={field.id} span={spanOf(field, view)}>
              <FieldControl
                lang={lang}
                field={field}
                view={view}
                error={control.errorOf(field.id)}
              />
            </FieldGridItem>
          ))}
      </FieldGrid>
      {hasShownDetails(view, shownIds) ? <DetailsWarning lang={lang} /> : null}
      {detailGroups.map(({ document, fields }) => (
        <div key={document.slot} className="rb-doc-group" data-details={document.slot}>
          <h3>{document.label[lang]}</h3>
          <DetailFields
            lang={lang}
            view={view}
            document={document}
            fields={fields}
            errorOf={control.errorOf}
          />
        </div>
      ))}
      {documents.length === 0 ? null : (
        <>
          <p>{t(lang, 'edit.error.document')}</p>
          <DocumentTable
            lang={lang}
            view={uploadViewOf(edit, documents)}
            editable
            details={{ visible: shownIds, errors: control.errors, epoch: 0 }}
            download={false}
            calls={calls}
            locked={control.saving}
            onBusy={onBusy}
            missingOf={(slot) =>
              errors.some((error) => error.fieldId === slot) ? unreadyOf(slot)?.message : undefined
            }
            onChecked={(slot) => {
              setUploaded((before) => [...before, slot]);
            }}
          />
        </>
      )}
      <p>
        <Button
          variant={control.sent ? 'secondary' : 'primary'}
          busy={control.sending}
          onClick={() => {
            void control.send(missing);
          }}
        >
          {t(lang, 'edit.sendOtp')}
        </Button>
      </p>
      {control.sent ? (
        <>
          <p>{t(lang, 'edit.otpSentBoth')}</p>
          <OtpInput
            id={EDIT_OTP_ID}
            name={EDIT_OTP_NAME}
            lang={lang}
            sentTo=""
            legend={t(lang, 'edit.otpLabel')}
            hint={t(lang, 'edit.otpSent')}
            error={control.otpErrorOf('sms')}
            resendAfter={control.resendAfter}
            resendToken={control.sendId}
            onResend={resend}
          />
          <OtpInput
            id={EDIT_EMAIL_OTP_ID}
            name={EDIT_EMAIL_OTP_NAME}
            lang={lang}
            sentTo=""
            legend={t(lang, 'edit.otpEmailLabel')}
            hint={t(lang, 'edit.otpEmailSent')}
            error={control.otpErrorOf('email')}
            resendAfter={control.resendAfter}
            resendToken={control.sendId}
            onResend={resend}
          />
          <EmailCodeHint lang={lang} />
          <p>
            <Button variant="primary" type="submit" busy={control.saving}>
              {t(lang, 'edit.save')}
            </Button>
          </p>
        </>
      ) : null}
    </form>
  );
}
