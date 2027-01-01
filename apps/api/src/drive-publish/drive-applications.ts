// The submitted applications of a drive database for the re-check (R1-92, design §8.4 corrigendum
// point 2). It only reads: each read is 1 short read-only transaction with a statement limit, so no
// submit waits for it. It reads the answers, the 6 values and the 3 exam years of the profile
// snapshot that the eligibility check and the form use, and the columns of the port. It never reads a name, a contact, an address
// line, the candidate ID, the place or a declaration. No value goes to a log line.
import {
  editedProfileValues,
  effectiveValues,
  formValuesOf,
  profileFormValues,
  type FormColumns,
} from '@prb/application';
import { errorFields } from '@prb/audit';
import { MARK_CHUNK } from '@prb/drive-config/publish';
import type { ApplicationSource, SourceRow } from '@prb/drive-config/publish';
import { EXAM_YEAR_FIELDS, type ProfileFacts } from '@prb/eligibility';
import { sql } from 'kysely';
import type { Logger } from 'pino';
import type {
  DriveConnectionsHolder,
  DriveTrx,
} from '../application/drive-connections.provider.js';
import { DOMICILE_COLUMN, GENDER_COLUMN } from '../drives/application-columns.js';

// The most time of 1 statement.
const STATEMENT_MS = 30_000;

// Up to this count of chunks, `changed` reads ranges of the primary key.
const RANGE_CHUNKS = 100;

// 1 + the count of the edits + 1 when PRB cancelled it. It only grows.
const MARK = sql<number>`1 + edit_count + (state is not distinct from 'cancelled')::int`;

// 1 page. The time is that of the last edit, else of the submit.
function selectRows(trx: DriveTrx) {
  return trx
    .selectFrom('application')
    .select([
      'id',
      'application_no',
      'config_version',
      'submitted_at',
      'post',
      'post_preferences',
      'caste',
      'extra_fields',
      GENDER_COLUMN,
      DOMICILE_COLUMN,
      sql<string | null>`dob::text`.as('dob'),
      MARK.as('mark'),
      sql<boolean>`state is not distinct from 'cancelled'`.as('cancelled'),
      sql<Date | null>`(select edited_at from application_edit
        where application_id = application.id and edit_no = application.edit_count)`.as(
        'edited_at',
      ),
      sql<string | null>`profile_snapshot #>> '{personal,dateOfBirth}'`.as('birth_date'),
      sql<string | null>`profile_snapshot #>> '{personal,gender}'`.as('profile_gender'),
      sql<string | null>`profile_snapshot #>> '{personal,category}'`.as('profile_category'),
      sql<string | null>`profile_snapshot #>> '{address,permanent,state,code}'`.as('state_code'),
      sql<string | null>`profile_snapshot #>> '{address,permanent,district,code}'`.as(
        'district_code',
      ),
      sql<string | null>`profile_snapshot #>> '{address,permanent,subdivision,code}'`.as(
        'subdivision_code',
      ),
      sql`jsonb_path_query_first(profile_snapshot,
        '$.education[*] ? (@.level == "madhyamik").year')`.as('madhyamik'),
      sql`jsonb_path_query_first(profile_snapshot,
        '$.education[*] ? (@.level == "higher_secondary").year')`.as('higher_secondary'),
      sql`jsonb_path_query_first(profile_snapshot,
        '$.education[*] ? (@.level == "graduation").year')`.as('graduation'),
    ])
    .where('submitted_at', 'is not', null)
    .orderBy('id');
}

type Selected = Awaited<ReturnType<ReturnType<typeof selectRows>['execute']>>[number];

/** The values of snapshotFactsOf (snapshot.ts) from the columns of the query. */
function factsOf(row: Selected): ProfileFacts | null {
  const { birth_date, profile_gender, profile_category, state_code } = row;
  if (
    birth_date === null ||
    profile_gender === null ||
    profile_category === null ||
    state_code === null
  ) {
    return null;
  }
  return {
    dateOfBirth: birth_date,
    gender: profile_gender,
    category: profile_category,
    permanentStateCode: state_code,
    permanentDistrictCode: row.district_code,
    permanentSubdivisionCode: row.subdivision_code,
  };
}

function sourceRowOf(row: Selected): SourceRow {
  const facts = factsOf(row);
  const columns: FormColumns = {
    dob: row.dob,
    gender: row[GENDER_COLUMN],
    caste: row.caste,
    domicileState: row[DOMICILE_COLUMN],
    post: row.post,
    postPreferences: row.post_preferences,
    extraFields: row.extra_fields as FormColumns['extraFields'],
  };
  return {
    id: Number(row.id),
    applicationId: row.application_no,
    // Each row of this table is a submitted application. R1-54 adds the drafts.
    status: 'submitted',
    configVersion: row.config_version ?? 0,
    // No column has the channel: e-Sahaj writes no application yet.
    channel: 'online',
    mark: row.mark,
    cancelled: row.cancelled,
    at: row.edited_at ?? row.submitted_at,
    // As the edit (planValuesOf of R1-22): the answers with the rules of the own version, and the
    // profile values of the snapshot with the rules of the target. An answer of the edit window
    // is newer than the snapshot.
    valuesFor(own, target, day) {
      if (facts === null) return null;
      const stored = formValuesOf(own.rules, columns);
      const profile = editedProfileValues(
        profileFormValues(facts, target.rules),
        stored,
        own.facts.editWindow?.fields ?? [],
      );
      const values = { ...profile.values };
      const allowedOptions = { ...profile.allowedOptions };
      if (target.facts.version !== own.facts.version) {
        // An answer of the edit window applies also when the target takes the field as a choice.
        for (const id of own.facts.editWindow?.fields ?? []) {
          if (Object.hasOwn(stored, id)) Reflect.deleteProperty(allowedOptions, id);
        }
        // A year field that is new in the target: the year of the snapshot.
        for (const [id, level] of Object.entries(EXAM_YEAR_FIELDS)) {
          const year = row[level];
          const isNew = !own.rules.form.fields.some((field) => field.id === id);
          const asked = target.rules.form.fields.some((f) => f.id === id && f.type === 'number');
          if (isNew && asked && typeof year === 'number') values[id] = year;
        }
      }
      return effectiveValues(target.rules, stored, { ...profile, values, allowedOptions }, day)
        .effective;
    },
  };
}

/** The port to the drive databases. An error gives 1 log line with no text of the error. */
export function driveApplications(
  drives: DriveConnectionsHolder,
  logger: Logger,
): ApplicationSource {
  async function read<T>(
    driveCode: string,
    run: (trx: DriveTrx) => Promise<T>,
    maxMs = STATEMENT_MS,
  ): Promise<T> {
    try {
      const db = await drives.get(driveCode);
      return await db
        .transaction()
        .setAccessMode('read only')
        .execute(async (trx) => {
          await sql`select pg_catalog.set_config('statement_timeout', ${String(maxMs)}, true)`.execute(
            trx,
          );
          return run(trx);
        });
    } catch (error) {
      logger.error(
        { event: 'recheck_source_failed', driveCode, ...errorFields(error) },
        'the applications of a drive cannot be read',
      );
      throw error;
    }
  }

  return {
    page: (driveCode, { afterId, limit }) =>
      read(driveCode, async (trx) =>
        (await selectRows(trx).where('id', '>', String(afterId)).limit(limit).execute()).map(
          sourceRowOf,
        ),
      ),
    rows: (driveCode, ids) =>
      read(driveCode, async (trx) =>
        (await selectRows(trx).where('id', 'in', ids.map(String)).execute()).map(sourceRowOf),
      ),
    sums: (driveCode, below, maxMs) =>
      read(
        driveCode,
        async (trx) => {
          const rows = await trx
            .selectFrom('application')
            .select([
              sql<number>`((id - 1) / ${sql.lit(MARK_CHUNK)})::int`.as('chunk'),
              sql<number>`count(*)::int`.as('count'),
              sql<number>`sum(${MARK})::int`.as('sum'),
            ])
            .where('submitted_at', 'is not', null)
            .where('config_version', '<', below)
            .groupBy('chunk')
            .execute();
          return {
            count: rows.reduce((total, row) => total + row.count, 0),
            sums: new Map(rows.map((row) => [row.chunk, row.sum])),
          };
        },
        maxMs,
      ),
    changed: (driveCode, below, stored) =>
      read(driveCode, async (trx) => {
        // The database compares the marks with the stored bytes, so only the changes come back. A few
        // chunks: the ranges of the primary key. Many chunks: 1 scan of the table is faster.
        const application = sql`(select id, ${MARK} as mark from application
          where submitted_at is not null and config_version < ${below}`;
        const found =
          stored.size <= RANGE_CHUNKS
            ? sql`cross join lateral ${application}
                and id > old.chunk::bigint * ${sql.lit(MARK_CHUNK)}
                and id <= (old.chunk::bigint + 1) * ${sql.lit(MARK_CHUNK)}) as found`
            : sql`join ${application}) as found
                on old.chunk = ((found.id - 1) / ${sql.lit(MARK_CHUNK)})::int`;
        const rows = await sql<{ id: string; mark: number }>`select found.id, found.mark
          from unnest(${[...stored.keys()]}::int[], ${[...stored.values()]}::bytea[])
              as old (chunk, marks)
            ${found}
          where found.mark
            <> get_byte(old.marks, ((found.id - 1) % ${sql.lit(MARK_CHUNK)})::int) & 15
          order by found.id`.execute(trx);
        return rows.rows.map((row) => ({ id: Number(row.id), mark: row.mark }));
      }),
  };
}
