// The versions of 1 drive (R1-29, design §8.3): the names of the drive, the version list with the
// state of each version, and the form "Compare 2 versions". A drive code that does not have the form
// of a drive code gives 404 with no call to the admin group.
import { DetailCard, PageStrip } from '@prb/ui';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import type { ReactElement } from 'react';
import { CompareForm } from '../../../components/drives/CompareForm';
import { LangText, VersionTable } from '../../../components/drives/VersionTable';
import { DRIVE_CODE } from '../../../lib/admin-api.server';
import { loadedValue, metadataNotFound, readVersions } from '../../../lib/drive-page.server';
import { DRIVE_TEXT } from '../../../lib/messages';
import { PDF_TEXT, officialPdfPath } from '../../../lib/official-pdf-view';

type Params = Promise<{ code: string }>;

// A drive that is not found has the title of not-found.tsx: the metadata calls notFound(). The
// metadata and the page use the same answer (readVersions).
export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
  const { code } = await params;
  if (!DRIVE_CODE.test(code)) notFound();
  metadataNotFound((await readVersions(`/drives/${code}`, code)).loaded);
  return { title: DRIVE_TEXT.versionsTitle };
}

export default async function DrivePage({ params }: { params: Params }): Promise<ReactElement> {
  const { code } = await params;
  if (!DRIVE_CODE.test(code)) notFound();
  const path = `/drives/${code}`;
  const list = loadedValue((await readVersions(path, code)).loaded, path);
  const numbers = list.versions.map((entry) => entry.version);
  const highest = numbers[0];
  const from =
    list.publishedVersion !== null && list.publishedVersion !== highest
      ? list.publishedVersion
      : numbers[1];
  return (
    <>
      <PageStrip
        title={list.names?.en ?? code}
        meta={DRIVE_TEXT.driveMeta(code)}
        actions={[{ label: PDF_TEXT.link, href: officialPdfPath(code), variant: 'secondary' }]}
      />
      {list.names === null ? null : (
        <p>
          <LangText text={list.names.bn} />
        </p>
      )}
      <p>{DRIVE_TEXT.publishedVersion(list.publishedVersion)}</p>
      <VersionTable code={code} versions={list.versions} />
      {numbers.length < 2 ? null : (
        <DetailCard headingId="compare-heading" title={DRIVE_TEXT.compareHeading}>
          <CompareForm code={code} versions={numbers} from={from} to={highest} />
        </DetailCard>
      )}
    </>
  );
}
