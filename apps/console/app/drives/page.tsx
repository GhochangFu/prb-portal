// The drive list of the drive configuration (R1-29, design §8.3, §10): each drive that config.read
// allows for the staff member, with its published version and its version in progress. proxy.ts
// checked the session and the function; the admin group checks the call again and gives only the
// drives of the scope.
import { DataTable, PageHeader } from '@prb/ui';
import type { Metadata } from 'next';
import type { ReactElement, ReactNode } from 'react';
import { LangText } from '../../components/drives/VersionTable';
import { getDrives, type DriveList } from '../../lib/admin-api.server';
import { loadedValue, pageCall } from '../../lib/drive-page.server';
import { stateWord } from '../../lib/drive-view';

export const metadata: Metadata = {
  title: 'Drive configuration – WBPRB Admin Console',
};

const PATH = '/drives';

type DriveItem = DriveList['drives'][number];

function nameCell(drive: DriveItem): ReactNode {
  if (drive.names === null) return 'No version recorded';
  return (
    <>
      <LangText text={drive.names.en} />
      <br />
      <LangText text={drive.names.bn} />
    </>
  );
}

function inProgressText(drive: DriveItem): string {
  const open = drive.inProgress;
  return open === null ? 'None' : `Version ${String(open.version)}: ${stateWord(open.state)}`;
}

export default async function DrivesPage(): Promise<ReactElement> {
  const call = await pageCall(PATH);
  const list = loadedValue(await getDrives(call.token, call.forward), PATH);
  return (
    <>
      <PageHeader title="Drive configuration" />
      {list.drives.length === 0 ? (
        <p>No drive is in your scope.</p>
      ) : (
        <DataTable
          caption="Drives"
          columns={[
            { key: 'drive', label: 'Drive' },
            { key: 'name', label: 'Name' },
            { key: 'published', label: 'Published version' },
            { key: 'progress', label: 'Version in progress' },
          ]}
          rows={list.drives.map((drive) => ({
            drive: <a href={`/drives/${drive.driveCode}`}>{drive.driveCode}</a>,
            name: nameCell(drive),
            published:
              drive.publishedVersion === null ? 'Not published' : String(drive.publishedVersion),
            progress: inProgressText(drive),
          }))}
        />
      )}
    </>
  );
}
