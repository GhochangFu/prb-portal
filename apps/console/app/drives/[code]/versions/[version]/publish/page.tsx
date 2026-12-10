// The confirm page of the publish of 1 version (R1-29, design §8.4): "Publish version n of
// <name>?" and the form with the button "Publish", which is sent 1 time only. Only an approved
// version shows the form, and only to a staff member with config.publish; the admin group decides
// what is allowed. A drive code or a version that does not have its form gives 404 with no call to
// the admin group.
import { PageHeader } from '@prb/ui';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import type { ReactElement } from 'react';
import { ActionForm } from '../../../../../../components/drives/ActionForm';
import { DRIVE_CODE, VERSION_NUMBER, getVersion } from '../../../../../../lib/admin-api.server';
import { loadedValue, pageCall } from '../../../../../../lib/drive-page.server';
import { formTokenOf } from '../../../../../../lib/form-token.server';
import { TEXT } from '../../../../../../lib/messages';
import { allowsInDrive } from '../../../../../../lib/navigation';

export const metadata: Metadata = {
  title: 'Publish a configuration version – WBPRB Admin Console',
};

export default async function PublishPage({
  params,
}: {
  params: Promise<{ code: string; version: string }>;
}): Promise<ReactElement> {
  const { code, version } = await params;
  if (!DRIVE_CODE.test(code) || !VERSION_NUMBER.test(version)) notFound();
  const versionPath = `/drives/${code}/versions/${version}`;
  const path = `${versionPath}/publish`;
  const call = await pageCall(path);
  const view = loadedValue(await getVersion(call.token, call.forward, code, version), path);
  const canPublish =
    view.state === 'approved' &&
    call.me !== undefined &&
    allowsInDrive(call.me, 'config.publish', code);
  return (
    <>
      <PageHeader
        title={`Publish version ${String(view.version)} of ${view.names?.en ?? code}?`}
        meta={`Drive ${code}`}
      />
      {canPublish ? (
        <ActionForm
          url={`${versionPath}/act`}
          action="publish"
          token={formTokenOf(call.token, code, version)}
          label={TEXT.publish}
        >
          <p>{TEXT.publishExplain}</p>
        </ActionForm>
      ) : (
        <p>{TEXT.publishNotNow}</p>
      )}
      <p>
        <a href={versionPath}>{`Go back to version ${String(view.version)}`}</a>
      </p>
    </>
  );
}
