// The held applications of a drive (R1-68, design §7, owner answer OQ10): the drive form, the count
// of the open holds of the drive, the open holds oldest first, and the keyset paging links. With no
// drive the page shows the form only. A bad query (a key given 2 times, another key, a value of a
// bad form) shows the form with the ErrorSummary (status 200) and makes no call to the admin group;
// a 400 or a 404 (not a ready drive) of the admin group shows the same. proxy.ts checked the
// session and hold.decide; the admin group checks each call again (hold.decide for the drive) and
// writes the audit event of the read.
import { Button, EmptyState, ErrorSummary, Notice, PageStrip } from '@prb/ui';
import type { Metadata } from 'next';
import { forbidden, redirect } from 'next/navigation';
import { cache, type ReactElement } from 'react';
import { FocusHeading } from '../../components/audit/FocusHeading';
import { HoldDriveForm } from '../../components/holds/HoldDriveForm';
import { HoldTable } from '../../components/holds/HoldTable';
import { getDashboardDrives, getHolds, type HoldListLoaded } from '../../lib/admin-api.server';
import { pageCall, type PageCall } from '../../lib/drive-page.server';
import { holdCountText, holdListHref, holdQuery, type HoldListAnswer } from '../../lib/hold-view';
import { HOLD_TEXT } from '../../lib/messages';
import type { SearchParams } from '../../lib/search-params';
import { endedPath } from '../../lib/session-ended';

type Query = Record<string, string | string[] | undefined>;

type ListState =
  | { kind: 'bad-query' }
  | { kind: 'no-drive'; call: PageCall; drives: string[] }
  | {
      kind: 'loaded';
      drive: string;
      cursor: string | null;
      call: PageCall;
      drives: string[];
      loaded: HoldListLoaded;
    };

// The values of the query as 1 text, the key of the cache.
function keyOf(query: Query): string {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query)) {
    if (typeof value === 'string') params.append(key, value);
    else if (Array.isArray(value)) for (const one of value) params.append(key, one);
  }
  return params.toString();
}

// The codes of the ready drives for the drive form ([] when the admin group gives no list).
async function drivesOf(call: PageCall): Promise<string[]> {
  const loaded = await getDashboardDrives(call.token, call.forward);
  if (loaded.status === 'unauthorized') redirect(endedPath('/holds'));
  return loaded.status === 'ok' ? loaded.value.drives.map((d) => d.driveCode) : [];
}

// The state of the page for the query: 1 time for each request (generateMetadata and the page).
const readState = cache(async (key: string): Promise<ListState> => {
  const params = new URLSearchParams(key);
  const query: Query = {};
  for (const name of new Set(params.keys())) {
    const values = params.getAll(name);
    query[name] = values.length === 1 ? values[0] : values;
  }
  const read = holdQuery(query);
  if ('error' in read) return { kind: 'bad-query' };
  if (read.drive === null) {
    const call = await pageCall('/holds');
    return { kind: 'no-drive', call, drives: await drivesOf(call) };
  }
  const call = await pageCall(holdListHref(read.drive, read.cursor));
  const [drives, loaded] = await Promise.all([
    drivesOf(call),
    getHolds(call.token, call.forward, read.drive, read.cursor),
  ]);
  return { kind: 'loaded', drive: read.drive, cursor: read.cursor, call, drives, loaded };
});

function errorOf(state: ListState): string | undefined {
  if (state.kind === 'bad-query') return HOLD_TEXT.badQuery;
  if (state.kind !== 'loaded') return undefined;
  if (state.loaded.status === 'bad_request') return HOLD_TEXT.badQuery;
  if (state.loaded.status === 'not_found') return HOLD_TEXT.noDrive;
  return undefined;
}

export async function generateMetadata({
  searchParams,
}: {
  searchParams: SearchParams;
}): Promise<Metadata> {
  const state = await readState(keyOf(await searchParams));
  return {
    title: `${errorOf(state) === undefined ? '' : HOLD_TEXT.errorPrefix}${HOLD_TEXT.listTitle}`,
  };
}

function Results({
  drive,
  cursor,
  answer,
}: {
  drive: string;
  cursor: string | null;
  answer: HoldListAnswer;
}): ReactElement {
  const { items, nextCursor } = answer;
  return (
    <section aria-labelledby="results">
      <div className="rb-console-results-head">
        <FocusHeading id="results">{HOLD_TEXT.resultsHeading}</FocusHeading>
        <p role="status">{holdCountText(answer.total)}</p>
      </div>
      {items.length === 0 ? (
        <EmptyState title={HOLD_TEXT.emptyTitle} body={HOLD_TEXT.empty} />
      ) : (
        <HoldTable drive={drive} items={items} />
      )}
      {nextCursor === null && cursor === null ? null : (
        <nav aria-label={HOLD_TEXT.paging} className="rb-actions rb-console-pages">
          {cursor === null ? null : (
            <Button variant="secondary" size="sm" href={holdListHref(drive, null)}>
              {HOLD_TEXT.firstPage}
            </Button>
          )}
          {nextCursor === null ? null : (
            <Button variant="secondary" size="sm" href={holdListHref(drive, nextCursor)}>
              {HOLD_TEXT.nextPage}
            </Button>
          )}
        </nav>
      )}
    </section>
  );
}

export default async function HoldListPage({
  searchParams,
}: {
  searchParams: SearchParams;
}): Promise<ReactElement> {
  const state = await readState(keyOf(await searchParams));
  const header = <PageStrip title={HOLD_TEXT.heading} />;
  const error = errorOf(state);
  if (state.kind === 'bad-query') {
    return (
      <>
        {header}
        <ErrorSummary errors={[{ field: 'drive', message: HOLD_TEXT.badQuery }]} />
        <HoldDriveForm drive={null} drives={[]} />
      </>
    );
  }
  if (state.kind === 'no-drive') {
    return (
      <>
        {header}
        <HoldDriveForm drive={null} drives={state.drives} />
      </>
    );
  }

  const { drive, cursor, call, drives, loaded } = state;
  if (loaded.status === 'unauthorized') redirect(endedPath(holdListHref(drive, cursor)));
  if (loaded.status === 'forbidden') forbidden();
  if (error !== undefined) {
    return (
      <>
        {header}
        <ErrorSummary errors={[{ field: 'drive', message: error }]} />
        <HoldDriveForm drive={drive} drives={drives} />
      </>
    );
  }
  if (loaded.status !== 'ok') {
    // unavailable: no detail (design §16).
    return (
      <>
        {header}
        <Notice tone="danger" announce>
          <p>{HOLD_TEXT.listError}</p>
          <p>{HOLD_TEXT.requestId(call.forward.requestId)}</p>
        </Notice>
        <HoldDriveForm drive={drive} drives={drives} />
      </>
    );
  }
  return (
    <>
      {header}
      <HoldDriveForm drive={drive} drives={drives} />
      <Results drive={drive} cursor={cursor} answer={loaded.value} />
    </>
  );
}
