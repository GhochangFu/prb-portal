// R1-23: 1 entry of the answer of GET /candidate/v1/applications (planner decision P6). It is made
// from 1 summary row and the facts of the published configuration of the drive. The time comes
// from the input only. A drive with no readable configuration: the drive code is the name and the
// window is closed. R1-22 (item plan P21): the edit window of the published facts gives the edit
// link; the summary has no edit count, so editsLeft is maxEdits (the edit page says when no edit is
// left).
import { editWindowStateOf, type DriveFacts } from '@prb/drives';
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

export type DriveInfo = Pick<
  DriveFacts,
  'names' | 'opensAtInstant' | 'closesAtInstant' | 'editWindow'
>;

/** 1 entry of the answer. `drive` undefined: the drive code is the name, the window is closed. */
export function applicationItemOf(
  row: CandidateApplicationRow,
  drive: DriveInfo | undefined,
  now: Date,
): ApplicationListItem {
  const draft = row.applicationState === 'draft';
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
      ...(drive === undefined
        ? {}
        : {
            edit: {
              open: editWindowStateOf(drive, now) === 'open',
              editsLeft: drive.editWindow?.maxEdits ?? 0,
            },
          }),
    }),
  };
}
