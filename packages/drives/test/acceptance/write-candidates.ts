/**
 * Writes the candidate file of each acceptance drive, `drives/<code>/v1.candidates.json` (and
 * `v2.candidates.json` of the 3 drives of 2024, R1-61), from the tables (`candidateFileText`),
 * and then the report file `drives/<code>/v1.report.json` (`v2.report.json`): the report
 * text of a run of the committed configuration with that candidate file (design §8.4 step 2). Run it with `pnpm --filter @prb/drives candidates:write` after a
 * change of a table. The normal test run does not include this file.
 */
import { writeFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { reportText } from '../../src/index.js';
import { DRIVES_ROOT, driveBytes, driveText } from '../support/files.js';
import { candidateFileText } from './build-candidates.js';
import { V2_CODES, candidateFileName, reportFileName, reportOf } from './committed.js';
import type { DriveVersion } from './committed.js';
import { DRIVE_CODE, EXAMS } from './tables/base.js';

/** Writes the candidate file and the report file of 1 version of a drive. */
function write(code: string, version: DriveVersion): void {
  const candidateFile = candidateFileName(version);
  const reportFile = reportFileName(version);
  const text = candidateFileText(code, version);
  writeFileSync(new URL(`${code}/${candidateFile}`, DRIVES_ROOT), text);
  expect(driveText(code, candidateFile)).toBe(text);
  const report = reportText(reportOf(code, driveBytes(code, candidateFile), version));
  writeFileSync(new URL(`${code}/${reportFile}`, DRIVES_ROOT), report);
  expect(driveText(code, reportFile)).toBe(report);
}

it('writes the candidate file and the report file of each acceptance drive', () => {
  for (const exam of EXAMS) {
    write(DRIVE_CODE[exam], 1);
  }
  // R1-61: the v2 files of the 3 drives of 2024.
  for (const code of V2_CODES) {
    write(code, 2);
  }
});
