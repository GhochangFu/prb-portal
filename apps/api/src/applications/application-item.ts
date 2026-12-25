// R1-23: 1 entry of the answer of GET /candidate/v1/applications (planner decision P6). It is made
// from 1 summary row and the facts of the published configuration of the drive. The time comes
// from the input only. A drive with no readable configuration: the drive code is the name and the
// window is closed. R1-22 (item plan P21): the edit link of a complete application. The edit window is
// that of the application's own drive version, as on the edit page (R1-86), and the edits that are
// left come from the edit count of the summary (R1-84). An own version or a count that is not known
// gives no edit link, and so does a published version that is not readable (the edit page needs it).
import { editsLeftOf, editWindowStateOf, type DriveFacts } from '@prb/drives';
import { windowOf } from '@prb/eligibility';
import type { CandidateApplicationRow } from '@prb/summary';
import type { ApplicationListItem } from '@prb/summary/applications-response';
import { nextActionOf } from '@prb/summary/next-action';

/**
 * The route of the application PDF of a drive (R1-17, application-pdf.controller.ts): the href of
 * the action download (item gate run 3, G2). The portal uses it as it is (no language part).
 */
export function applicationPdfHref(driveCode: string): string {
  return `/candidate/v1/drives/${encodeURIComponent(driveCode)}/application/pdf`;
}

/** The facts of the published version: the names and the application window. */
export type DriveInfo = Pick<DriveFacts, 'names' | 'opensAtInstant' | 'closesAtInstant'>;

/** The facts of the application's own version: the edit window (R1-86). */
export type OwnVersionInfo = Pick<DriveFacts, 'editWindow'>;

function editOf(
  row: CandidateApplicationRow,
  own: OwnVersionInfo | undefined,
  now: Date,
): { open: boolean; editsLeft: number } | undefined {
  if (own === undefined || own.editWindow === null || row.editCount === null) return undefined;
  return {
    open: editWindowStateOf(own, now) === 'open',
    editsLeft: editsLeftOf(own.editWindow.maxEdits, row.editCount),
  };
}

/** 1 entry of the answer. `drive` undefined: the drive code is the name, the window is closed
 *  and there is no edit link. `own` undefined: no edit link. */
export function applicationItemOf(
  row: CandidateApplicationRow,
  drive: DriveInfo | undefined,
  own: OwnVersionInfo | undefined,
  now: Date,
): ApplicationListItem {
  const draft = row.applicationState === 'draft';
  // The edit page answers 404 when the published version is not readable: no link to it.
  const edit = drive === undefined ? undefined : editOf(row, own, now);
  return {
    driveCode: row.driveCode,
    names:
      drive === undefined
        ? { en: row.driveCode, bn: row.driveCode }
        : { en: drive.names.en, bn: drive.names.bn },
    // A draft has no application number (design §6.2).
    applicationNo: draft ? null : row.applicationNo,
    state: row.applicationState,
    paymentState: row.paymentState,
    changedAt: row.changedAt.toISOString(),
    nextAction: nextActionOf({
      driveCode: row.driveCode,
      state: row.applicationState,
      paymentState: row.paymentState,
      windowOpen: drive !== undefined && windowOf(drive, now) === 'open',
      pdfHref: applicationPdfHref(row.driveCode),
      ...(edit === undefined ? {} : { edit }),
    }),
  };
}
