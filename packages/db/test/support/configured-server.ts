// A PostgreSQL server started with extra server settings (`postgres -c name=value`), and its
// server log. The postgres image writes the log to the container output.
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { removeContainer } from '@prb/testing';
import { PostgreSqlContainer } from '@testcontainers/postgresql';

const run = promisify(execFile);

export interface ConfiguredServer {
  adminUrl: string;
  logs(): Promise<string>; // stdout and stderr of the container so far
  stop(): Promise<void>;
}

export async function startConfiguredServer(
  settings: Readonly<Record<string, string>>,
): Promise<ConfiguredServer> {
  const command = ['postgres'];
  for (const [name, value] of Object.entries(settings)) command.push('-c', `${name}=${value}`);
  const container = await new PostgreSqlContainer('postgres:16-alpine')
    .withCommand(command)
    .start();
  const id = container.getId();
  return {
    adminUrl: container.getConnectionUri(),
    async logs() {
      const { stdout, stderr } = await run('docker', ['logs', id]);
      return `${stdout}\n${stderr}`;
    },
    async stop() {
      await removeContainer(container);
    },
  };
}
