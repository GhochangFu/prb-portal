// The drive list of the drive configuration (R1-29, design §8.3, §10): each drive that config.read
// allows for the staff member, with its published version and its version in progress. proxy.ts
// checked the session and the function; the admin group checks the call again and gives only the
// drives of the scope.
import { ConsoleTable, PageStrip, StateBadge } from '@prb/ui';
import type { Metadata } from 'next';
import type { ReactElement, ReactNode } from 'react';
import { LangText } from '../../components/drives/VersionTable';
import { getDrives, type DriveList } from '../../lib/admin-api.server';
import { DRAFT_TEXT } from '../../lib/draft-messages';
import { loadedValue, pageCall } from '../../lib/drive-page.server';
import { stateWord } from '../../lib/drive-view';
import { DRIVE_TEXT } from '../../lib/messages';

export const metadata: Metadata = {
  title: DRIVE_TEXT.listTitle,
};

const PATH = '/drives';

type DriveItem = DriveList['drives'][number];

function nameCell(drive: DriveItem): ReactNode {
  if (drive.names === null) return DRIVE_TEXT.noVersionRecorded;
  return (
    <>
      <LangText text={drive.names.en} />
      <br />
      <LangText text={drive.names.bn} />
    </>
  );
}

function inProgressCell(drive: DriveItem): ReactNode {
  const open = drive.inProgress;
  if (open === null) return DRIVE_TEXT.none;
  return (
    <StateBadge tone="info">
      {DRIVE_TEXT.inProgress(open.version, stateWord(open.state))}
    </StateBadge>
  );
}

export default async function DrivesPage(): Promise<ReactElement> {
  const call = await pageCall(PATH);
  const list = loadedValue(await getDrives(call.token, call.forward), PATH);
  return (
    <>
      <PageStrip
        title={DRIVE_TEXT.listHeading}
        actions={[
          { label: DRAFT_TEXT.listHeading, href: '/drives/config-drafts', variant: 'secondary' },
        ]}
      />
      {list.drives.length === 0 ? (
        <p>{DRIVE_TEXT.noDriveInScope}</p>
      ) : (
        <ConsoleTable
          captionHidden
          caption={DRIVE_TEXT.drivesCaption}
          columns={[
            { key: 'drive', label: DRIVE_TEXT.driveColumn },
            { key: 'name', label: DRIVE_TEXT.nameColumn },
            { key: 'published', label: DRIVE_TEXT.publishedVersionColumn },
            { key: 'progress', label: DRIVE_TEXT.inProgressColumn },
          ]}
          rows={list.drives.map((drive) => ({
            drive: <a href={`/drives/${drive.driveCode}`}>{drive.driveCode}</a>,
            name: nameCell(drive),
            published:
              drive.publishedVersion === null
                ? DRIVE_TEXT.notPublished
                : String(drive.publishedVersion),
            progress: inProgressCell(drive),
          }))}
        />
      )}
    </>
  );
}
