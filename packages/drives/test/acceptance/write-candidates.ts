/**
 * Writes the candidate file of each acceptance drive, `drives/<code>/v1.candidates.json`, from the
 * tables (`candidateFileText`), and then the report file `drives/<code>/v1.report.json`: the report
 * text of a run of the committed configuration with that candidate file (design §8.4 step 2). Run it with `pnpm --filter @prb/drives candidates:write` after a
 * change of a table. The normal test run does not include this file.
 */
import { writeFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { reportText } from '../../src/index.js';
import { DRIVES_ROOT, driveBytes, driveText } from '../support/files.js';
import { candidateFileText } from './build-candidates.js';
import { CANDIDATE_FILE, REPORT_FILE, reportOf } from './committed.js';
import { DRIVE_CODE, EXAMS } from './tables/base.js';

it('writes the candidate file and the report file of each acceptance drive', () => {
  for (const exam of EXAMS) {
    const code = DRIVE_CODE[exam];
    const text = candidateFileText(code);
    writeFileSync(new URL(`${code}/${CANDIDATE_FILE}`, DRIVES_ROOT), text);
    expect(driveText(code, CANDIDATE_FILE)).toBe(text);
    const report = reportText(reportOf(code, driveBytes(code, CANDIDATE_FILE)));
    writeFileSync(new URL(`${code}/${REPORT_FILE}`, DRIVES_ROOT), report);
    expect(driveText(code, REPORT_FILE)).toBe(report);
  }
});
