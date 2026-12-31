// The filter form of the duplicate queue (R1-26, planner decision D11): a GET form to /duplicates,
// so that it works with no JavaScript. 3 select fields, each with a visible label: the state, the
// drive (the ready drives of the admin group) and the age of the pair. An empty value is "any".
// "Clear filters" is a link to the page with no query. The admin group checks each value again.
import { Button, FilterBar } from '@prb/ui';
import type { ReactElement } from 'react';
import type { QueuePageQuery } from '../../lib/duplicate-view';
import { DUPLICATE_TEXT } from '../../lib/messages';

interface Option {
  value: string;
  label: string;
}

function Select({
  name,
  label,
  value,
  options,
}: {
  name: 'status' | 'drive' | 'age';
  label: string;
  value: string;
  options: readonly Option[];
}): ReactElement {
  return (
    <div className="rb-field">
      <label className="rb-label" htmlFor={name}>
        {label}
      </label>
      <select className="rb-select" id={name} name={name} defaultValue={value}>
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
    </div>
  );
}

export function QueueFilterForm({
  page,
  drives,
  hasError = false,
}: {
  page: Pick<QueuePageQuery, 'status' | 'drive' | 'age'>;
  /** The codes of the ready drives (the answer of the admin group). */
  drives: readonly string[];
  /** The page shows an error of a filter: the filters stay open on a phone. */
  hasError?: boolean;
}): ReactElement {
  // A drive of the query that is not in the list (an error page) still shows as chosen.
  const driveCodes =
    page.drive === null || drives.includes(page.drive) ? drives : [...drives, page.drive];
  const active = [page.status !== 'open', page.drive !== null, page.age !== null].filter(
    Boolean,
  ).length;
  return (
    <section aria-labelledby="filters">
      <h2 id="filters" className="rb-sr">
        {DUPLICATE_TEXT.filtersHeading}
      </h2>
      <FilterBar active={active} keepOpen={hasError}>
        <form
          method="get"
          action="/duplicates#results"
          className="rb-console-filters rb-console-cols-4"
        >
          <Select
            name="status"
            label={DUPLICATE_TEXT.state}
            value={page.status}
            options={[
              { value: 'open', label: DUPLICATE_TEXT.stateWords.open },
              { value: 'duplicate', label: DUPLICATE_TEXT.stateWords.duplicate },
              { value: 'not_duplicate', label: DUPLICATE_TEXT.stateWords.not_duplicate },
            ]}
          />
          <Select
            name="drive"
            label={DUPLICATE_TEXT.drive}
            value={page.drive ?? ''}
            options={[
              { value: '', label: DUPLICATE_TEXT.allDrives },
              ...driveCodes.map((code) => ({ value: code, label: code })),
            ]}
          />
          <Select
            name="age"
            label={DUPLICATE_TEXT.age}
            value={page.age ?? ''}
            options={[
              { value: '', label: DUPLICATE_TEXT.anyAge },
              { value: '7', label: DUPLICATE_TEXT.olderThan7 },
              { value: '30', label: DUPLICATE_TEXT.olderThan30 },
            ]}
          />
          <div className="rb-actions">
            <Button type="submit" variant="primary">
              {DUPLICATE_TEXT.apply}
            </Button>
            <Button href="/duplicates" variant="secondary">
              {DUPLICATE_TEXT.clear}
            </Button>
          </div>
        </form>
      </FilterBar>
    </section>
  );
}
