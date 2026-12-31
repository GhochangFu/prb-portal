// The filter form of the staff accounts (R1-106, decision L5): a GET form to /staff, so that it
// works with no JavaScript. 2 select fields: the role and the state. An empty value is "any".
// "Clear the filters" is a link to the page with no query.
import { STAFF_ROLES } from '@prb/staff/catalogue';
import { Button, FilterBar, SelectField } from '@prb/ui';
import type { ReactElement } from 'react';
import { roleLabel } from '../../lib/navigation';
import { STAFF_TEXT } from '../../lib/staff-text';

export function StaffFilterForm({
  role,
  state,
  hasError = false,
}: {
  /** The role of the query, or null. */
  role: string | null;
  /** The state of the query, or null. */
  state: string | null;
  /** The page shows an error of a filter: the filters stay open on a phone. */
  hasError?: boolean;
}): ReactElement {
  return (
    <FilterBar active={[role, state].filter((value) => value !== null).length} keepOpen={hasError}>
      <form method="get" action="/staff" className="rb-console-filters rb-console-cols-3">
        <SelectField
          id="role"
          name="role"
          label={STAFF_TEXT.fields.role}
          placeholder={STAFF_TEXT.anyRole}
          options={STAFF_ROLES.map((value) => ({ value, label: roleLabel(value) }))}
          defaultValue={role ?? ''}
        />
        <SelectField
          id="state"
          name="state"
          label={STAFF_TEXT.fields.state}
          placeholder={STAFF_TEXT.anyState}
          options={[
            { value: 'active', label: STAFF_TEXT.stateWords.active },
            { value: 'disabled', label: STAFF_TEXT.stateWords.disabled },
          ]}
          defaultValue={state ?? ''}
        />
        <div className="rb-actions">
          <Button type="submit" variant="secondary">
            {STAFF_TEXT.applyFilters}
          </Button>
          <Button href="/staff" variant="tertiary">
            {STAFF_TEXT.clearFilters}
          </Button>
        </div>
      </form>
    </FilterBar>
  );
}
