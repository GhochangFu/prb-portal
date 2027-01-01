// The changed results of the test candidates of a draft (R1-108, owner answer Q5): each one with its
// old and its new value. A super admin accepts them for an open draft, with a reason; each other
// reader sees the list. The admin group checks the role, the revision and each candidate again. An
// error or a gap is not a result: then there is no list. After a missing reason the query has a code
// of a closed list, never the typed text.
import { Button, DetailCard, formatNumber, Notice, PageStrip } from '@prb/ui';
import type { Metadata } from 'next';
import type { ReactElement } from 'react';
import '../../../../../components/drive-drafts/drive-drafts.css';
import { AcceptForm } from '../../../../../components/drive-drafts/AcceptForm';
import { ChangedResults } from '../../../../../components/drive-drafts/ChangedResults';
import { DraftNotice } from '../../../../../components/drive-drafts/DraftNotice';
import { DRAFT_TEXT } from '../../../../../lib/draft-messages';
import { draftIdOfPath, readDraft, readDraftResults } from '../../../../../lib/draft-page.server';
import { canWriteDrafts, readDraftNotice } from '../../../../../lib/draft-view';
import { loadedValue, metadataNotFound } from '../../../../../lib/drive-page.server';
import { draftTokenOf } from '../../../../../lib/form-token.server';
import type { SearchParams } from '../../../../../lib/search-params';

interface Props {
  params: Promise<{ id: string }>;
  searchParams: SearchParams;
}

const pathOf = (id: string): string => `/drives/config-drafts/${id}/results`;

// What the page shows, for the title and for the page. The reads run 1 time for each request.
async function readPage({ params, searchParams }: Props) {
  const id = draftIdOfPath((await params).id);
  const path = pathOf(id);
  const [read, resultsRead] = await Promise.all([readDraft(path, id), readDraftResults(path, id)]);
  const draft = loadedValue(read.loaded, path);
  const results = loadedValue(resultsRead.loaded, path);
  const query = await searchParams;
  const writer = canWriteDrafts(read.call.me);
  const editable =
    writer && draft.state === 'open' && results.changed !== null && results.changed.length > 0;
  const reasonMissing = editable && query.error === 'reason_required';
  return { id, call: read.call, draft, results, query, writer, editable, reasonMissing };
}

export async function generateMetadata(props: Props): Promise<Metadata> {
  const id = draftIdOfPath((await props.params).id);
  const title = DRAFT_TEXT.pageTitle(DRAFT_TEXT.resultsHeading);
  const reads = await Promise.all([readDraft(pathOf(id), id), readDraftResults(pathOf(id), id)]);
  for (const { loaded } of reads) metadataNotFound(loaded);
  // The page itself answers a read with no value.
  if (reads.some(({ loaded }) => loaded.status !== 'ok')) return { title };
  const { reasonMissing } = await readPage(props);
  return { title: `${reasonMissing ? DRAFT_TEXT.errorPrefix : ''}${title}` };
}

export default async function DraftResultsPage(props: Props): Promise<ReactElement> {
  const { id, call, draft, results, query, writer, editable, reasonMissing } =
    await readPage(props);
  const page = `/drives/config-drafts/${id}`;
  const notice = readDraftNotice(query);
  const { changed, total, gaps } = results;
  return (
    <>
      <PageStrip
        title={DRAFT_TEXT.resultsHeading}
        meta={DRAFT_TEXT.draftHeading(draft.driveCode)}
      />
      {notice === undefined ? null : <DraftNotice notice={notice} />}
      <p>
        <a href={page}>{DRAFT_TEXT.backToDraftPage}</a>
      </p>
      {writer && draft.state !== 'open' ? (
        <Notice tone="warning">{DRAFT_TEXT.resultsClosed}</Notice>
      ) : null}
      {changed === null ? (
        <Notice tone="warning">
          <p>{gaps > 0 ? DRAFT_TEXT.checkGaps : DRAFT_TEXT.resultsErrors}</p>
          <p>
            <a href={`${page}?check=1`}>{DRAFT_TEXT.checkLink}</a>
          </p>
        </Notice>
      ) : changed.length === 0 ? (
        <>
          <Notice tone="success">{DRAFT_TEXT.noResults}</Notice>
          <p>
            <Button variant="secondary" href={`${page}/send`}>
              {DRAFT_TEXT.sendLink}
            </Button>
          </p>
        </>
      ) : (
        <DetailCard
          headingId="results"
          title={DRAFT_TEXT.checkResultsChanged(formatNumber(changed.length), formatNumber(total))}
          focusable
        >
          {editable ? (
            <>
              <p>{DRAFT_TEXT.resultsHelp}</p>
              <AcceptForm
                url={`${page}/act`}
                token={draftTokenOf(call.token, id, 'accept')}
                revision={results.revision}
                ids={changed.map((candidate) => candidate.id)}
                reasonMissing={reasonMissing}
              >
                <ChangedResults changed={changed} selectable />
              </AcceptForm>
            </>
          ) : (
            <ChangedResults changed={changed} selectable={false} />
          )}
        </DetailCard>
      )}
    </>
  );
}
