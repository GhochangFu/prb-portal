// 1 configuration draft (R1-108): its source, its last writer, the check, the basic data and the
// links to the seat matrix, to the changed results, to the send and to the parts that a technical
// person must change. It also shows the state of the newest send. A writer of an open
// draft gets the forms, each other reader the values as text. The drive code never changes
// (decision P5). The admin group checks the role again and writes the audit event of the read. The
// notice of an action comes from the query (a closed list). With check=1 the page also runs the
// check of the present state.
import { Button, DetailCard, DetailGrid, PageStrip } from '@prb/ui';
import type { Metadata } from 'next';
import type { ReactElement, ReactNode } from 'react';
import { CheckResult, type ShownCheck } from '../../../../components/drive-drafts/CheckResult';
import type { DraftFormFrame } from '../../../../components/drive-drafts/DraftForm';
import { DraftForms } from '../../../../components/drive-drafts/DraftForms';
import { DraftNotice } from '../../../../components/drive-drafts/DraftNotice';
import { Corrigendum, DraftWarnings } from '../../../../components/drive-drafts/DraftPoints';
import { NewerVersion } from '../../../../components/drive-drafts/NewerVersion';
import { ReadOnlyBasic } from '../../../../components/drive-drafts/ReadOnlyBasic';
import { RequestState } from '../../../../components/drive-drafts/RequestState';
import { LangText } from '../../../../components/drives/VersionTable';
import { DRAFT_TEXT } from '../../../../lib/draft-messages';
import { draftIdOfPath, readDraft, readShownCheck } from '../../../../lib/draft-page.server';
import {
  canWriteDrafts,
  readDraftNotice,
  type DraftAction,
  type DraftView,
} from '../../../../lib/draft-view';
import { loadedValue, metadataNotFound } from '../../../../lib/drive-page.server';
import { formatIstDateTime } from '../../../../lib/drive-view';
import { draftTokenOf } from '../../../../lib/form-token.server';
import type { SearchParams } from '../../../../lib/search-params';

type Params = Promise<{ id: string }>;

type Query = Awaited<SearchParams>;

// The page runs the check only for an open draft and with check=1.
function shownCheck(path: string, draft: DraftView, query: Query): Promise<ShownCheck> {
  return query.check === '1' && draft.state === 'open'
    ? readShownCheck(path, draft)
    : Promise.resolve({ kind: 'none' });
}

export async function generateMetadata({
  params,
  searchParams,
}: {
  params: Params;
  searchParams: SearchParams;
}): Promise<Metadata> {
  const id = draftIdOfPath((await params).id);
  const path = `/drives/config-drafts/${id}`;
  const { loaded } = await readDraft(path, id);
  metadataNotFound(loaded);
  if (loaded.status !== 'ok') return { title: DRAFT_TEXT.pageTitle(DRAFT_TEXT.listHeading) };
  const shown = await shownCheck(path, loaded.value, await searchParams);
  const prefix =
    shown.kind === 'result' && shown.check.errors.length > 0 ? DRAFT_TEXT.errorPrefix : '';
  const name = DRAFT_TEXT.draftHeading(loaded.value.driveCode);
  return { title: `${prefix}${DRAFT_TEXT.pageTitle(name)}` };
}

function detailRows(draft: DraftView): { label: string; value: ReactNode }[] {
  const { source, updatedBy } = draft;
  // The last change of a discarded draft is the discard.
  const gone = draft.state === 'discarded';
  return [
    { label: DRAFT_TEXT.driveCodeLabel, value: draft.driveCode },
    { label: DRAFT_TEXT.versionLabel, value: String(draft.version) },
    { label: DRAFT_TEXT.revision, value: String(draft.revision) },
    { label: DRAFT_TEXT.sourceLabel, value: DRAFT_TEXT.sourceOf(source.driveCode, source.version) },
    { label: DRAFT_TEXT.state, value: DRAFT_TEXT.states[draft.state] },
    {
      label: gone ? DRAFT_TEXT.discardedBy : DRAFT_TEXT.lastWriter,
      value: <LangText text={updatedBy.name || DRAFT_TEXT.unknown} />,
    },
    {
      label: gone ? DRAFT_TEXT.discardedOn : DRAFT_TEXT.lastChange,
      value: formatIstDateTime(draft.updatedAt),
    },
  ];
}

export default async function DraftPage({
  params,
  searchParams,
}: {
  params: Params;
  searchParams: SearchParams;
}): Promise<ReactElement> {
  const id = draftIdOfPath((await params).id);
  const path = `/drives/config-drafts/${id}`;
  const { call, loaded } = await readDraft(path, id);
  const draft = loadedValue(loaded, path);
  const query = await searchParams;
  const notice = readDraftNotice(query);
  const shown = await shownCheck(path, draft, query);
  const editable = canWriteDrafts(call.me) && draft.state === 'open';
  const token = (action: DraftAction): string => draftTokenOf(call.token, id, action);
  const tokens: DraftFormFrame['tokens'] = {
    names: token('names'),
    dates: token('dates'),
    'edit-window': token('edit-window'),
    posts: token('posts'),
    fees: token('fees'),
  };
  // The form of a part shows the notice of its save.
  const inForm = editable && Object.keys(tokens).some((part) => notice === `${part}-saved`);
  return (
    <>
      <PageStrip title={DRAFT_TEXT.draftHeading(draft.driveCode)} />
      {notice === undefined || inForm ? null : <DraftNotice notice={notice} />}
      <p>
        <a href="/drives/config-drafts">{DRAFT_TEXT.backToList}</a>
      </p>
      <RequestState
        draft={draft}
        now={new Date()}
        cancelToken={canWriteDrafts(call.me) ? token('cancel') : null}
      />
      <NewerVersion draft={draft} moveToken={editable ? token('next-version') : null} />
      <DraftWarnings warnings={draft.warnings} />
      <DetailCard title={DRAFT_TEXT.detailsHeading} rows={detailRows(draft)} />
      {draft.version > 1 ? <Corrigendum /> : null}
      {draft.state === 'open' ? (
        <CheckResult
          path={path}
          draftPath={path}
          shown={shown}
          opensAt={draft.basic.opensAt}
          editable={editable}
        />
      ) : null}
      {editable ? (
        <DraftForms
          basic={draft.basic}
          frame={{
            url: `${path}/act`,
            revision: draft.revision,
            tokens,
            notice,
            errors: shown.kind === 'result' ? shown.errors.fields : [],
          }}
        />
      ) : (
        <ReadOnlyBasic basic={draft.basic} />
      )}
      <DetailGrid>
        <DetailCard headingId="seat-matrix-heading" title={DRAFT_TEXT.seatMatrix}>
          <p>
            <Button variant="secondary" href={`${path}/seat-matrix`}>
              {DRAFT_TEXT.seatMatrixLink}
            </Button>
          </p>
        </DetailCard>
        <DetailCard headingId="other-parts-heading" title={DRAFT_TEXT.otherPartsHeading}>
          <p>{DRAFT_TEXT.otherPartsRule}</p>
          <p>
            <Button variant="secondary" href={`${path}/other-parts`}>
              {DRAFT_TEXT.otherPartsLink}
            </Button>
          </p>
        </DetailCard>
        {draft.state === 'open' ? (
          <DetailCard headingId="next-steps-heading" title={DRAFT_TEXT.nextStepsHeading}>
            <ul className="rb-console-buttons">
              <li>
                <Button variant="secondary" href={`${path}/results`}>
                  {DRAFT_TEXT.resultsLink}
                </Button>
              </li>
              <li>
                <Button variant="secondary" href={`${path}/send`}>
                  {DRAFT_TEXT.sendLink}
                </Button>
              </li>
            </ul>
          </DetailCard>
        ) : null}
      </DetailGrid>
      {editable ? (
        <p>
          <Button variant="secondary" href={`${path}/discard`}>
            {DRAFT_TEXT.discardLink}
          </Button>
        </p>
      ) : null}
    </>
  );
}
