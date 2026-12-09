// `drive-config open-points`: the questions for the owner (design §8.3), each with the test
// candidates whose result differs from the legacy result (design §11.4). No database.
import { readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { DRIVE_CODE_PATTERN, parseOpenPoints, runDrive } from '@prb/drives';
import type { OpenPoint, RunnerReport } from '@prb/drives';
import type { RuleError } from '@prb/rules';
import type { CliIo } from './check-command.js';
import { readDriveFiles, readOpenPointList } from './files.js';

/** The exit code of a file that is not valid, a missing root and a usage error. */
export const OPEN_POINTS_ERROR_EXIT = 2;

export const OPEN_POINTS_USAGE = 'usage: drive-config open-points [--root <dir>]';

/** The most candidate ids in 1 line `Legacy differences`. */
const MAX_IDS = 10;

const CONFIG_NAME = /^v([1-9][0-9]{0,5})\.json$/;

/** `<driveCode>/<candidateId>` of each result with a legacy difference of the point `id`. */
function differencesOf(id: string, reports: readonly RunnerReport[]): string[] {
  return reports.flatMap((report) =>
    report.openPointResults
      .filter((result) => result.openPoint === id && result.differsFromLegacy)
      .map((result) => `${report.driveCode ?? ''}/${result.candidateId}`),
  );
}

function differencesLine(ids: readonly string[]): string {
  const count = `${String(ids.length)} test candidate${ids.length === 1 ? '' : 's'}`;
  if (ids.length === 0) {
    return `Legacy differences: ${count}`;
  }
  const shown = ids.slice(0, MAX_IDS).join(', ');
  const more = ids.length > MAX_IDS ? `, and ${String(ids.length - MAX_IDS)} more` : '';
  return `Legacy differences: ${count} (${shown}${more})`;
}

/** An option as a list line; the letter is added when the text does not start with it. */
function optionLine(option: string, index: number): string {
  const letter = 'ABCDEFGHIJ'.charAt(index);
  return option.startsWith(`${letter}: `) ? `- ${option}` : `- ${letter}: ${option}`;
}

/** The Markdown text of the open points and of the legacy differences of each drive. */
export function openPointsMarkdown(points: OpenPoint[], reports: RunnerReport[]): string {
  return points
    .map((point) =>
      [
        `### ${point.id}: ${point.question}`,
        '',
        `Source: ${point.source}`,
        '',
        `Drives: ${point.drives.join(', ')}`,
        '',
        `Now: ${point.current}`,
        '',
        'Options:',
        '',
        ...point.options.map(optionLine),
        '',
        `Recommendation: ${point.recommendation}`,
        '',
        point.decision === undefined
          ? 'Decision: open'
          : `Decision (${point.decision.date}): ${point.decision.text}`,
        '',
        differencesLine(differencesOf(point.id, reports)),
        '',
      ].join('\n'),
    )
    .join('\n');
}

function errorLines(file: string, errors: readonly RuleError[]): string[] {
  return errors.map((error) =>
    error.path === '' ? `${file}: ${error.code}` : `${file} ${error.path}: ${error.code}`,
  );
}

function compareText(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

/** The file name of the newest configuration version of a folder, or `null`. */
async function newestConfig(folder: string): Promise<string | null> {
  let newest: { name: string; version: number } | null = null;
  for (const entry of await readdir(folder, { withFileTypes: true })) {
    const match = CONFIG_NAME.exec(entry.name);
    if (match?.[1] !== undefined) {
      const version = Number(match[1]);
      if (newest === null || version > newest.version) {
        newest = { name: entry.name, version };
      }
    }
  }
  return newest?.name ?? null;
}

type ReportsResult = { ok: true; reports: RunnerReport[] } | { ok: false; lines: string[] };

/**
 * The report of the newest version of each drive folder of the root (folder name order). A drive
 * without a candidate file has no report; its configuration is still checked.
 */
async function driveReports(root: string): Promise<ReportsResult> {
  const folders = (await readdir(root, { withFileTypes: true }))
    .filter((entry) => entry.isDirectory() && DRIVE_CODE_PATTERN.test(entry.name))
    .map((entry) => entry.name)
    .sort(compareText);
  const reports: RunnerReport[] = [];
  const lines: string[] = [];
  for (const folder of folders) {
    const name = await newestConfig(join(root, folder));
    if (name === null) {
      continue;
    }
    const configFile = `${folder}/${name}`;
    const read = await readDriveFiles(join(root, folder, name), root);
    if (!read.ok) {
      lines.push(`${configFile}: ${read.code}`);
      continue;
    }
    const { files } = read;
    const report = runDrive({ ...files, candidates: files.candidates ?? new Uint8Array(0) });
    if (report.status === 'invalid_config') {
      lines.push(...errorLines(configFile, report.errors));
    } else if (files.candidates !== null) {
      if (report.status === 'invalid_file') {
        const candidateFile = configFile.replace(/\.json$/, '.candidates.json');
        lines.push(...errorLines(candidateFile, report.errors));
      } else {
        reports.push(report);
      }
    }
  }
  return lines.length > 0 ? { ok: false, lines } : { ok: true, reports };
}

/** Prints the open point list of the drives root. Exit code 0, or 2 for a file with an error. */
export async function runOpenPoints(root: string, io: CliIo): Promise<number> {
  const list = await readOpenPointList(root);
  if (!list.ok) {
    io.err(list.code === 'file_not_found' ? 'file not found' : 'invalid_file_name');
    return OPEN_POINTS_ERROR_EXIT;
  }
  const points = parseOpenPoints(list.bytes);
  if (!points.ok) {
    for (const line of errorLines('open-points.json', points.errors)) {
      io.err(line);
    }
    return OPEN_POINTS_ERROR_EXIT;
  }
  const reports = await driveReports(root);
  if (!reports.ok) {
    for (const line of reports.lines) {
      io.err(line);
    }
    return OPEN_POINTS_ERROR_EXIT;
  }
  const text = openPointsMarkdown(points.points, reports.reports);
  // The text ends with a new line; the output adds it.
  for (const line of text === '' ? [] : text.slice(0, -1).split('\n')) {
    io.out(line);
  }
  return 0;
}
