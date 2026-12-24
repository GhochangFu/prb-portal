// 1 configuration draft (R1-108): its source, its last writer, the basic data and the link to the
// parts that a technical person must change. The drive code never changes (decision P5). The admin
// group checks the role again and writes the audit event of the read. The notice of an action comes
// from the query (a closed list).
import { PageHeader, ReviewList } from '@prb/ui';
import type { Metadata } from 'next';
import type { ReactElement, ReactNode } from 'react';
import { DraftNotice } from '../../../../components/drive-drafts/DraftNotice';
import { ReadOnlyBasic } from '../../../../components/drive-drafts/ReadOnlyBasic';
import { LangText } from '../../../../components/drives/VersionTable';
import { DRAFT_TEXT } from '../../../../lib/draft-messages';
import { draftIdOfPath, readDraft } from '../../../../lib/draft-page.server';
import { readDraftNotice, type DraftView } from '../../../../lib/draft-view';
import { loadedValue, metadataNotFound } from '../../../../lib/drive-page.server';
import { formatIstDateTime } from '../../../../lib/drive-view';
import type { SearchParams } from '../../../../lib/search-params';

type Params = Promise<{ id: string }>;

export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
  const id = draftIdOfPath((await params).id);
  const { loaded } = await readDraft(`/drives/config-drafts/${id}`, id);
  metadataNotFound(loaded);
  const name =
    loaded.status === 'ok'
      ? DRAFT_TEXT.draftHeading(loaded.value.driveCode)
      : DRAFT_TEXT.listHeading;
  return { title: DRAFT_TEXT.pageTitle(name) };
}

function detailRows(draft: DraftView): { label: string; value: ReactNode }[] {
  const { source, updatedBy } = draft;
  return [
    { label: DRAFT_TEXT.driveCodeLabel, value: draft.driveCode },
    { label: DRAFT_TEXT.versionLabel, value: String(draft.version) },
    { label: DRAFT_TEXT.sourceLabel, value: DRAFT_TEXT.sourceOf(source.driveCode, source.version) },
    { label: DRAFT_TEXT.state, value: DRAFT_TEXT.states[draft.state] },
    {
      label: DRAFT_TEXT.lastWriter,
      value: <LangText text={updatedBy.name || DRAFT_TEXT.unknown} />,
    },
    { label: DRAFT_TEXT.lastChange, value: formatIstDateTime(draft.updatedAt) },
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
  const { loaded } = await readDraft(path, id);
  const draft = loadedValue(loaded, path);
  const notice = readDraftNotice(await searchParams);
  return (
    <>
      <PageHeader title={DRAFT_TEXT.draftHeading(draft.driveCode)} />
      {notice === undefined ? null : <DraftNotice notice={notice} />}
      <p>
        <a href="/drives/config-drafts">{DRAFT_TEXT.backToList}</a>
      </p>
      <ReviewList title={DRAFT_TEXT.detailsHeading} rows={detailRows(draft)} locked />
      <ReadOnlyBasic basic={draft.basic} />
      <section aria-labelledby="other-parts-heading">
        <h2 id="other-parts-heading">{DRAFT_TEXT.otherPartsHeading}</h2>
        <p>{DRAFT_TEXT.otherPartsRule}</p>
        <p>
          <a href={`${path}/other-parts`}>{DRAFT_TEXT.otherPartsLink}</a>
        </p>
      </section>
    </>
  );
}
