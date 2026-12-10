// The re-check of the applications for a corrigendum (R1-29, design §8.4 corrigendum points 2 and
// 3): the time of the list, the applications that are not eligible now, the fee differences, and
// the count of the applications of another version. A version with no re-check gives 404. The
// approval controls of the PRB admin come in Task 16.
import { PageHeader, formatNumber } from '@prb/ui';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import type { ReactElement } from 'react';
import { RecheckTables, recheckStateWord } from '../../../../../../components/drives/RecheckTables';
import { DRIVE_CODE, VERSION_NUMBER, getRecheck } from '../../../../../../lib/admin-api.server';
import { loadedValue, pageCall } from '../../../../../../lib/drive-page.server';
import { formatIstDateTime } from '../../../../../../lib/drive-view';

export const metadata: Metadata = {
  title: 'Re-check of the applications – WBPRB Admin Console',
};

export default async function RecheckPage({
  params,
}: {
  params: Promise<{ code: string; version: string }>;
}): Promise<ReactElement> {
  const { code, version } = await params;
  if (!DRIVE_CODE.test(code) || !VERSION_NUMBER.test(version)) notFound();
  const versionPath = `/drives/${code}/versions/${version}`;
  const path = `${versionPath}/recheck`;
  const call = await pageCall(path);
  const recheck = loadedValue(await getRecheck(call.token, call.forward, code, version), path);
  return (
    <>
      <PageHeader
        title={`Re-check of the applications for version ${String(recheck.toVersion)}`}
        meta={`Drive ${code}: from version ${String(recheck.fromVersion)} to version ${String(recheck.toVersion)}`}
      />
      <p>{`Checked at ${formatIstDateTime(recheck.madeAt)}`}</p>
      <p>{`State: ${recheckStateWord(recheck.state)}`}</p>
      <p>{`Applications checked: ${formatNumber(recheck.checked)}`}</p>
      <RecheckTables recheck={recheck} />
      <p>
        <a href={versionPath}>{`Go to version ${String(recheck.toVersion)}`}</a>
      </p>
    </>
  );
}
