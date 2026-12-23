// The first step of a new permission (R1-106): a GET form with the permissions that the role of the
// account can get, so that it works with no JavaScript. The next page shows the scope fields of the
// permission. The admin group checks the permission again.
import { Button, ErrorSummary, SelectField } from '@prb/ui';
import type { ReactElement } from 'react';
import { STAFF_TEXT } from '../../lib/staff-text';
import { permissionText, staffActionHref } from '../../lib/staff-view';

export function GrantCodeForm({
  id,
  codes,
  error,
}: {
  /** The ID of the account. */
  id: string;
  codes: readonly string[];
  /** The text of the error of the permission. */
  error?: string | undefined;
}): ReactElement {
  return (
    <form method="get" action={staffActionHref(id, 'grant')} className="rb-form" noValidate>
      <ErrorSummary errors={error === undefined ? [] : [{ field: 'code', message: error }]} />
      <SelectField
        id="code"
        name="code"
        label={STAFF_TEXT.fields.permission}
        placeholder={STAFF_TEXT.selectPermission}
        options={codes.map((code) => ({ value: code, label: permissionText(code) }))}
        required
        error={error}
      />
      <div className="rb-actions">
        <Button type="submit" variant="primary">
          {STAFF_TEXT.continue}
        </Button>
      </div>
    </form>
  );
}
