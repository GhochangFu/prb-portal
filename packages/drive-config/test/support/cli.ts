// The output of the command in a test: in the test process (recordIo) or as a process (runProcess).
import { execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';

/** The built entry file of the command. */
export const CLI_JS = fileURLToPath(new URL('../../dist/cli.js', import.meta.url));

/** The lines of stdout and stderr of 1 run in the test process, apart. */
export interface RecordedIo {
  out: string[];
  err: string[];
  io: { out(line: string): void; err(line: string): void };
  /** The stdout text as the process writes it (each line with a new line). */
  stdout(): string;
}

export function recordIo(): RecordedIo {
  const out: string[] = [];
  const err: string[] = [];
  return {
    out,
    err,
    io: {
      out: (line) => out.push(line),
      err: (line) => err.push(line),
    },
    stdout: () => out.map((line) => `${line}\n`).join(''),
  };
}

export interface ProcessResult {
  code: number;
  stdout: string;
  stderr: string;
}

/**
 * Starts `node dist/cli.js <args>` with a minimal environment (PATH, HOME and `env`). Never
 * rejects: a failed start gives the code -1.
 */
export function runProcess(
  args: readonly string[],
  env: Record<string, string> = {},
): Promise<ProcessResult> {
  return new Promise((resolve) => {
    execFile(
      process.execPath,
      [CLI_JS, ...args],
      {
        env: { PATH: process.env.PATH ?? '', HOME: process.env.HOME ?? '', ...env },
        timeout: 120_000,
        maxBuffer: 64 * 1024 * 1024,
      },
      (error, stdout, stderr) => {
        const code = error === null ? 0 : typeof error.code === 'number' ? error.code : -1;
        resolve({ code, stdout, stderr });
      },
    );
  });
}
