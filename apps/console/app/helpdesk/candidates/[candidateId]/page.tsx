// The helpdesk detail of 1 candidate (R1-25, design §11.2 item 4): the name and the mark "Read
// only", the link "New search", the profile (a generic walk over the profile view: a new key of
// R1-61 shows with no change), the applications of the candidate summary, and the files of each
// application as plain links to the file route of the console, and the contact change requests
// (R1-105, only to read). The page changes no data and holds
// no signed link. An ID that is not a candidate ID gives 404 with no call; the admin group checks
// the session and helpdesk.search again, writes the audit event of the read, and answers 404 for a
// candidate that the staff member cannot see.
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { cache, type ReactElement } from 'react';
import { HistoryTable } from '../../../../components/contact/HistoryTable';
import { ApplicationTable } from '../../../../components/helpdesk/ApplicationTable';
import { FileList } from '../../../../components/helpdesk/FileList';
import { ProfileView } from '../../../../components/helpdesk/ProfileView';
import { getHelpdeskCandidate } from '../../../../lib/admin-api.server';
import { loadedValue, metadataNotFound, pageCall } from '../../../../lib/drive-page.server';
import { CANDIDATE_ID, candidateName } from '../../../../lib/helpdesk-view';
import { HELPDESK_TEXT } from '../../../../lib/messages';
import { langOf } from '../../../../lib/navigation';

type Params = Promise<{ candidateId: string }>;

// The candidate for the page: 1 call to the admin group for each request (generateMetadata and the
// page use the same answer).
const readCandidate = cache(async (id: string) => {
  const path = `/helpdesk/candidates/${id}`;
  const call = await pageCall(path);
  return { path, loaded: await getHelpdeskCandidate(call.token, call.forward, id) };
});

export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
  const { candidateId } = await params;
  if (!CANDIDATE_ID.test(candidateId)) notFound();
  const { loaded } = await readCandidate(candidateId.toLowerCase());
  metadataNotFound(loaded);
  return loaded.status === 'ok'
    ? { title: HELPDESK_TEXT.candidateTitle(loaded.value.registrationNo) }
    : {};
}

export default async function HelpdeskCandidatePage({
  params,
}: {
  params: Params;
}): Promise<ReactElement> {
  const { candidateId } = await params;
  if (!CANDIDATE_ID.test(candidateId)) notFound();
  const id = candidateId.toLowerCase();
  const { path, loaded } = await readCandidate(id);
  const candidate = loadedValue(loaded, path);
  const name = candidateName(candidate.profile) ?? candidate.registrationNo;
  return (
    <>
      <div className="rb-pagehead helpdesk-detail-head">
        <div>
          <h1 lang={langOf(name)}>{name}</h1>
          <p className="rb-pagehead-meta">
            <span className="rb-badge rb-badge-neutral">{HELPDESK_TEXT.readOnly}</span>
          </p>
        </div>
      </div>
      <p>
        <a href="/helpdesk">{HELPDESK_TEXT.newSearch}</a>
      </p>
      <section>
        <h2>{HELPDESK_TEXT.profileHeading}</h2>
        <ProfileView profile={candidate.profile} />
      </section>
      {/* No name on the sections: the table region of DataTable has its caption as its name, and
          2 landmarks with 1 name break the axe rule landmark-unique. */}
      <section>
        <h2>{HELPDESK_TEXT.applicationsHeading}</h2>
        <ApplicationTable applications={candidate.applications} />
      </section>
      {candidate.applications.map((application) => (
        <section key={application.driveCode}>
          <h2>{HELPDESK_TEXT.filesHeading(application.driveCode)}</h2>
          <FileList candidateId={id} driveCode={application.driveCode} files={application.files} />
        </section>
      ))}
      <HistoryTable requests={candidate.contactRequests} />
    </>
  );
}
