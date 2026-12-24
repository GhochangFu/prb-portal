// The open configuration drafts (R1-108), the newest change first. The admin group checks the role
// again and writes the audit event of the read. The notice (a discarded draft) comes from the query
// (a closed list).
import { DataTable, EmptyState, PageHeader } from '@prb/ui';
import type { Metadata } from 'next';
import type { ReactElement, ReactNode } from 'react';
import '../../../components/drive-drafts/drive-drafts.css';
import { DraftNotice } from '../../../components/drive-drafts/DraftNotice';
import { LangText } from '../../../components/drives/VersionTable';
import { getDrafts } from '../../../lib/admin-api.server';
import { DRAFT_TEXT } from '../../../lib/draft-messages';
import { canWriteDrafts, readDraftNotice, type DraftSummary } from '../../../lib/draft-view';
import { loadedValue, pageCall } from '../../../lib/drive-page.server';
import { formatIstDateTime } from '../../../lib/drive-view';
import { DRIVE_TEXT } from '../../../lib/messages';
import type { SearchParams } from '../../../lib/search-params';

export const metadata: Metadata = {
  title: DRAFT_TEXT.pageTitle(DRAFT_TEXT.listHeading),
};

const PATH = '/drives/config-drafts';

function rowOf(draft: DraftSummary): Record<string, ReactNode> {
  return {
    drive: <a href={`${PATH}/${draft.id}`}>{draft.driveCode}</a>,
    name: (
      <>
        <LangText text={draft.names.en} />
        <br />
        <LangText text={draft.names.bn} />
      </>
    ),
    version: String(draft.version),
    source: DRAFT_TEXT.sourceOf(draft.source.driveCode, draft.source.version),
    writer: <LangText text={draft.updatedBy.name || DRAFT_TEXT.unknown} />,
    changed: formatIstDateTime(draft.updatedAt),
  };
}

export default async function DraftsPage({
  searchParams,
}: {
  searchParams: SearchParams;
}): Promise<ReactElement> {
  const call = await pageCall(PATH);
  const { drafts } = loadedValue(await getDrafts(call.token, call.forward), PATH);
  const notice = readDraftNotice(await searchParams);
  const help = canWriteDrafts(call.me) ? DRAFT_TEXT.startHelp : DRAFT_TEXT.readHelp;
  return (
    <>
      <PageHeader title={DRAFT_TEXT.listHeading} />
      {notice === undefined ? null : <DraftNotice notice={notice} />}
      <p>
        <a href="/drives">{DRIVE_TEXT.driveLink}</a>
      </p>
      {drafts.length === 0 ? (
        <EmptyState title={DRAFT_TEXT.emptyTitle} body={help} headingLevel={2} />
      ) : (
        <>
          <p>{help}</p>
          <div className="draft-list-text">
            <DataTable
              caption={DRAFT_TEXT.listCaption}
              columns={[
                { key: 'drive', label: DRAFT_TEXT.driveColumn },
                { key: 'name', label: DRAFT_TEXT.nameColumn },
                { key: 'version', label: DRAFT_TEXT.versionLabel },
                { key: 'source', label: DRAFT_TEXT.sourceLabel },
                { key: 'writer', label: DRAFT_TEXT.lastWriter },
                { key: 'changed', label: DRAFT_TEXT.lastChange },
              ]}
              rows={drafts.map(rowOf)}
              stackOnPhone
            />
          </div>
        </>
      )}
    </>
  );
}
