// The versions of 1 drive (R1-29, design §8.3): the names of the drive, the version list with the
// state of each version, and the form "Compare 2 versions". A drive code that does not have the form
// of a drive code gives 404 with no call to the admin group.
import { PageHeader } from '@prb/ui';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import type { ReactElement } from 'react';
import { CompareForm } from '../../../components/drives/CompareForm';
import { LangText, VersionTable } from '../../../components/drives/VersionTable';
import { DRIVE_CODE, getVersions } from '../../../lib/admin-api.server';
import { loadedValue, pageCall } from '../../../lib/drive-page.server';

export const metadata: Metadata = {
  title: 'Drive versions – WBPRB Admin Console',
};

export default async function DrivePage({
  params,
}: {
  params: Promise<{ code: string }>;
}): Promise<ReactElement> {
  const { code } = await params;
  if (!DRIVE_CODE.test(code)) notFound();
  const path = `/drives/${code}`;
  const call = await pageCall(path);
  const list = loadedValue(await getVersions(call.token, call.forward, code), path);
  const numbers = list.versions.map((entry) => entry.version);
  const highest = numbers[0];
  const from =
    list.publishedVersion !== null && list.publishedVersion !== highest
      ? list.publishedVersion
      : numbers[1];
  return (
    <>
      <PageHeader title={list.names?.en ?? code} meta={`Drive ${code}`} />
      {list.names === null ? null : (
        <p>
          <LangText text={list.names.bn} />
        </p>
      )}
      <p>
        {list.publishedVersion === null
          ? 'Published version: Not published'
          : `Published version: ${String(list.publishedVersion)}`}
      </p>
      <VersionTable code={code} versions={list.versions} />
      {numbers.length < 2 ? null : (
        <section aria-labelledby="compare-heading">
          <h2 id="compare-heading">Compare 2 versions</h2>
          <CompareForm code={code} versions={numbers} from={from} to={highest} />
        </section>
      )}
    </>
  );
}
