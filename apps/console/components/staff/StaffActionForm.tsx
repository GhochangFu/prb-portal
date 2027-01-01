'use client';
// The form of 1 change of a staff account (R1-106): whom it concerns and what will happen, the
// fields of the change, the reason, and the hidden form token. A plain form POST to the act route,
// so that it works with no JavaScript (the act route then sends the errors back to the page in the
// query, and this form shows them). With JavaScript the form checks first: the ErrorSummary takes
// the focus, each bad field has aria-invalid, the title starts with "Error: ", and the typed text
// stays. The pattern of HoldDecisionForm of R1-68.
import { Button, DetailCard, ErrorSummary, FormGrid, Icon, Notice, SelectField } from '@prb/ui';
import { useEffect, useRef, type ReactElement, type ReactNode, type SyntheticEvent } from 'react';
import { langOf, roleLabel } from '../../lib/navigation';
import { STAFF_TEXT } from '../../lib/staff-text';
import {
  otherRoles,
  permissionText,
  scopeText,
  staffHref,
  staffRequest,
  type ScopeFields,
  type StaffAccountView,
  type StaffAction,
  type StaffFormError,
  type StaffGrantView,
} from '../../lib/staff-view';
import { SubmitOnceButton, useSubmitOnce } from '../drives/SubmitOnceButton';
import { fieldText, useFormErrors } from '../sign-in/useFormErrors';

type FieldId = 'role' | 'drive' | 'board' | 'venue' | 'reason';

// The field of each error (its id is its name). null: no field of this form.
const ERROR_FIELD: Readonly<Record<StaffFormError, FieldId | null>> = {
  reason_required: 'reason',
  reason_too_long: 'reason',
  role_invalid: 'role',
  drive_required: 'drive',
  drive_invalid: 'drive',
  drive_unknown: 'drive',
  board_invalid: 'board',
  venue_invalid: 'venue',
  board_and_venue: 'board',
  scope_invalid: 'drive',
  permission_unknown: null,
  permission_not_allowed: null,
};

// The changes that end the access of the person.
const DANGER: readonly StaffAction[] = ['disable', 'totp-reset', 'revoke'];

// A field with its label, its hint and its error. The labels of the optional fields have the word
// "(optional)" in their text, so TextField of @prb/ui would show it 2 times.
function Field({
  id,
  label,
  hint,
  required = false,
  error,
  children,
}: {
  id: FieldId;
  label: string;
  hint?: string;
  required?: boolean;
  error: string | undefined;
  children: (invalid: 'true' | undefined, describedBy: string | undefined) => ReactNode;
}): ReactElement {
  const describedBy = [
    ...(hint === undefined ? [] : [`${id}-hint`]),
    ...(error === undefined ? [] : [`${id}-error`]),
  ].join(' ');
  return (
    <div className={error === undefined ? 'rb-field' : 'rb-field rb-field-error'}>
      <label className="rb-label" htmlFor={id}>
        {label}
        {required ? (
          <span className="rb-req" aria-hidden="true">
            *
          </span>
        ) : null}
      </label>
      {hint === undefined ? null : (
        <p className="rb-hint" id={`${id}-hint`}>
          {hint}
        </p>
      )}
      {children(
        error === undefined ? undefined : 'true',
        describedBy === '' ? undefined : describedBy,
      )}
      {error === undefined ? null : (
        <p className="rb-error-msg" id={`${id}-error`}>
          <Icon name="alert" />
          {error}
        </p>
      )}
    </div>
  );
}

/** The text of the effect; a Bengali name in it has lang="bn". */
function Effect({ text, name }: { text: string; name: string }): ReactElement {
  const start = text.indexOf(name);
  if (langOf(name) === undefined || start < 0) return <p>{text}</p>;
  return (
    <p>
      {text.slice(0, start)}
      <span lang="bn">{name}</span>
      {text.slice(start + name.length)}
    </p>
  );
}

export function StaffActionForm({
  url,
  token,
  action,
  account,
  errors: serverErrors,
  grant,
  code,
  fields,
  drives = [],
  openRequests,
}: {
  /** The act route of the change. */
  url: string;
  token: string;
  action: StaffAction;
  account: Pick<StaffAccountView, 'id' | 'name' | 'email' | 'role'>;
  /** The errors of the act route (the path with no script). */
  errors: readonly StaffFormError[];
  /** revoke: the permission to remove. */
  grant?: StaffGrantView | undefined;
  /** grant: the permission to give, and its scope fields. */
  code?: string | undefined;
  fields?: ScopeFields | undefined;
  /** grant: the codes of the ready drives. */
  drives?: readonly string[] | undefined;
  /** disable: the number of the open contact change requests that end (R1-115). */
  openRequests?: number | undefined;
}): ReactElement {
  const errors = useFormErrors();
  const once = useSubmitOnce();
  const shownServerErrors = useRef(false);

  const has: Record<FieldId, boolean> = {
    role: action === 'role',
    drive: fields?.drive === true,
    board: fields?.board === true,
    venue: fields?.venue === true,
    reason: true,
  };
  // The field that shows the error, or null when the form does not have it.
  const fieldOf = (error: StaffFormError): FieldId | null => {
    const field = ERROR_FIELD[error];
    return field !== null && has[field] ? field : null;
  };
  // An error with no field in this form has its link to the reason, and marks no field.
  const summaryOf = (codes: readonly StaffFormError[]) =>
    codes.map((error) => ({
      field: fieldOf(error) ?? 'reason',
      message: STAFF_TEXT.formErrors[error],
    }));
  const show = (codes: readonly StaffFormError[]): void => {
    errors.show(
      summaryOf(codes),
      codes.map(fieldOf).filter((field) => field !== null),
    );
  };

  // The errors of the act route go into the state of the form after the load (the title too).
  useEffect(() => {
    if (serverErrors.length === 0 || shownServerErrors.current) return;
    shownServerErrors.current = true;
    show(serverErrors);
  });

  const fromServer = errors.attempt === 0;
  const errorOf = (field: FieldId): string | undefined => {
    if (!fromServer) return errors.errorOf(field);
    const error = serverErrors.find((one) => fieldOf(one) === field);
    return error === undefined ? undefined : STAFF_TEXT.formErrors[error];
  };

  const onSubmit = (event: SyntheticEvent<HTMLFormElement>): void => {
    const data = new FormData(event.currentTarget);
    const checked = staffRequest(action, {
      reason: fieldText(data, 'reason'),
      role: fieldText(data, 'role'),
      code: fieldText(data, 'code'),
      drive: fieldText(data, 'drive'),
      board: fieldText(data, 'board'),
      venue: fieldText(data, 'venue'),
    });
    if (!checked.ok) {
      event.preventDefault();
      show(checked.errors);
      return;
    }
    once.guard(event);
  };

  const text = STAFF_TEXT.actions[action];
  const permission = grant?.code ?? code;
  const effect = text.effect(
    `${account.name} (${account.email})`,
    permission === undefined ? '' : permissionText(permission),
    grant === undefined ? '' : scopeText(grant),
  );
  const cancel = (
    <Button href={staffHref(account.id)} variant="secondary">
      {STAFF_TEXT.cancel}
    </Button>
  );

  if (has.drive && drives.length === 0) {
    return (
      <>
        <Effect text={effect} name={account.name} />
        <Notice tone="warning">{STAFF_TEXT.noReadyDrive}</Notice>
        <div className="rb-actions">{cancel}</div>
      </>
    );
  }

  const place = (id: 'board' | 'venue'): ReactNode =>
    has[id] ? (
      <Field id={id} label={STAFF_TEXT.fields[id]} error={errorOf(id)}>
        {(invalid, describedBy) => (
          <input
            className="rb-input"
            type="text"
            id={id}
            name={id}
            autoComplete="off"
            spellCheck={false}
            aria-invalid={invalid}
            aria-describedby={describedBy}
          />
        )}
      </Field>
    ) : null;

  return (
    <DetailCard tone={DANGER.includes(action) ? 'danger' : undefined}>
      <Effect text={effect} name={account.name} />
      {openRequests === undefined ? null : <p>{STAFF_TEXT.openRequests(openRequests)}</p>}
      <form method="post" action={url} className="rb-form" noValidate onSubmit={onSubmit}>
        <ErrorSummary
          key={errors.attempt}
          errors={fromServer ? summaryOf(serverErrors) : errors.summary}
        />
        <input type="hidden" name="token" value={token} />
        {grant === undefined ? null : <input type="hidden" name="grant" value={grant.grantId} />}
        {code === undefined ? null : <input type="hidden" name="code" value={code} />}
        <FormGrid>
          {has.role ? (
            <SelectField
              id="role"
              name="role"
              label={STAFF_TEXT.fields.role}
              placeholder={STAFF_TEXT.selectRole}
              options={otherRoles(account.role).map((role) => ({
                value: role,
                label: roleLabel(role),
              }))}
              required
              error={errorOf('role')}
            />
          ) : null}
          {has.drive ? (
            <SelectField
              id="drive"
              name="drive"
              label={STAFF_TEXT.fields.drive}
              placeholder={STAFF_TEXT.selectDrive}
              options={drives.map((drive) => ({ value: drive, label: drive }))}
              required
              error={errorOf('drive')}
            />
          ) : null}
          {place('board')}
          {place('venue')}
          <Field
            id="reason"
            label={STAFF_TEXT.reasonField}
            hint={STAFF_TEXT.reasonHint}
            required
            error={errorOf('reason')}
          >
            {(invalid, describedBy) => (
              <textarea
                className="rb-input rb-textarea"
                id="reason"
                name="reason"
                rows={4}
                required
                aria-invalid={invalid}
                aria-describedby={describedBy}
              />
            )}
          </Field>
          <div className="rb-actions">
            <SubmitOnceButton
              label={text.button}
              variant={DANGER.includes(action) ? 'danger' : 'primary'}
              submitted={once.submitted}
            />
            {cancel}
          </div>
        </FormGrid>
      </form>
    </DetailCard>
  );
}
