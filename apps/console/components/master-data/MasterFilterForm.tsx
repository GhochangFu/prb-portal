// The filter form of a master list (R1-107): a GET form to the list, so that it works with no
// JavaScript: the search text, the parent (a list with a parent) and the status. An empty value is
// no filter. "Clear filters" is a link to the list with no query. The admin group checks each value
// again.
import { Button, FilterBar } from '@prb/ui';
import type { ReactElement } from 'react';
import {
  MASTER_LIST_META,
  masterWordOf,
  type MasterListKey,
  type MasterOption,
  type MasterQuery,
} from '../../lib/master-view';
import { MASTER_TEXT } from '../../lib/messages';
import { langOf } from '../../lib/navigation';

function Select({
  name,
  label,
  value,
  options,
}: {
  name: 'parent' | 'active';
  label: string;
  value: string;
  options: readonly MasterOption[];
}): ReactElement {
  return (
    <div className="rb-field">
      <label className="rb-label" htmlFor={name}>
        {label}
      </label>
      <select className="rb-select" id={name} name={name} defaultValue={value}>
        <option value="">{MASTER_TEXT.all}</option>
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
    </div>
  );
}

function ParentFilter({
  label,
  value,
  parents,
}: {
  label: string;
  value: string;
  parents: readonly MasterOption[] | null;
}): ReactElement {
  if (parents !== null) {
    // A code of the query that is not in the list still shows as chosen.
    const known = value === '' || parents.some((option) => option.value === value);
    const options = known ? parents : [...parents, { value, label: value }];
    return <Select name="parent" label={label} value={value} options={options} />;
  }
  return (
    <div className="rb-field">
      <label className="rb-label" htmlFor="parent">
        {MASTER_TEXT.codeOf(label)}
      </label>
      <input className="rb-input" type="text" id="parent" name="parent" defaultValue={value} />
    </div>
  );
}

export function MasterFilterForm({
  list,
  query,
  parents,
  keepOpen = false,
}: {
  list: MasterListKey;
  query: MasterQuery;
  /** The rows of the parent list; null: the parent is a field for the code. */
  parents: readonly MasterOption[] | null;
  /** A filter has an error. */
  keepOpen?: boolean;
}): ReactElement {
  const { parent } = MASTER_LIST_META[list];
  return (
    <section aria-labelledby="filters">
      <h2 id="filters" className="rb-sr">
        {MASTER_TEXT.filtersHeading}
      </h2>
      <FilterBar
        active={[query.q, query.parent, query.active].filter((value) => value !== '').length}
        keepOpen={keepOpen}
      >
        <form
          method="get"
          action={`/master-data/${list}#results`}
          className={`rb-console-filters rb-console-cols-${parent === null ? '3' : '4'}`}
        >
          <div className="rb-field">
            <label className="rb-label" htmlFor="q">
              {MASTER_TEXT.search}
            </label>
            <input
              className="rb-input"
              type="text"
              id="q"
              name="q"
              defaultValue={query.q}
              lang={langOf(query.q)}
              maxLength={100}
              autoComplete="off"
              spellCheck={false}
              aria-describedby="q-hint"
            />
          </div>
          {parent === null ? null : (
            <ParentFilter label={masterWordOf(parent)} value={query.parent} parents={parents} />
          )}
          <Select
            name="active"
            label={MASTER_TEXT.status}
            value={query.active}
            options={[
              { value: 'true', label: MASTER_TEXT.active },
              { value: 'false', label: MASTER_TEXT.inactive },
            ]}
          />
          <div className="rb-actions">
            <Button type="submit" variant="secondary">
              {MASTER_TEXT.apply}
            </Button>
            <Button href={`/master-data/${list}`} variant="tertiary">
              {MASTER_TEXT.clear}
            </Button>
          </div>
          <p className="rb-hint" id="q-hint">
            {MASTER_TEXT.searchHint}
          </p>
        </form>
      </FilterBar>
    </section>
  );
}
