import { describe, expect, it } from 'vitest';
import { reportText } from '../src/index.js';
import {
  ACCEPTANCE_CODES,
  CANDIDATE_FILE,
  committedReportFile,
  committedReportText,
  reportOf,
} from './acceptance/committed.js';
import { driveBytes } from './support/files.js';

describe('TC-R1-10-37 and TC-R1-10-35 the committed report files', () => {
  it.each(ACCEPTANCE_CODES)(
    'TC-R1-10-37 (node) each committed report file is the text of a new run in Node (%s)',
    (code) => {
      const text = reportText(reportOf(code, driveBytes(code, CANDIDATE_FILE)));
      expect(committedReportText(code)).toBe(text);
      expect(committedReportFile(code).status).toBe('passed');
    },
  );

  it.each(ACCEPTANCE_CODES)(
    'TC-R1-10-35 (report) the report text has no clock time (%s)',
    (code) => {
      const report = committedReportFile(code) as unknown as Record<string, unknown>;
      expect(Object.keys(report).filter((key) => /time|date|At$/i.test(key))).toStrictEqual([]);
    },
  );
});
