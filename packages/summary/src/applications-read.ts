// R1-23: the read of the summary rows of 1 candidate for "My applications" (design 6.4). Only this
// package reads candidate_summary. 1 statement (1 snapshot) with parameters, no lock clause, no
// write. A row with deleted true is not an application of the candidate. The order: the last
// change first, then the drive code in "C" order (lead decision L5).
import { sql, type Kysely, type Transaction } from 'kysely';

export interface CandidateApplicationRow {
  driveCode: string;
  applicationNo: string | null; // null: a draft (R1-23, item plan L16)
  applicationState: string | null;
  paymentState: string | null;
  changedAt: Date;
}

/** The rows of the candidate with deleted false: changed_at descending, then drive_code in "C"
 *  order. `db`: prb_central as prb_app. 1 statement, no lock. */
export async function readCandidateApplications(
  db: Kysely<unknown> | Transaction<unknown>,
  candidateId: string,
): Promise<CandidateApplicationRow[]> {
  const result = await sql<{
    drive_code: string;
    application_no: string | null;
    application_state: string | null;
    payment_state: string | null;
    changed_at: Date;
  }>`select s.drive_code, s.application_no, s.application_state, s.payment_state, s.changed_at
    from public.candidate_summary s
    where s.candidate_id = ${candidateId} and not s.deleted
    order by s.changed_at desc, s.drive_code collate "C"`.execute(db);
  return result.rows.map((row) => ({
    driveCode: row.drive_code,
    applicationNo: row.application_no,
    applicationState: row.application_state,
    paymentState: row.payment_state,
    changedAt: row.changed_at,
  }));
}
