// The files of 1 application of the helpdesk detail (R1-25, planner decision P9): each checked
// file is a plain `a` to the file route of the console (/helpdesk/candidates/<id>/files/<drive>/
// <slot>, Task 12), never next/link (a prefetch would ask for a link and write an audit event with
// no action of a person) and never a signed link: the page holds no link of the store, and no
// file loads with the page (no img). The photo and the signature open in a new tab; a document
// opens as a download (the signed link of the route has the attachment disposition). No file:
// "No files". files null (the drive database did not answer, P7): the text of an unreachable
// drive, not an error page.
import type { ReactElement, ReactNode } from 'react';
import type { HelpdeskFile } from '../../lib/admin-api.server';
import { CANDIDATE_ID, FILE_DRIVE_CODE, SLOT, fileLinkText } from '../../lib/helpdesk-view';
import { HELPDESK_TEXT } from '../../lib/messages';
import './helpdesk-detail.css';

// The link of 1 file; a value of a bad form gives the text with no link.
function FileLink({
  candidateId,
  driveCode,
  file,
}: {
  candidateId: string;
  driveCode: string;
  file: HelpdeskFile;
}): ReactNode {
  const text = fileLinkText(file);
  if (
    !CANDIDATE_ID.test(candidateId) ||
    !FILE_DRIVE_CODE.test(driveCode) ||
    !SLOT.test(file.slot)
  ) {
    return text;
  }
  const href = `/helpdesk/candidates/${candidateId.toLowerCase()}/files/${driveCode}/${file.slot}`;
  if (file.slot === 'photo' || file.slot === 'signature') {
    return (
      <a href={href} target="_blank" rel="noopener noreferrer">
        {text}
      </a>
    );
  }
  return <a href={href}>{text}</a>;
}

export function FileList({
  candidateId,
  driveCode,
  files,
}: {
  candidateId: string;
  driveCode: string;
  files: readonly HelpdeskFile[] | null;
}): ReactElement {
  if (files === null) return <p>{HELPDESK_TEXT.filesUnavailable(driveCode)}</p>;
  if (files.length === 0) return <p>{HELPDESK_TEXT.noFiles}</p>;
  return (
    <ul className="helpdesk-detail-files">
      {files.map((file) => (
        <li key={file.slot}>
          <FileLink candidateId={candidateId} driveCode={driveCode} file={file} />
        </li>
      ))}
    </ul>
  );
}
