// The loader and the test candidates of a version record, with no setting and no connection (R1-108):
// the command `record` and the recorder of the drafts share it.
import { loadDriveConfig, runDrive } from '@prb/drives';
import type { RunnerReport } from '@prb/drives';
import type { RuleError } from '@prb/rules';
import type { DriveFileSet } from './files.js';
import type { Version } from './record-version.js';

/**
 * The decoder of the candidate file and of the open point list. runDrive refuses a file that is not
 * UTF-8 before this decoder runs; a fatal decoder makes sure that a file is never stored with a
 * replacement character in place of a bad byte.
 */
const decoder = new TextDecoder('utf-8', { fatal: true });

/** A configuration that did not pass step 1 or 2. */
export interface PrepareFailure {
  ok: false;
  code: 'invalid_config' | 'test_candidates_missing' | 'test_candidates_failed';
  driveCode: string | null;
  version: number | null;
  /** Always `false`: these steps make no drive database. */
  created: false;
  /** invalid_config */
  errors?: RuleError[];
  /** test_candidates_failed */
  report?: RunnerReport;
}

/** A configuration that passed steps 1 and 2: the values of its version record. */
export type PreparedRecord = { ok: true; record: Version } | PrepareFailure;

/**
 * Steps 1 and 2 of "record steps" of the plan: the loader and the test candidates, before any
 * setting or connection.
 */
export function prepareRecord(files: DriveFileSet): PreparedRecord {
  const loaded = loadDriveConfig(files.config, files.configPath, { layoutCheck: true });
  if (!loaded.ok) {
    return {
      ok: false,
      code: 'invalid_config',
      driveCode: null,
      version: null,
      created: false,
      errors: loaded.errors,
    };
  }
  const { driveCode, version } = loaded.facts;
  const head = { ok: false as const, driveCode, version, created: false as const };
  if (files.candidates === null) {
    return { ...head, code: 'test_candidates_missing' };
  }
  const report = runDrive({ ...files, candidates: files.candidates });
  if (report.status !== 'passed') {
    return { ...head, code: 'test_candidates_failed', report };
  }
  return {
    ok: true,
    record: {
      driveCode,
      version,
      contentHash: loaded.contentHash,
      content: loaded.canonicalText,
      rulesVersion: loaded.rules.version,
      candidates: decoder.decode(files.candidates),
      openPoints: files.openPoints === null ? null : decoder.decode(files.openPoints),
    },
  };
}
