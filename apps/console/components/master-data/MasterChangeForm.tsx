'use client';
// The frame of the change forms of the master data (R1-107), in the pattern of HoldDecisionForm of
// R1-68: a plain POST to the act route with the hidden form token, so that it works with no
// JavaScript (the act route then sends the errors back in the query: serverErrors). With JavaScript
// the form checks first: the ErrorSummary takes the focus, each bad field has aria-invalid, the
// title starts with "Error: ", and the typed text stays. The form is sent 1 time only. The id of a
// field is `<action>-<name>`, so 2 forms can be on 1 page.
import { DetailCard, ErrorSummary, FormGrid, Icon, SelectField, TextField } from '@prb/ui';
import { useEffect, useRef, type ReactElement, type ReactNode, type SyntheticEvent } from 'react';
import {
  masterFormErrors,
  masterFormErrorText,
  readMasterFormError,
  type MasterAction,
  type MasterFormError,
  type MasterListKey,
  type MasterOption,
} from '../../lib/master-view';
import { MASTER_TEXT } from '../../lib/messages';
import { SubmitOnceButton, useSubmitOnce } from '../drives/SubmitOnceButton';
import { fieldText, useFormErrors, type ShownError } from '../sign-in/useFormErrors';

/** The id and the error text of a field of the form. */
export type FieldOf = (name: string) => { id: string; error: string | undefined };

export function MasterChangeForm({
  list,
  action,
  url,
  token,
  version,
  heading,
  button,
  variant = 'primary',
  serverErrors,
  children,
}: {
  list: MasterListKey;
  action: MasterAction;
  /** The act route. */
  url: string;
  token: string;
  /** The version of the row that the page read. The add form has none. */
  version?: string | undefined;
  /** The heading of the section; the add form is the page itself. */
  heading?: string | undefined;
  button: string;
  variant?: 'primary' | 'danger';
  /** The errors of the act route (the path with no script). */
  serverErrors: readonly MasterFormError[];
  children?: (field: FieldOf) => ReactNode;
}): ReactElement {
  const errors = useFormErrors();
  const once = useSubmitOnce();
  const shownServerErrors = useRef(false);
  const idOf = (name: string): string => `${action}-${name}`;

  const shown = (list: readonly MasterFormError[]): ShownError[] =>
    list.map(({ field, error }) => ({ field: idOf(field), message: masterFormErrorText(error) }));

  // The errors of the act route go into the state of the form after the load (the title too).
  useEffect(() => {
    if (serverErrors.length === 0 || shownServerErrors.current) return;
    shownServerErrors.current = true;
    errors.show(shown(serverErrors));
  });

  const fromServer = errors.attempt === 0 && serverErrors.length > 0;
  const summary = fromServer ? shown(serverErrors) : errors.summary;
  const field: FieldOf = (name) => {
    const id = idOf(name);
    return {
      id,
      error: fromServer ? summary.find((error) => error.field === id)?.message : errors.errorOf(id),
    };
  };
  const reason = field('reason');

  const onSubmit = (event: SyntheticEvent<HTMLFormElement>): void => {
    const data = new FormData(event.currentTarget);
    const codes = masterFormErrors(list, action, {
      code: fieldText(data, 'code'),
      parent: fieldText(data, 'parent'),
      unit: fieldText(data, 'unit'),
      nameEn: fieldText(data, 'nameEn'),
      nameBn: fieldText(data, 'nameBn'),
      reason: fieldText(data, 'reason'),
    });
    if (codes.length > 0) {
      event.preventDefault();
      errors.show(shown(codes.flatMap((code) => readMasterFormError(action, code) ?? [])));
      return;
    }
    once.guard(event);
  };

  const form = (
    <form method="post" action={url} className="rb-form" noValidate onSubmit={onSubmit}>
      <ErrorSummary key={errors.attempt} errors={summary} />
      <input type="hidden" name="token" value={token} />
      {action === 'add' ? null : <input type="hidden" name="action" value={action} />}
      {version === undefined ? null : <input type="hidden" name="version" value={version} />}
      <FormGrid>
        {children?.(field)}
        <div className={reason.error === undefined ? 'rb-field' : 'rb-field rb-field-error'}>
          <label className="rb-label" htmlFor={reason.id}>
            {MASTER_TEXT.reason}
            <span className="rb-req" aria-hidden="true">
              *
            </span>
          </label>
          <textarea
            className="rb-input rb-textarea"
            id={reason.id}
            name="reason"
            rows={3}
            required
            aria-invalid={reason.error === undefined ? undefined : 'true'}
            aria-describedby={reason.error === undefined ? undefined : `${reason.id}-error`}
          />
          {reason.error === undefined ? null : (
            <p className="rb-error-msg" id={`${reason.id}-error`}>
              <Icon name="alert" />
              {reason.error}
            </p>
          )}
        </div>
        <div className="rb-actions">
          <SubmitOnceButton label={button} variant={variant} submitted={once.submitted} />
        </div>
      </FormGrid>
    </form>
  );
  if (heading === undefined) return <DetailCard>{form}</DetailCard>;
  // The heading can take the focus: an error of the page "make inactive" itself (the field
  // `active`, for example master_in_use) links to it.
  const headingId = action === 'active' ? idOf('active') : `${action}-heading`;
  return (
    <DetailCard
      headingId={headingId}
      title={heading}
      focusable
      tone={variant === 'danger' ? 'danger' : undefined}
    >
      {form}
    </DetailCard>
  );
}

/** The 2 name fields of the add form and of the names form. */
export function NameFields({
  field,
  nameEn,
  nameBn,
}: {
  field: FieldOf;
  nameEn: string;
  nameBn: string;
}): ReactElement {
  return (
    <FormGrid>
      <TextField
        {...field('nameEn')}
        name="nameEn"
        label={MASTER_TEXT.nameEn}
        defaultValue={nameEn}
        autoComplete="off"
        required
      />
      <TextField
        {...field('nameBn')}
        name="nameBn"
        label={MASTER_TEXT.nameBn}
        defaultValue={nameBn}
        inputLang="bn"
        autoComplete="off"
        required
      />
    </FormGrid>
  );
}

/**
 * A field for a row of another list: a select with "name (code)", or a field for the code when the
 * list has more than 100 rows (planner decision P15).
 */
export function RowField({
  field,
  name,
  label,
  placeholder,
  hint,
  options,
  value,
  required,
}: {
  field: FieldOf;
  name: 'parent' | 'unit';
  label: string;
  placeholder: string;
  hint?: string | undefined;
  options: readonly MasterOption[] | null;
  value: string;
  required: boolean;
}): ReactElement {
  if (options === null) {
    return (
      <TextField
        {...field(name)}
        name={name}
        label={MASTER_TEXT.codeOf(label)}
        hint={hint}
        defaultValue={value}
        autoComplete="off"
        spellCheck={false}
        required={required}
      />
    );
  }
  return (
    <SelectField
      {...field(name)}
      name={name}
      label={label}
      hint={hint}
      placeholder={placeholder}
      options={options}
      defaultValue={value}
      required={required}
    />
  );
}
