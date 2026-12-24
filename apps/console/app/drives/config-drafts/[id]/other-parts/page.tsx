// The parts of a configuration draft that the console shows but cannot change (R1-108): the rules,
// the form fields, the documents, the declarations and the seat matrix.
import { PageHeader } from '@prb/ui';
import type { Metadata } from 'next';
import type { ReactElement } from 'react';
import { OtherParts } from '../../../../../components/drive-drafts/OtherParts';
import { DRAFT_TEXT } from '../../../../../lib/draft-messages';
import { draftIdOfPath, readDraft } from '../../../../../lib/draft-page.server';
import { loadedValue, metadataNotFound } from '../../../../../lib/drive-page.server';

type Params = Promise<{ id: string }>;

const pathOf = (id: string): string => `/drives/config-drafts/${id}/other-parts`;

export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
  const id = draftIdOfPath((await params).id);
  metadataNotFound((await readDraft(pathOf(id), id)).loaded);
  return { title: DRAFT_TEXT.pageTitle(DRAFT_TEXT.otherPartsHeading) };
}

export default async function OtherPartsPage({
  params,
}: {
  params: Params;
}): Promise<ReactElement> {
  const id = draftIdOfPath((await params).id);
  const path = pathOf(id);
  const draft = loadedValue((await readDraft(path, id)).loaded, path);
  return (
    <>
      <PageHeader
        title={DRAFT_TEXT.otherPartsHeading}
        meta={DRAFT_TEXT.draftHeading(draft.driveCode)}
      />
      <p>
        <a href={`/drives/config-drafts/${id}`}>{DRAFT_TEXT.backToDraftPage}</a>
      </p>
      <p>{DRAFT_TEXT.otherPartsRule}</p>
      <OtherParts parts={draft.otherParts} />
    </>
  );
}
