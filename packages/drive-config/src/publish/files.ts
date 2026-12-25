// The files of a recorded version for git (R1-108, owner answer Q3 (a)): the configuration and the
// open points as JSON with 2 spaces, and the test candidates as the stored text (planner decision
// R23). The content hash is of the canonical text, so the white space does not change it.
import { encodeUtf8 } from '@prb/drives';
import { sql } from 'kysely';
import { badInput, versionRow } from './store.js';
import type { Db } from './types.js';

export type VersionFileName = 'config' | 'candidates' | 'open-points';

function readable(text: string): string {
  return `${JSON.stringify(JSON.parse(text), null, 2)}\n`;
}

async function testSetOf(
  db: Db,
  driveCode: string,
  version: number,
): Promise<{ candidates: string; open_points: string | null } | undefined> {
  const result = await sql<{
    candidates: string;
    open_points: string | null;
  }>`select candidates, open_points from drive_config_test_set
    where drive_code = ${driveCode} and version = ${version}`.execute(db);
  return result.rows[0];
}

/**
 * 1 file of a recorded version with its name in the folder `drives/`. `undefined`: no such version,
 * or the version has no such file. A bad drive code or version makes no query.
 */
export async function readVersionFile(
  db: Db,
  input: { driveCode: string; version: number; name: VersionFileName },
): Promise<{ fileName: string; bytes: Uint8Array } | undefined> {
  const { driveCode, version, name } = input;
  if (badInput(driveCode, version) !== null) {
    return undefined;
  }
  if (name === 'config') {
    const row = await versionRow(db, driveCode, version);
    return row === undefined
      ? undefined
      : { fileName: `v${String(version)}.json`, bytes: encodeUtf8(readable(row.content)) };
  }
  const set = await testSetOf(db, driveCode, version);
  if (set === undefined) {
    return undefined;
  }
  if (name === 'candidates') {
    return {
      fileName: `v${String(version)}.candidates.json`,
      bytes: encodeUtf8(set.candidates),
    };
  }
  return set.open_points === null
    ? undefined
    : { fileName: 'open-points.json', bytes: encodeUtf8(readable(set.open_points)) };
}
