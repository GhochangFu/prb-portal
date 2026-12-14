// The filter form of the audit log (R1-28, planner decisions D11 and D12): a GET form to
// /audit-log, so that it works with no JavaScript. The fields in the order of the notes, then
// "Source". Each field is optional (a filter), so no field has the mark "(optional)": the classes
// of the design system fields with native controls (TextField of @prb/ui has no datetime-local).
// The error of a field shows under its control; the page shows the ErrorSummary.
import { Button, Icon } from '@prb/ui';
import type { ReactElement, ReactNode } from 'react';
import {
  AUDIT_ROLES,
  actorRoleLabel,
  databaseLabel,
  type AuditFormValues,
} from '../../lib/audit-view';
import { AUDIT_TEXT } from '../../lib/messages';
import { ExportLink } from './ExportLink';
import './audit-form.css';

type FieldName = keyof AuditFormValues;

function Field({
  name,
  label,
  hint,
  error,
  children,
}: {
  name: FieldName;
  label: string;
  hint?: string;
  error: string | undefined;
  children: (describedBy: string | undefined) => ReactNode;
}): ReactElement {
  const hintId = hint === undefined ? undefined : `${name}-hint`;
  const errorId = error === undefined ? undefined : `${name}-error`;
  const describedBy = [hintId, errorId].filter((id) => id !== undefined).join(' ') || undefined;
  return (
    <div className={error === undefined ? 'rb-field' : 'rb-field rb-field-error'}>
      <label className="rb-label" htmlFor={name}>
        {label}
      </label>
      {hint === undefined ? null : (
        <p className="rb-hint" id={hintId}>
          {hint}
        </p>
      )}
      {children(describedBy)}
      {error === undefined ? null : (
        <p className="rb-error-msg" id={errorId}>
          <Icon name="alert" />
          {error}
        </p>
      )}
    </div>
  );
}

function invalid(error: string | undefined): 'true' | undefined {
  return error === undefined ? undefined : 'true';
}

export function AuditFilterForm({
  values,
  databases,
  errors,
  exportHref,
}: {
  values: AuditFormValues;
  /** 'central' and the ready drive codes (the answer of the admin group). */
  databases: string[];
  errors: { field: string; message: string }[];
  /** The URL of "Export CSV" (Task 12); undefined: no control (no audit.export, or no list). */
  exportHref?: string | undefined;
}): ReactElement {
  const errorOf = (name: FieldName): string | undefined =>
    errors.find((error) => error.field === name)?.message;
  const dbOptions = databases.includes(values.db) ? databases : [...databases, values.db];

  const text = (name: FieldName, label: string): ReactElement => (
    <Field name={name} label={label} error={errorOf(name)}>
      {(describedBy) => (
        <input
          className="rb-input"
          id={name}
          name={name}
          type="text"
          defaultValue={values[name]}
          spellCheck={false}
          autoComplete="off"
          aria-invalid={invalid(errorOf(name))}
          aria-describedby={describedBy}
        />
      )}
    </Field>
  );
  const time = (name: 'fromIst' | 'toIst', label: string): ReactElement => (
    <Field name={name} label={label} error={errorOf(name)}>
      {(describedBy) => (
        <input
          className="rb-input rb-w-md audit-time"
          id={name}
          name={name}
          type="datetime-local"
          defaultValue={values[name]}
          aria-invalid={invalid(errorOf(name))}
          aria-describedby={describedBy}
        />
      )}
    </Field>
  );
  const select = (
    name: FieldName,
    label: string,
    options: { value: string; label: string }[],
    hint?: string,
  ): ReactElement => (
    <Field
      name={name}
      label={label}
      error={errorOf(name)}
      {...(hint === undefined ? {} : { hint })}
    >
      {(describedBy) => (
        <select
          className="rb-select"
          id={name}
          name={name}
          defaultValue={values[name]}
          aria-invalid={invalid(errorOf(name))}
          aria-describedby={describedBy}
        >
          {options.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>
      )}
    </Field>
  );

  return (
    <>
      <form
        method="get"
        action="/audit-log"
        className="rb-form"
        aria-label={AUDIT_TEXT.filtersHeading}
      >
        {select(
          'db',
          AUDIT_TEXT.database,
          dbOptions.map((db) => ({ value: db, label: databaseLabel(db) })),
        )}
        {time('fromIst', AUDIT_TEXT.fromIst)}
        {time('toIst', AUDIT_TEXT.toIst)}
        {text('actorId', AUDIT_TEXT.actorId)}
        {select('actorRole', AUDIT_TEXT.actorRole, [
          { value: '', label: AUDIT_TEXT.anyRole },
          ...AUDIT_ROLES.map((role) => ({ value: role, label: actorRoleLabel(role) })),
        ])}
        {text('action', AUDIT_TEXT.action)}
        {text('objectType', AUDIT_TEXT.objectType)}
        {text('objectId', AUDIT_TEXT.objectId)}
        {select(
          'source',
          AUDIT_TEXT.source,
          [
            { value: 'event', label: AUDIT_TEXT.events },
            { value: 'change', label: AUDIT_TEXT.changes },
          ],
          AUDIT_TEXT.sourceHint,
        )}
        <div className="rb-actions">
          <Button type="submit" variant="primary">
            {AUDIT_TEXT.apply}
          </Button>
          <Button href="/audit-log" variant="secondary">
            {AUDIT_TEXT.clear}
          </Button>
          {exportHref === undefined ? null : <ExportLink href={exportHref} />}
        </div>
      </form>
      <p>
        <a href="/audit-log/chains">{AUDIT_TEXT.chainStatus}</a>
      </p>
    </>
  );
}
