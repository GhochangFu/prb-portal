// R1-25: the reads of the candidate summary for the helpdesk search (design 11.2 item 4). Only this
// package reads candidate_summary. Each read is 1 statement (1 snapshot) with parameters, no lock
// clause, no write. A row with deleted true is not an application of a candidate.
import { sql, type Kysely, type RawBuilder, type Transaction } from 'kysely';
import type { CandidateApplicationRow } from './applications-read.js';

type Db = Kysely<unknown> | Transaction<unknown>;

// The most rows of findApplicationsByNo that a caller uses (the same number can be in each drive).
// The read gives 1 row more when there are more: then the caller says that the read was cut.
export const FIND_BY_NO_LIMIT = 50;

interface ByNoRow {
  candidate_id: string;
  drive_code: string;
}

// The statement of findApplicationsByNo (a test reads its plan with EXPLAIN). It uses the partial
// index candidate_summary_application_no_idx.
export function applicationsByNoStatement(applicationNo: string): RawBuilder<ByNoRow> {
  return sql<ByNoRow>`select s.candidate_id, s.drive_code from public.candidate_summary s
    where s.application_no = ${applicationNo} and not s.deleted and s.candidate_id is not null
    order by s.drive_code collate "C", s.candidate_id collate "C"
    limit ${FIND_BY_NO_LIMIT + 1}`;
}

/** The rows with the application number, deleted false and a candidate (a draft has no number):
 *  at most FIND_BY_NO_LIMIT + 1, in the order of drive code ("C" order) and candidate ID. More
 *  than FIND_BY_NO_LIMIT rows: the read was cut (more rows can exist). 1 statement, no lock. */
export async function findApplicationsByNo(
  db: Db,
  applicationNo: string,
): Promise<{ candidateId: string; driveCode: string }[]> {
  const result = await applicationsByNoStatement(applicationNo).execute(db);
  return result.rows.map((row) => ({ candidateId: row.candidate_id, driveCode: row.drive_code }));
}

interface OfCandidatesRow {
  candidate_id: string;
  drive_code: string;
  application_no: string | null;
  application_state: string | null;
  payment_state: string | null;
  changed_at: Date;
  edit_count: number | null;
  config_version: number | null;
}

/** The rows with deleted false of each candidate of the list (1 statement), each list in the order
 *  of readCandidateApplications. A candidate with no row has no entry. An empty list: an empty map
 *  with no query. */
export async function readApplicationsOfCandidates(
  db: Db,
  candidateIds: readonly string[],
): Promise<Map<string, CandidateApplicationRow[]>> {
  const map = new Map<string, CandidateApplicationRow[]>();
  if (candidateIds.length === 0) return map;
  const result = await sql<OfCandidatesRow>`select s.candidate_id, s.drive_code, s.application_no,
    s.application_state, s.payment_state, s.changed_at, s.edit_count, s.config_version
    from public.candidate_summary s
    where s.candidate_id = any(${[...candidateIds]}::text[]) and not s.deleted
    order by s.candidate_id collate "C", s.changed_at desc, s.drive_code collate "C"`.execute(db);
  for (const row of result.rows) {
    const list = map.get(row.candidate_id) ?? [];
    list.push({
      driveCode: row.drive_code,
      applicationNo: row.application_no,
      applicationState: row.application_state,
      paymentState: row.payment_state,
      changedAt: row.changed_at,
      editCount: row.edit_count,
      configVersion: row.config_version,
    });
    map.set(row.candidate_id, list);
  }
  return map;
}
