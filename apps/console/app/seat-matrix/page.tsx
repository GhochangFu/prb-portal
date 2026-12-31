// The page of the menu item "Seat matrix" (R1-108, design §10): the open and the sent configuration
// drafts, each with the link to its seat matrix. Only for a super admin: proxy.ts checked the role,
// and the admin group checks it again and writes the audit event of the read.
import { ConsoleTable, EmptyState, PageStrip, StateBadge } from '@prb/ui';
import type { Metadata } from 'next';
import { forbidden } from 'next/navigation';
import type { ReactElement } from 'react';
import '../../components/drive-drafts/drive-drafts.css';
import { LangText } from '../../components/drives/VersionTable';
import { getDrafts } from '../../lib/admin-api.server';
import { DRAFT_TEXT } from '../../lib/draft-messages';
import { canWriteDrafts } from '../../lib/draft-view';
import { loadedValue, pageCall } from '../../lib/drive-page.server';
import { formatIstDateTime } from '../../lib/drive-view';
import { draftTone } from '../../lib/state-tone';

const PATH = '/seat-matrix';

export const metadata: Metadata = { title: DRAFT_TEXT.pageTitle(DRAFT_TEXT.seatMatrix) };

export default async function SeatMatrixListPage(): Promise<ReactElement> {
  const call = await pageCall(PATH);
  if (!canWriteDrafts(call.me)) forbidden();
  const { drafts } = loadedValue(await getDrafts(call.token, call.forward), PATH);
  if (drafts.length === 0) {
    return (
      <>
        <PageStrip title={DRAFT_TEXT.seatMatrix} />
        <EmptyState title={DRAFT_TEXT.emptyTitle} body={DRAFT_TEXT.startHelp} headingLevel={2} />
      </>
    );
  }
  return (
    <>
      <PageStrip title={DRAFT_TEXT.seatMatrix} lead={DRAFT_TEXT.seatListLead} />
      <p>{DRAFT_TEXT.seatListClosed}</p>
      <p>{DRAFT_TEXT.startHelp}</p>
      <ConsoleTable
        caption={DRAFT_TEXT.listHeading}
        columns={[
          { key: 'drive', label: DRAFT_TEXT.driveColumn },
          { key: 'name', label: DRAFT_TEXT.nameColumn },
          { key: 'version', label: DRAFT_TEXT.versionLabel },
          { key: 'state', label: DRAFT_TEXT.state },
          { key: 'changed', label: DRAFT_TEXT.lastChange },
        ]}
        rows={drafts.map((draft) => ({
          drive: <a href={`/drives/config-drafts/${draft.id}/seat-matrix`}>{draft.driveCode}</a>,
          name: (
            <>
              <LangText text={draft.names.en} />
              <br />
              <LangText text={draft.names.bn} />
            </>
          ),
          version: String(draft.version),
          state: (
            <StateBadge tone={draftTone(draft.state)}>{DRAFT_TEXT.states[draft.state]}</StateBadge>
          ),
          changed: formatIstDateTime(draft.updatedAt),
        }))}
        captionHidden
      />
    </>
  );
}
