// The page that discards a configuration draft (R1-108): only for a super admin, with a reason. The
// admin group checks the role, the reason and the revision again. After a missing reason the query
// has a code of a closed list, never the typed text.
import { Notice, PageHeader } from '@prb/ui';
import type { Metadata } from 'next';
import { forbidden } from 'next/navigation';
import type { ReactElement } from 'react';
import { ReasonForm } from '../../../../../components/drives/ReasonForm';
import { DRAFT_TEXT } from '../../../../../lib/draft-messages';
import { draftIdOfPath, readDraft } from '../../../../../lib/draft-page.server';
import { canWriteDrafts } from '../../../../../lib/draft-view';
import { loadedValue, metadataNotFound, pageCall } from '../../../../../lib/drive-page.server';
import { draftTokenOf } from '../../../../../lib/form-token.server';
import type { SearchParams } from '../../../../../lib/search-params';

type Params = Promise<{ id: string }>;

const pathOf = (id: string): string => `/drives/config-drafts/${id}/discard`;

// The act route sends only this error to the page: a longer reason gets the plain page.
const errorOf = (query: Awaited<SearchParams>): 'reason_required' | undefined =>
  query.error === 'reason_required' ? 'reason_required' : undefined;

export async function generateMetadata({
  params,
  searchParams,
}: {
  params: Params;
  searchParams: SearchParams;
}): Promise<Metadata> {
  const id = draftIdOfPath((await params).id);
  const title = DRAFT_TEXT.pageTitle(DRAFT_TEXT.discardLink);
  if (!canWriteDrafts((await pageCall(pathOf(id))).me)) return { title };
  const { loaded } = await readDraft(pathOf(id), id);
  metadataNotFound(loaded);
  // "Error: " only when the page shows the form with the error.
  const error =
    errorOf(await searchParams) !== undefined &&
    loaded.status === 'ok' &&
    loaded.value.state === 'open';
  return { title: `${error ? DRAFT_TEXT.errorPrefix : ''}${title}` };
}

export default async function DraftDiscardPage({
  params,
  searchParams,
}: {
  params: Params;
  searchParams: SearchParams;
}): Promise<ReactElement> {
  const id = draftIdOfPath((await params).id);
  const path = pathOf(id);
  if (!canWriteDrafts((await pageCall(path)).me)) forbidden();
  const { call, loaded } = await readDraft(path, id);
  const draft = loadedValue(loaded, path);
  const open = draft.state === 'open';
  return (
    <>
      <PageHeader
        title={DRAFT_TEXT.discardLink}
        meta={DRAFT_TEXT.draftHeading(draft.driveCode)}
        {...(open ? { lead: DRAFT_TEXT.discardLead } : {})}
      />
      <p>
        <a href={`/drives/config-drafts/${id}`}>{DRAFT_TEXT.backToDraftPage}</a>
      </p>
      {open ? (
        // In a box, not a direct child of <main>: the form then has the width of the other forms.
        <div>
          <ReasonForm
            url={`/drives/config-drafts/${id}/act`}
            action="discard"
            token={draftTokenOf(call.token, id, 'discard')}
            revision={draft.revision}
            id="discard-reason"
            label={DRAFT_TEXT.discardButton}
            fieldLabel={DRAFT_TEXT.reason}
            hint={DRAFT_TEXT.discardReasonHint}
            required
            requiredMessage={DRAFT_TEXT.reasonErrors.reason_required}
            variant="danger"
            serverError={errorOf(await searchParams)}
          />
        </div>
      ) : (
        <Notice tone="warning">{DRAFT_TEXT.discardClosed}</Notice>
      )}
    </>
  );
}
