/**
 * The acceptance candidates in a browser page (TC-R1-10-37). The runner comes from `dist`, the
 * output of the build. The Vite server of Vitest serves it to the page with no Node polyfill. The
 * files of `drives/` come as text through `import.meta.glob`.
 */
import { expect, it } from 'vitest';
import { reportText, runDrive } from '../dist/index.js';

/** The time zone of 1 browser case. */
export interface SuiteOptions {
  tc: string;
  timeZone: string;
  offsetMinutes: number;
}

/** The text of each JSON file of `drives/`, by its path (Vite reads them when it loads this module). */
function driveFiles(): Record<string, string> {
  return import.meta.glob('../../../drives/**/*.json', {
    query: '?raw',
    import: 'default',
    eager: true,
  });
}

const PREFIX = '../../../drives/';

/** The files of 1 name (for example `v1.json`) in the drive folders, by drive code, sorted. */
function filesNamed(files: Record<string, string>, name: string): [string, string][] {
  const found: [string, string][] = [];
  for (const [path, text] of Object.entries(files)) {
    const parts = path.slice(PREFIX.length).split('/');
    if (path.startsWith(PREFIX) && parts.length === 2 && parts[1] === name) {
      found.push([parts[0] ?? '', text]);
    }
  }
  return found.sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
}

interface DriveRun {
  code: string;
  committed: string;
  actual: string;
  status: string;
  processType: string;
}

/** Runs each drive of 1 version (1 or 2) in 1 loop with no `await` and no global `process`. */
function runAll(files: Record<string, string>, version: 1 | 2 = 1): DriveRun[] {
  const encoder = new TextEncoder();
  const configs = filesNamed(files, `v${String(version)}.json`);
  const openPoints = files[`${PREFIX}open-points.json`];
  const saved = Object.getOwnPropertyDescriptor(globalThis, 'process');
  const runs: DriveRun[] = [];
  try {
    if (saved !== undefined) {
      Reflect.deleteProperty(globalThis, 'process');
    }
    for (const [code, config] of configs) {
      const report = runDrive({
        configPath: `drives/${code}/v${String(version)}.json`,
        config: encoder.encode(config),
        candidates: encoder.encode(
          files[`${PREFIX}${code}/v${String(version)}.candidates.json`] ?? '',
        ),
        openPoints: openPoints === undefined ? null : encoder.encode(openPoints),
      });
      runs.push({
        code,
        committed: files[`${PREFIX}${code}/v${String(version)}.report.json`] ?? '',
        actual: reportText(report),
        status: report.status,
        processType: typeof process,
      });
    }
  } finally {
    if (saved !== undefined) {
      Object.defineProperty(globalThis, 'process', saved);
    }
  }
  return runs;
}

/** Defines the 3 tests of 1 browser case. */
export function defineReportSuite(options: SuiteOptions): void {
  const { tc } = options;

  it(`${tc} the page has the time zone of the case`, () => {
    expect(new Date(2024, 0, 1).getTimezoneOffset()).toBe(options.offsetMinutes);
    // ICU can give an older name of the same zone (Asia/Calcutta for Asia/Kolkata).
    const zone = new Intl.DateTimeFormat('en', { timeZone: options.timeZone }).resolvedOptions()
      .timeZone;
    expect([options.timeZone, zone]).toContain(Intl.DateTimeFormat().resolvedOptions().timeZone);
  });

  it(`${tc} each browser report is byte-equal to the committed Node report`, () => {
    const runs = runAll(driveFiles());
    expect(runs.map((run) => run.code)).toStrictEqual([
      'kp_cons_2024',
      'kp_si_2023',
      'wbp_cons_2024',
      'wbp_si_2024',
    ]);
    for (const run of runs) {
      expect(run.processType, run.code).toBe('undefined');
      expect(run.status, run.code).toBe('passed');
      expect(run.committed.length, run.code).toBeGreaterThan(0);
      expect(run.actual, run.code).toBe(run.committed);
    }
  });

  it(`TC-R1-61-78 the browser reports of v2 (${options.timeZone})`, () => {
    const runs = runAll(driveFiles(), 2);
    expect(runs.map((run) => run.code)).toStrictEqual([
      'kp_cons_2024',
      'wbp_cons_2024',
      'wbp_si_2024',
    ]);
    for (const run of runs) {
      expect(run.processType, run.code).toBe('undefined');
      expect(run.status, run.code).toBe('passed');
      expect(run.committed.length, run.code).toBeGreaterThan(0);
      expect(run.actual, run.code).toBe(run.committed);
    }
  });

  it(`${tc} the 7 configuration files are found`, () => {
    const files = driveFiles();
    expect(filesNamed(files, 'v1.json')).toHaveLength(4);
    expect(filesNamed(files, 'v2.json')).toHaveLength(3);
    expect(filesNamed(files, 'v2.candidates.json')).toHaveLength(3);
    expect(filesNamed(files, 'v2.report.json')).toHaveLength(3);
    expect(filesNamed(files, 'v1.candidates.json')).toHaveLength(4);
    expect(filesNamed(files, 'v1.report.json')).toHaveLength(4);
    expect(Object.hasOwn(files, `${PREFIX}open-points.json`)).toBe(true);
  });
}
