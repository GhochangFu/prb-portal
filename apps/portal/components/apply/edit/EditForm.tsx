'use client';
// R1-22 (planner decision P22, layout A): the edit panel of a submitted application. The heading
// takes the focus at the load. The state text says if the window is open, when it closes or
// closed, and the edits that are left. While the page can edit: each visible field of
// `editWindow.fields` is an input (FieldControl), "Send OTP", then the 2 OTP fields (the code of
// the SMS and the code of the e-mail, owner answer Q5 (b)) and "Save changes". Each other value shows as text (ReadOnlyAnswers). The panel shows the application
// number (TC-R1-22-81). The form has the React key of the
// version: after a save or a change in another window the inputs get the latest values.
import { effectiveValues, formRulesOf, type DraftView } from '@prb/application/form';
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
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactElement,
  type SyntheticEvent,
} from 'react';
import type { EditView } from '../../../lib/edit-view';
import { helpdeskContact } from '../../../lib/helpdesk-contact';
import type { FieldConfig } from '../display';
import { FieldControl } from '../FieldControl';
import { readSectionValues } from '../formValues';
import { ReadOnlyAnswers } from '../ReadOnlyAnswers';
import { spanOf } from '../span';
import { profileOf } from '../useDraftSave';
import { editStateTextOf, isEditable } from './state';
import {
  EDIT_EMAIL_OTP_ID,
  EDIT_EMAIL_OTP_NAME,
  EDIT_OTP_ID,
  EDIT_OTP_NAME,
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
                <p>{t(lang, notice.key, { contact: helpdeskContact() })}</p>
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
  const rules = useMemo(() => formRulesOf(view.form), [view.form]);
  const editable = useMemo(
    () => view.form.fields.filter((field) => (edit.fields ?? []).includes(field.id)),
    [view.form, edit.fields],
  );
  const [visible, setVisible] = useState<readonly string[]>(view.visibleFields);
  const shown: readonly FieldConfig[] = editable.filter((field) => visible.includes(field.id));

  // A changed answer can show or hide a field (showIf): the rules of the form decide it.
  const onChange = (event: SyntheticEvent<HTMLFormElement>): void => {
    const answers = readSectionValues(new FormData(event.currentTarget), editable);
    const values: Record<string, unknown> = Object.fromEntries(
      Object.entries(view.values).filter(([id]) => !editable.some((field) => field.id === id)),
    );
    Object.assign(values, answers);
    const next = effectiveValues(rules, values, profileOf(view)).result.visibleFields;
    if (next.length !== visible.length || next.some((id, index) => visible[index] !== id)) {
      setVisible(next);
    }
  };

  // A resend sends both codes again. A send that is not accepted ends the busy state of the resend
  // button.
  const resend = async (): Promise<void> => {
    if (!(await control.send())) throw new Error('not_sent');
  };

  const onSubmit = (event: SyntheticEvent<HTMLFormElement>): void => {
    event.preventDefault();
    // No OTP yet: the Enter key in a field asks for the OTP, as "Send OTP" (review fix 5). A
    // request that runs already sends nothing more.
    if (!control.sent) {
      void control.send();
      return;
    }
    control.save(event.currentTarget, shown);
  };

  return (
    <form
      id="rb-edit-form"
      tabIndex={-1}
      method="post"
      noValidate
      onChange={onChange}
      onSubmit={onSubmit}
      aria-busy={control.saving ? 'true' : undefined}
    >
      <ErrorSummary
        lang={lang}
        errors={control.errors.map((error) => ({ field: error.field, message: error.message }))}
      />
      <FieldGrid>
        {shown.map((field) => (
          <FieldGridItem key={field.id} span={spanOf(field, view)}>
            <FieldControl lang={lang} field={field} view={view} error={control.errorOf(field.id)} />
          </FieldGridItem>
        ))}
      </FieldGrid>
      <p>
        <Button
          variant={control.sent ? 'secondary' : 'primary'}
          busy={control.sending}
          onClick={() => {
            void control.send();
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
