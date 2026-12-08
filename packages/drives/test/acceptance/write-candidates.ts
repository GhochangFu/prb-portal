/**
 * Writes the candidate file of each acceptance drive, `drives/<code>/v1.candidates.json`, from the
 * tables (`candidateFileText`). Run it with `pnpm --filter @prb/drives candidates:write` after a
 * change of a table. The normal test run does not include this file.
 */
import { writeFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { DRIVES_ROOT, driveText } from '../support/files.js';
import { candidateFileText } from './build-candidates.js';
import { CANDIDATE_FILE } from './committed.js';
import { DRIVE_CODE, EXAMS } from './tables/base.js';

it('writes the candidate file of each acceptance drive', () => {
  for (const exam of EXAMS) {
    const code = DRIVE_CODE[exam];
    const text = candidateFileText(code);
    writeFileSync(new URL(`${code}/${CANDIDATE_FILE}`, DRIVES_ROOT), text);
    expect(driveText(code, CANDIDATE_FILE)).toBe(text);
  }
});
