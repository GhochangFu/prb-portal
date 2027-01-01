// The filter form of the audit log (R1-28, planner decisions D11 and D12): a GET form to
// /audit-log, so that it works with no JavaScript. The fields in the order of the notes, then
// "Source". Each field is optional (a filter), so no field has the mark "(optional)": the classes
// of the design system fields with native controls (TextField of @prb/ui has no datetime-local).
// The error of a field shows under its control; the page shows the ErrorSummary.
import { Button, FilterBar, Icon } from '@prb/ui';
import type { ReactElement, ReactNode } from 'react';
import {
  AUDIT_ROLES,
  EMPTY_FORM,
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
  hintId,
  error,
  children,
}: {
  name: FieldName;
  label: string;
  /** The id of a hint below the filters. */
  hintId?: string | undefined;
  error: string | undefined;
  children: (describedBy: string | undefined) => ReactNode;
}): ReactElement {
  const errorId = error === undefined ? undefined : `${name}-error`;
  const describedBy = [hintId, errorId].filter((id) => id !== undefined).join(' ') || undefined;
  return (
    <div className={error === undefined ? 'rb-field' : 'rb-field rb-field-error'}>
      <label className="rb-label" htmlFor={name}>
        {label}
      </label>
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
  timeInUse = false,
  hasError = errors.length > 0,
}: {
  values: AuditFormValues;
  /** 'central' and the ready drive codes (the answer of the admin group). */
  databases: string[];
  errors: { field: string; message: string }[];
  /** The URL of "Export CSV" (Task 12); undefined: no control (no audit.export, or no list). */
  exportHref?: string | undefined;
  /** The query has a time. Without it, the 2 times are the default of the last 24 hours. */
  timeInUse?: boolean;
  /** The page shows an error, also one with no field here: the filters stay open on a phone. */
  hasError?: boolean;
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
          className="rb-input audit-time"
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
    hintId?: string,
  ): ReactElement => (
    <Field name={name} label={label} error={errorOf(name)} hintId={hintId}>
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

  const { db, source, actorId, actorRole, action, objectType, objectId } = values;
  const active = [
    db !== EMPTY_FORM.db,
    timeInUse,
    source !== EMPTY_FORM.source,
    ...[actorId, actorRole, action, objectType, objectId].map((value) => value !== ''),
  ].filter(Boolean).length;

  return (
    <>
      <FilterBar active={active} keepOpen={hasError}>
        <form
          method="get"
          action="/audit-log"
          className="rb-console-filters rb-console-cols-5"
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
            'source-hint',
          )}
          <div className="rb-actions">
            <Button type="submit" variant="primary">
              {AUDIT_TEXT.apply}
            </Button>
            <Button href="/audit-log" variant="secondary">
              {AUDIT_TEXT.clear}
            </Button>
          </div>
          <p className="rb-hint" id="source-hint">
            {AUDIT_TEXT.sourceHint}
          </p>
        </form>
      </FilterBar>
      <div className="rb-console-tools">
        {exportHref === undefined ? null : <ExportLink href={exportHref} />}
        <a href="/audit-log/chains">{AUDIT_TEXT.chainStatus}</a>
      </div>
    </>
  );
}
