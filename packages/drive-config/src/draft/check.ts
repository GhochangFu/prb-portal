// The check of a draft (R1-108): the loader and the runner of `record`, so `record` does not refuse
// what the check passes. Pure: the caller gives the area codes and the time.
import { encodeUtf8, loadDriveConfigText, parseOpenPoints, runDrive } from '@prb/drives';
import type { AreaCodes } from '@prb/drives';
import type { RuleError } from '@prb/rules';
import { draftBasic, treeOf } from './tree.js';
import type { DraftCheckResult, DraftWarningCode } from './types.js';

type CheckError = DraftCheckResult['errors'][number];

/** The longest text parameter of an error in the answer. */
const PARAM_LENGTH = 64;
const IST_OFFSET_MS = 19_800_000;
const IST_DATE_TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\+05:30$/;

function checkError(source: CheckError['source'], error: RuleError): CheckError {
  const params: CheckError['params'] = {};
  for (const [key, value] of Object.entries(error.params)) {
    if (typeof value === 'number' || (typeof value === 'string' && value.length <= PARAM_LENGTH)) {
      params[key] = value;
    }
  }
  return { source, path: error.path, code: error.code, params };
}

/** Runs the loader with the layout check and the area codes, then the test candidates. */
export function checkDraft(input: {
  driveCode: string;
  version: number;
  config: string;
  candidates: string;
  openPoints: string | null;
  areaCodes: AreaCodes;
}): DraftCheckResult {
  const { areaCodes } = input;
  // The runner has no layout check, and `record` has one.
  const loaded = loadDriveConfigText(input.config, { layoutCheck: true, areaCodes });
  if (!loaded.ok) {
    return {
      status: 'invalid_config',
      contentHash: null,
      errors: loaded.errors.map((error) => checkError('config', error)),
      candidates: { total: 0, passed: 0, failed: 0, gaps: 0 },
    };
  }
  const openPoints = input.openPoints === null ? null : encodeUtf8(input.openPoints);
  const report = runDrive({
    configPath: `${input.driveCode}/v${String(input.version)}.json`,
    config: encodeUtf8(input.config),
    candidates: encodeUtf8(input.candidates),
    openPoints,
    areaCodes,
  });
  let source: CheckError['source'] = 'config';
  if (report.status === 'invalid_file') {
    // Not from the path: a candidate file can have a key with the name `openPoints`.
    source = parseOpenPoints(openPoints).ok ? 'candidates' : 'openPoints';
  }
  return {
    status: report.status,
    contentHash: report.contentHash,
    errors: report.errors.map((error) => checkError(source, error)),
    candidates: {
      total: report.total,
      passed: report.passed,
      failed: report.failed,
      gaps: report.gaps.length,
    },
  };
}

/** The time of an IST date-time of a drive file, or `null` when it is not a real one. */
function istTime(text: string): number | null {
  const time = IST_DATE_TIME.test(text) ? Date.parse(text) : Number.NaN;
  if (Number.isNaN(time)) {
    return null;
  }
  // Date.parse can move 30 February to March.
  const same = new Date(time + IST_OFFSET_MS).toISOString().slice(0, 19) === text.slice(0, 19);
  return same ? time : null;
}

/** The points that the loader accepts and a person must look at. */
export function draftWarnings(input: {
  config: string;
  sourceContent: string;
  now: Date;
}): DraftWarningCode[] {
  const basic = draftBasic(input.config);
  const warnings: DraftWarningCode[] = [];
  const closesAt = istTime(basic.closesAt);
  if (closesAt !== null && closesAt < input.now.getTime()) {
    warnings.push('closes_in_past');
  }
  if (basic.editWindow?.fieldCount === 0) {
    warnings.push('edit_window_no_fields');
  }
  if (treeOf(input.sourceContent) !== null) {
    const source = draftBasic(input.sourceContent);
    if (basic.opensAt !== source.opensAt || basic.ageReferenceDate !== source.ageReferenceDate) {
      warnings.push('source_years');
    }
  }
  return warnings;
}
