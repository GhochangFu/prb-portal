// `drive-config check <file>`: runs the test candidates of 1 drive version (design §8.4 step 2).
// No database. The report text goes to stdout.
import { reportText, runDrive } from '@prb/drives';
import type { RunnerReport } from '@prb/drives';
import { DEFAULT_MASTERS_FILE, readAreaCodes, readDriveFiles } from './files.js';

export interface CliIo {
  out(line: string): void;
  err(line: string): void;
}

/** Exit code 0 = passed, 1 = failed, 2 = a file or a configuration with a fault. */
const EXIT_CODES: Readonly<Record<RunnerReport['status'], number>> = {
  passed: 0,
  failed: 1,
  invalid_file: 2,
  invalid_config: 2,
};

/** The exit code of a missing file, a usage error and an unexpected error. */
export const CHECK_ERROR_EXIT = 2;

/**
 * R1-87 planner decision P3: the codes of `rules.profileAreas` come from the masters file of the
 * repository (no database). A missing masters file gives 2 empty sets: each code is then unknown
 * and the check fails closed.
 */
export async function runCheck(
  file: string,
  root: string,
  io: CliIo,
  mastersFile: string = DEFAULT_MASTERS_FILE,
): Promise<number> {
  const read = await readDriveFiles(file, root);
  if (!read.ok) {
    io.err(read.code === 'file_not_found' ? 'file not found' : 'invalid_file_name');
    return CHECK_ERROR_EXIT;
  }
  const { files } = read;
  const codes = await readAreaCodes(mastersFile);
  const areaCodes = codes ?? { districts: new Set<string>(), subdivisions: new Set<string>() };
  // Without a candidate file, a configuration with a fault still gives its report.
  const report = runDrive({
    ...files,
    candidates: files.candidates ?? new Uint8Array(0),
    areaCodes,
  });
  if (codes === null && report.errors.some((error) => error.code === 'unknown_code')) {
    io.err('masters_file_missing');
  }
  if (files.candidates === null && report.status !== 'invalid_config') {
    io.err('test_candidates_missing');
    return CHECK_ERROR_EXIT;
  }
  // The report text ends with a new line; the output adds it.
  io.out(reportText(report).slice(0, -1));
  return EXIT_CODES[report.status];
}
