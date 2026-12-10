// 1 version of the configuration of a drive (R1-29, design §8.3, §8.4): the state, the persons of
// the 2-person publish, the content hash, the reason of a refusal, the result of the stored test
// candidates and a link to the re-check of the applications. A drive code or a version that does
// not have its form gives 404 with no call to the admin group. The action controls come in Task 16.
import { PageHeader, ReviewList } from '@prb/ui';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import type { ReactElement, ReactNode } from 'react';
import { recheckStateWord } from '../../../../../components/drives/RecheckTables';
import { TestCandidateTable } from '../../../../../components/drives/TestCandidateTable';
import { LangText, PersonName } from '../../../../../components/drives/VersionTable';
import {
  DRIVE_CODE,
  VERSION_NUMBER,
  getVersion,
  type PersonView,
  type VersionView,
} from '../../../../../lib/admin-api.server';
import { loadedValue, pageCall } from '../../../../../lib/drive-page.server';
import { formatIstDateTime, stateWord } from '../../../../../lib/drive-view';

export const metadata: Metadata = {
  title: 'Configuration version – WBPRB Admin Console',
};

// A person of a step and the time of the step.
function step(person: PersonView | null, at: string | null): ReactNode {
  if (person === null) return <PersonName person={null} />;
  return (
    <>
      <PersonName person={person} />
      {at === null ? null : `, ${formatIstDateTime(at)}`}
    </>
  );
}

function detailRows(view: VersionView): { label: string; value: ReactNode }[] {
  return [
    { label: 'State', value: stateWord(view.state) },
    { label: 'Recorded', value: formatIstDateTime(view.recordedAt) },
    { label: 'Prepared by', value: step(view.preparedBy, view.preparedAt) },
    { label: 'Approved or refused by', value: step(view.decidedBy, view.decidedAt) },
    ...(view.refusalReason === null
      ? []
      : [{ label: 'Reason for the refusal', value: <LangText text={view.refusalReason} /> }]),
    { label: 'Published by', value: step(view.publishedBy, view.publishedAt) },
    { label: 'Content hash', value: <code>{view.contentHash}</code> },
  ];
}

export default async function VersionPage({
  params,
}: {
  params: Promise<{ code: string; version: string }>;
}): Promise<ReactElement> {
  const { code, version } = await params;
  if (!DRIVE_CODE.test(code) || !VERSION_NUMBER.test(version)) notFound();
  const path = `/drives/${code}/versions/${version}`;
  const call = await pageCall(path);
  const view = loadedValue(await getVersion(call.token, call.forward, code, version), path);
  const { recheck } = view;
  return (
    <>
      <PageHeader title={`Version ${String(view.version)}`} meta={view.names?.en ?? code} />
      <p>
        <a href={`/drives/${code}`}>All versions of this drive</a>
      </p>
      <ReviewList title="Version details" rows={detailRows(view)} locked />
      <section aria-labelledby="candidates-heading">
        <h2 id="candidates-heading">Test candidates</h2>
        <TestCandidateTable report={view.testCandidates} />
      </section>
      {recheck === null ? null : (
        <section aria-labelledby="recheck-heading">
          <h2 id="recheck-heading">Re-check of the applications</h2>
          <p>
            {`State: ${recheckStateWord(recheck.state)}. Checked at ${formatIstDateTime(recheck.madeAt)}.`}
          </p>
          <p>
            <a href={`${path}/recheck`}>View the re-check of the applications</a>
          </p>
        </section>
      )}
    </>
  );
}
