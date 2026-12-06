// A CliIo that records every line, for the tests of runCli.
import type { CliIo } from '../../src/index.js';

export interface RecordedIo extends CliIo {
  out(line: string): void;
  err(line: string): void;
  readonly lines: string[]; // stdout and stderr lines together
}

export function recordIo(): RecordedIo {
  const lines: string[] = [];
  return {
    lines,
    out: (line) => lines.push(line),
    err: (line) => lines.push(line),
  };
}
