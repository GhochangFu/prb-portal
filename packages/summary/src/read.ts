// R1-24: the read functions of the dashboard (design 6.4, 11.2 item 3). They read the ready
// drives and the statistics of the R1-04 job. Each value is a parameter of a fixed statement. They
// change no data. R1-26: the condition hasApplicationIn of a list filter of the admin group.
import { sql, type Kysely, type RawBuilder, type Transaction } from 'kysely';
import { DRIVE_CODE_PATTERN } from './job-data.js';

export interface DashboardDrive {
  driveCode: string;
  calculatedAt: Date | null; // the time of the last statistics run; null: no run yet
}

export interface StatisticCount {
  value: string | null;
  count: number;
}

export interface DriveStatisticsView {
  driveCode: string;
  calculatedAt: Date | null;
  applications: number;
  byStage: StatisticCount[];
  byState: StatisticCount[];
  byCategory: StatisticCount[];
  byGender: StatisticCount[];
  byDistrict: StatisticCount[];
  byPost: StatisticCount[];
}

type Reader = Kysely<unknown> | Transaction<unknown>;

// The drives with state 'ready', in "C" order of drive_code. It does not read drive_statistic.
export async function readDashboardDrives(db: Reader): Promise<DashboardDrive[]> {
  const result = await sql<{ drive_code: string; calculated_at: Date | null }>`select
      d.drive_code, r.calculated_at
    from public.drive_database d
    left join public.drive_statistic_run r on r.drive_code = d.drive_code
    where d.state = 'ready'
    order by d.drive_code collate "C"`.execute(db);
  return result.rows.map((row) => ({
    driveCode: row.drive_code,
    calculatedAt: row.calculated_at,
  }));
}

type Column = 'stage' | 'state' | 'category' | 'gender' | 'district' | 'post';

// 1 row of the grouping sets: dims is grouping() of the 6 columns (a bit is 1 when the column is
// not in the set), total is the sum as text (a sum can be larger than an integer).
interface GroupRow {
  dims: number;
  stage: string | null;
  state: string | null;
  category: string | null;
  gender: string | null;
  district: string | null;
  post: string | null;
  total: string | null;
}

const LISTS: readonly { dims: number; column: Column }[] = [
  { dims: 31, column: 'stage' },
  { dims: 47, column: 'state' },
  { dims: 55, column: 'category' },
  { dims: 59, column: 'gender' },
  { dims: 61, column: 'district' },
  { dims: 62, column: 'post' },
];
const TOTAL = 63;

// count from high to low, then value in code point order, null last. No localeCompare: the order
// must not depend on the locale of the server.
function compareCounts(a: StatisticCount, b: StatisticCount): number {
  if (a.count !== b.count) return b.count - a.count;
  if (a.value === b.value) return 0;
  if (a.value === null) return 1;
  if (b.value === null) return -1;
  return a.value < b.value ? -1 : 1;
}

function countOf(total: string | null): number {
  return total === null ? 0 : Number(total);
}

// undefined: the code does not match DRIVE_CODE_PATTERN (no SQL), the drive is not in
// drive_database, or its state is not 'ready'. 1 statement: all counts and the run time come from
// 1 snapshot, and the read does not wait for the lock of the job.
export async function readDriveStatistics(
  db: Reader,
  driveCode: string,
): Promise<DriveStatisticsView | undefined> {
  if (!DRIVE_CODE_PATTERN.test(driveCode)) return undefined;
  const result = await sql<{
    state: string;
    calculated_at: Date | null;
    groups: GroupRow[];
  }>`with g as (
      -- grouping is a keyword of the SQL syntax, not a function of pg_catalog.
      select grouping(s.stage, s.state, s.category, s.gender, s.district, s.post) as dims,
             s.stage, s.state, s.category, s.gender, s.district, s.post,
             pg_catalog.sum(s.application_count)::text as total
        from public.drive_statistic s
       where s.drive_code = ${driveCode}
       group by grouping sets ((s.stage), (s.state), (s.category), (s.gender), (s.district),
         (s.post), ())
    )
    select d.state, r.calculated_at,
           (select coalesce(pg_catalog.jsonb_agg(pg_catalog.to_jsonb(g)), '[]'::jsonb) from g)
             as groups
      from public.drive_database d
      left join public.drive_statistic_run r on r.drive_code = d.drive_code
     where d.drive_code = ${driveCode}`.execute(db);
  const found = result.rows[0];
  if (found === undefined || found.state !== 'ready') return undefined;
  const lists = LISTS.map(({ dims, column }) =>
    found.groups
      .filter((group) => group.dims === dims)
      .map((group) => ({ value: group[column], count: countOf(group.total) }))
      .sort(compareCounts),
  );
  const total = found.groups.find((group) => group.dims === TOTAL);
  return {
    driveCode,
    calculatedAt: found.calculated_at,
    applications: countOf(total?.total ?? null),
    byStage: lists[0] ?? [],
    byState: lists[1] ?? [],
    byCategory: lists[2] ?? [],
    byGender: lists[3] ?? [],
    byDistrict: lists[4] ?? [],
    byPost: lists[5] ?? [],
  };
}

// R1-26 (planner decision D3): a condition for a list filter of the admin group. true when the
// account has a summary row of the drive that is a submitted application: not marked deleted, and
// not a draft of R1-23 (a draft row has a negative id; owner answer Q-drive of 2026-12-16).
// accountId is a SQL expression of the type uuid of the statement of the caller. The drive code is
// a parameter. No decision uses this condition (design 6.4 rule 1).
export function hasApplicationIn(
  accountId: RawBuilder<unknown>,
  driveCode: string,
): RawBuilder<boolean> {
  return sql<boolean>`exists (select 1 from public.candidate_summary cs
    where cs.candidate_id = (${accountId})::text and cs.drive_code = ${driveCode}
      and cs.application_id > 0 and not cs.deleted)`;
}
