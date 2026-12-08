// Entry file of the command line tool (runs as a process). The work is in run-cli.ts.
import { runDriveConfigCli } from './run-cli.js';

process.exitCode = await runDriveConfigCli(process.argv.slice(2), process.env, {
  out: (line) => process.stdout.write(`${line}\n`),
  err: (line) => process.stderr.write(`${line}\n`),
});
