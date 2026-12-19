// A second PostgreSQL server for the tests of a drive on its own server. The host port is fixed,
// so the address is the same after stop() and start() (the drive_database row keeps it).
import { execFile } from 'node:child_process';
import { createServer } from 'node:net';
import { promisify } from 'node:util';
import { removeContainer } from '@prb/testing';
import { PostgreSqlContainer } from '@testcontainers/postgresql';
import pg from 'pg';

const run = promisify(execFile);

export interface SecondServer {
  adminUrl: string;
  host: string;
  port: number;
  stop(): Promise<void>; // docker stop: the container stays
  start(): Promise<void>; // docker start, then wait until `select 1` works
  remove(): Promise<void>;
}

async function freePort(): Promise<number> {
  const server = createServer();
  await new Promise<void>((resolve) => server.listen(0, resolve));
  const address = server.address();
  const port = typeof address === 'object' && address !== null ? address.port : 0;
  await new Promise<void>((resolve) => {
    server.close(() => {
      resolve();
    });
  });
  return port;
}

async function waitUntilReady(url: string): Promise<void> {
  const deadline = Date.now() + 60_000;
  for (;;) {
    const client = new pg.Client({ connectionString: url });
    client.on('error', () => undefined);
    try {
      await client.connect();
      await client.query('select 1');
      return;
    } catch (error) {
      if (Date.now() > deadline) throw error;
      await new Promise((resolve) => setTimeout(resolve, 200));
    } finally {
      await client.end().catch(() => undefined);
    }
  }
}

export async function startSecondServer(): Promise<SecondServer> {
  const port = await freePort();
  const container = await new PostgreSqlContainer('postgres:16-alpine')
    .withExposedPorts({ container: 5432, host: port })
    .start();
  const adminUrl = container.getConnectionUri();
  const id = container.getId();
  return {
    adminUrl,
    host: new URL(adminUrl).hostname,
    port,
    async stop() {
      await run('docker', ['stop', '-t', '0', id]);
    },
    async start() {
      await run('docker', ['start', id]);
      await waitUntilReady(adminUrl);
    },
    async remove() {
      await removeContainer(container);
    },
  };
}
