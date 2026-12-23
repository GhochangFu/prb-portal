// The recorded configuration versions whose rules name an area code (R1-107, planner decision
// P12), for the prb_admin login. Only `rules.profileAreas` counts, never other text of the content.
// Each statement is a fixed text with parameters.
import { sql } from 'kysely';
import type { QueryExecutorProvider } from 'kysely';

export interface AreaVersionUse {
  driveCode: string;
  version: number;
  /** The state of `drive_config_publish`, or `recorded` when there is no row. */
  state: string;
}

interface UseRow {
  drive_code: string;
  version: number;
  state: string;
}

// The content is JSON text. A label can have the escape \u0000, and jsonb refuses it: the read
// puts \ufffd in its place. An area code never has that text.

/**
 * The versions that name the code, ordered by drive code and version. `db`: a Kysely or a
 * transaction of the prb_admin login on prb_central.
 */
export async function listVersionsOfArea(
  db: QueryExecutorProvider,
  kind: 'district' | 'subdivision',
  code: string,
): Promise<AreaVersionUse[]> {
  const result =
    kind === 'district'
      ? await sql<UseRow>`select v.drive_code, v.version, coalesce(p.state, 'recorded') as state
          from drive_config_version v
          cross join lateral (
            select replace(v.content, '\\u0000', '\\ufffd')::jsonb
              -> 'rules' -> 'profileAreas' as areas
          ) r
          left join drive_config_publish p
            on p.drive_code = v.drive_code and p.version = v.version
          where exists (
            select from jsonb_array_elements(
              case when jsonb_typeof(r.areas) = 'array' then r.areas else '[]'::jsonb end
            ) as area (value)
            where area.value -> 'districts' ? ${code}
          )
          order by v.drive_code, v.version`.execute(db)
      : await sql<UseRow>`select v.drive_code, v.version, coalesce(p.state, 'recorded') as state
          from drive_config_version v
          cross join lateral (
            select replace(v.content, '\\u0000', '\\ufffd')::jsonb
              -> 'rules' -> 'profileAreas' as areas
          ) r
          left join drive_config_publish p
            on p.drive_code = v.drive_code and p.version = v.version
          where exists (
            select from jsonb_array_elements(
              case when jsonb_typeof(r.areas) = 'array' then r.areas else '[]'::jsonb end
            ) as area (value)
            where area.value -> 'subdivisions' ? ${code}
          )
          order by v.drive_code, v.version`.execute(db);
  return result.rows.map((row) => ({
    driveCode: row.drive_code,
    version: row.version,
    state: row.state,
  }));
}
