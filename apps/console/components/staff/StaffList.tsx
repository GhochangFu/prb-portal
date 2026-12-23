'use client';
// The table of the staff accounts with the search by name or e-mail (R1-106, plan P8). The search
// runs in the browser over the loaded rows: its box has no name and is in no form, so a typed name
// never goes into a URL. The box shows only after the hydration; with no JavaScript the full list
// shows. The links are plain `a` elements, never next/link: a prefetch would read an account and
// write an audit event with no action of a person.
import { DataTable, EmptyState } from '@prb/ui';
import { useId, useState, useSyncExternalStore, type ReactElement } from 'react';
import { STAFF_TEXT } from '../../lib/staff-text';
import { searchStaff, type StaffRow } from '../../lib/staff-view';
import './staff-list.css';

function subscribeNothing(): () => void {
  return () => undefined;
}

// false in the server render and in the hydration, true after it (as DashboardLive.tsx).
function useHydrated(): boolean {
  return useSyncExternalStore(
    subscribeNothing,
    () => true,
    () => false,
  );
}

function StateBadge({ state }: { state: string }): ReactElement {
  const tone = state === STAFF_TEXT.stateWords.active ? 'success' : 'neutral';
  return <span className={`rb-badge rb-badge-${tone}`}>{state}</span>;
}

export function StaffList({
  rows,
  total,
}: {
  /** The rows of the filter. */
  rows: readonly StaffRow[];
  /** The number of all accounts. */
  total: number;
}): ReactElement {
  const hydrated = useHydrated();
  const searchId = useId();
  const [search, setSearch] = useState('');
  if (rows.length === 0) {
    return (
      <EmptyState
        title={STAFF_TEXT.heading}
        body={STAFF_TEXT.emptyFiltered}
        action={{ label: STAFF_TEXT.clearFilters, href: '/staff' }}
        headingLevel={2}
      />
    );
  }
  const shown = searchStaff(rows, search);
  const { fields } = STAFF_TEXT;
  return (
    <>
      {hydrated ? (
        <>
          <div className="rb-field">
            <label className="rb-label" htmlFor={searchId}>
              {STAFF_TEXT.searchLabel}
            </label>
            <input
              className="rb-input rb-w-md"
              id={searchId}
              type="search"
              autoComplete="off"
              value={search}
              onChange={(event) => {
                setSearch(event.currentTarget.value);
              }}
            />
          </div>
          <p role="status">{STAFF_TEXT.searchCount(shown.length, total)}</p>
        </>
      ) : null}
      <DataTable
        caption={STAFF_TEXT.heading}
        stackOnPhone
        columns={[
          { key: 'name', label: fields.name },
          { key: 'email', label: fields.email },
          { key: 'role', label: fields.role },
          { key: 'state', label: fields.state },
          { key: 'secondFactor', label: fields.secondFactor },
          { key: 'firstPassword', label: fields.firstPassword },
        ]}
        rows={shown.map((row) => ({
          name: (
            <a className="staff-list-text" href={row.href} lang={row.nameLang}>
              {row.name}
            </a>
          ),
          email: <span className="staff-list-text">{row.email}</span>,
          role: row.role,
          state: <StateBadge state={row.state} />,
          secondFactor: row.secondFactor,
          firstPassword: row.firstPassword,
        }))}
      />
    </>
  );
}
