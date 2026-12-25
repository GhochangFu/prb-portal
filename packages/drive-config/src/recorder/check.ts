// The checks of the recorder that read the texts of a request (R1-108). Pure: it runs in the worker
// thread `check-worker.ts`, so no module that it reaches uses the database.
import { encodeUtf8 } from '@prb/drives';
import type { AreaCodes } from '@prb/drives';
import { changedOutsideEditor } from '../draft/compare-source.js';
import { runDraft } from '../draft/results.js';
import type { SourceTexts } from '../draft/results.js';
import { prepareRecord } from '../prepare-record.js';
import type { ResultCode } from '../tables.js';

export interface CheckTask {
  driveCode: string;
  version: number;
  draft: SourceTexts;
  /** The recorded version that the draft comes from. */
  source: SourceTexts;
  areaCodes: AreaCodes;
}

export type CheckAnswer =
  { ok: true; contentHash: string; rulesVersion: string } | { ok: false; code: ResultCode };

/**
 * The texts have only changes of the editor, and `record` accepts them. The compare is the first
 * one: it does not judge the values, so the loader and the test candidates always run after it.
 */
export function runCheck(task: CheckTask): CheckAnswer {
  const { driveCode, version, draft, source, areaCodes } = task;
  if (changedOutsideEditor(source, draft).length > 0) {
    return { ok: false, code: 'not_editable_changed' };
  }
  const { content: config, candidates, openPoints } = draft;
  const prepared = prepareRecord({
    // The file name rule binds the code and the version of the content to the request.
    configPath: `${driveCode}/v${String(version)}.json`,
    config: encodeUtf8(config),
    candidates: encodeUtf8(candidates),
    openPoints: openPoints === null ? null : encodeUtf8(openPoints),
  });
  if (!prepared.ok) {
    return { ok: false, code: prepared.code };
  }
  // The area codes, and a value that lost its test (R8, R32): `record` does not see these 2.
  const run = runDraft({ driveCode, version, config, candidates, openPoints, areaCodes, source });
  if (!run.ok) {
    return { ok: false, code: 'invalid_config' };
  }
  if (run.changed?.length !== 0) {
    return { ok: false, code: 'test_candidates_failed' };
  }
  const { contentHash, rulesVersion } = prepared.record;
  return { ok: true, contentHash, rulesVersion };
}
