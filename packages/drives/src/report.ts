import type { RunnerReport } from './types.js';

/** The text of a report: 2-space JSON and a new line. The same report gives the same text. */
export function reportText(report: RunnerReport): string {
  return `${JSON.stringify(report, null, 2)}\n`;
}
