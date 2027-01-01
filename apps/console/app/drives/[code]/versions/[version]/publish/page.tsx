// The confirm page of the publish of 1 version (R1-29, design §8.4): "Publish version n of
// <name>?" and the form with the button "Publish", which is sent 1 time only. An approved version
// shows the form; a version that waits for the re-check approval shows the form "Publish again",
// which makes a new list (after recheck_stale, planner decision P1). The form shows only to a staff
// member with config.publish; the admin group decides what is allowed. A drive code or a version
// that does not have its form gives 404 with no call to the admin group.
import { DetailCard, PageStrip } from '@prb/ui';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import type { ReactElement } from 'react';
import { ActionForm } from '../../../../../../components/drives/ActionForm';
import { DRIVE_CODE, VERSION_NUMBER } from '../../../../../../lib/admin-api.server';
import {
  loadedValue,
  metadataNotFound,
  readVersion,
} from '../../../../../../lib/drive-page.server';
import { formTokenOf } from '../../../../../../lib/form-token.server';
import { DRIVE_TEXT, TEXT } from '../../../../../../lib/messages';
import { allowsInDrive } from '../../../../../../lib/navigation';

type Params = Promise<{ code: string; version: string }>;

// A version that is not found has the title of not-found.tsx: the metadata calls notFound(). The
// metadata and the page use the same answer (readVersion).
export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
  const { code, version } = await params;
  if (!DRIVE_CODE.test(code) || !VERSION_NUMBER.test(version)) notFound();
  const path = `/drives/${code}/versions/${version}/publish`;
  metadataNotFound((await readVersion(path, code, version)).loaded);
  return { title: DRIVE_TEXT.publishTitle };
}

export default async function PublishPage({ params }: { params: Params }): Promise<ReactElement> {
  const { code, version } = await params;
  if (!DRIVE_CODE.test(code) || !VERSION_NUMBER.test(version)) notFound();
  const versionPath = `/drives/${code}/versions/${version}`;
  const path = `${versionPath}/publish`;
  const { call, loaded } = await readVersion(path, code, version);
  const view = loadedValue(loaded, path);
  const again = view.state === 'awaiting_recheck';
  const running = view.recheckRun?.state === 'running';
  const canPublish =
    !running &&
    (view.state === 'approved' || again) &&
    call.me !== undefined &&
    allowsInDrive(call.me, 'config.publish', code);
  return (
    <>
      <PageStrip
        title={DRIVE_TEXT.publishQuestion(view.version, view.names?.en ?? code)}
        meta={DRIVE_TEXT.driveMeta(code)}
      />
      {canPublish ? (
        <DetailCard>
          <ActionForm
            url={`${versionPath}/act`}
            action="publish"
            token={formTokenOf(call.token, code, version, 'publish')}
            label={again ? TEXT.publishAgain : TEXT.publish}
          >
            <p>{again ? TEXT.publishAgainExplain : TEXT.publishExplain}</p>
          </ActionForm>
        </DetailCard>
      ) : (
        <p>{running ? TEXT.recheckRunning : TEXT.publishNotNow}</p>
      )}
      <p>
        <a href={versionPath}>{DRIVE_TEXT.goBackToVersion(view.version)}</a>
      </p>
    </>
  );
}
