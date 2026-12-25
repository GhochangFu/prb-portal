// The world of the tests of "My applications" (R1-23): the drive list world of R1-13 (the 4 drives
// of drives/, version 1 published), and before each test no candidate_summary row (as the
// superuser with no trigger, a test reset). A summary row of a test is a seed as the superuser with
// no trigger; each value is a parameter. It has the values of the test-case file.
import type request from 'supertest';
import type { ApiApp, Row } from './account-world.js';
import { T1, useDriveListWorld } from './drive-list-world.js';
import type { ProfileWorld } from './profile-world.js';

export const APPLICATIONS = '/candidate/v1/applications';
export const NOW = '2024-03-10T09:30:00.000Z';
export { T1 };

const CENTRAL = 'prb_central';
const HOUR = 3_600_000;

/** The PDF route of a drive: the link of "Download the application" (R1-17, item gate run 3 G2). */
export const PDF = (code: string): string => `/candidate/v1/drives/${code}/application/pdf`;

/** The ISO text of T1 + hours. */
export function t1Plus(hours: number): string {
  return new Date(Date.parse(T1) + hours * HOUR).toISOString();
}

export interface SummarySeed {
  driveCode: string;
  applicationId: number;
  candidateId: string | null;
  applicationNo: string | null; // null: a draft (negative id, R1-23 L16)
  state: string | null;
  paymentState: string | null;
  changedAt: string;
  version?: number; // default 1
  deleted?: boolean; // default false
  editCount?: number | null; // R1-84: default 0, null for a draft
  configVersion?: number | null; // R1-86: default 1, null for a draft
}

/** useDriveListWorld() and, before each test, `delete from public.candidate_summary` (guardOff). */
export function useApplicationsWorld(): () => ProfileWorld {
  return useDriveListWorld({
    async beforeTest(pg) {
      await pg.guardOff(CENTRAL, async (c) => {
        await c.query('delete from public.candidate_summary');
      });
    },
  });
}

/** The rows, as the superuser with no trigger; parameters only. */
export async function seedSummary(w: ProfileWorld, rows: readonly SummarySeed[]): Promise<void> {
  await w.pg.guardOff(CENTRAL, async (c) => {
    for (const r of rows) {
      await c.query(
        'insert into public.candidate_summary (drive_code, application_id, candidate_id, application_no, application_state, payment_state, current_stage, changed_at, version, deleted, edit_count, config_version) values ($1, $2, $3, $4, $5, $6, null, $7, $8, $9, $10, $11)',
        [
          r.driveCode,
          r.applicationId,
          r.candidateId,
          r.applicationNo,
          r.state,
          r.paymentState,
          r.changedAt,
          r.version ?? 1,
          r.deleted ?? false,
          r.editCount === undefined && r.applicationId > 0 ? 0 : (r.editCount ?? null),
          r.configVersion === undefined && r.applicationId > 0 ? 1 : (r.configVersion ?? null),
        ],
      );
    }
  });
}

/** GET APPLICATIONS. */
export function apps(c: ApiApp, cookie: string | undefined): Promise<request.Response> {
  return c.send('get', APPLICATIONS, cookie === undefined ? {} : { cookie });
}

/** R1 to R5 of the test-case file for the 2 account IDs. R3 is a draft row as the draft feed makes
 *  it (R1-23 L16): the negative draft id and no application number. */
export function rows(
  p1: string,
  p3: string,
): Record<'R1' | 'R2' | 'R3' | 'R4' | 'R5', SummarySeed> {
  return {
    R1: {
      driveCode: 'wbp_cons_2024',
      applicationId: 1,
      candidateId: p1,
      applicationNo: 'WC000001',
      state: 'submitted',
      paymentState: 'not_required',
      changedAt: T1,
    },
    R2: {
      driveCode: 'kp_cons_2024',
      applicationId: 7,
      candidateId: p1,
      applicationNo: 'KC000007',
      state: 'submitted',
      paymentState: 'pending',
      changedAt: t1Plus(1),
    },
    R3: {
      driveCode: 'wbp_si_2024',
      applicationId: -1,
      candidateId: p1,
      applicationNo: null,
      state: 'draft',
      paymentState: null,
      changedAt: t1Plus(2),
    },
    R4: {
      driveCode: 'wbp_cons_2024',
      applicationId: 2,
      candidateId: p3,
      applicationNo: 'WC000002',
      state: 'submitted',
      paymentState: 'not_required',
      changedAt: T1,
    },
    R5: {
      driveCode: 'wbp_si_2024',
      applicationId: 3,
      candidateId: null,
      applicationNo: 'WS000003',
      state: 'submitted',
      paymentState: 'pending',
      changedAt: T1,
      deleted: true,
    },
  };
}

/** All columns of the summary rows, ordered by drive_code and application_id (superuser). */
export function summaryRows(w: ProfileWorld): Promise<Row[]> {
  return w.central(async (c) => {
    const result = await c.query<Row>(
      'select drive_code, application_id::int as application_id, candidate_id, application_no, application_state, payment_state, current_stage, changed_at::text as changed_at, version::int as version, deleted, copied_at::text as copied_at from public.candidate_summary order by drive_code collate "C", application_id',
    );
    return result.rows;
  });
}
