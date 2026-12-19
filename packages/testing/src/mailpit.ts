// A Mailpit server for the tests of the SMTP adapter: the image of infra/dev/docker-compose.yml.
// The SMTP port and the HTTP port are fixed host ports, so the URLs are the same after
// stopServer() and startServer(). The server has no credentials.
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { GenericContainer, Wait } from 'testcontainers';
import { freePort } from './free-port.js';
import { removeContainer } from './remove-container.js';

const run = promisify(execFile);

export const MAILPIT_IMAGE =
  'axllent/mailpit:v1.34.1@sha256:1c0beb8db617aa61841cfcbb166529a6c246f606059038e3b0bf08d609fbfb3d';
const SMTP_PORT = 1025;
const HTTP_PORT = 8025;

export interface StartedMailpit {
  smtpUrl: string; // smtp://host:port
  apiUrl: string; // http://host:port
  stopServer(): Promise<void>; // docker stop: the messages are lost
  startServer(): Promise<void>; // docker start, then wait until GET <apiUrl>/readyz gives 200
  stop(): Promise<void>; // remove the container
}

async function waitUntilReady(apiUrl: string): Promise<void> {
  const deadline = Date.now() + 60_000;
  for (;;) {
    const status = await fetch(`${apiUrl}/readyz`, { signal: AbortSignal.timeout(2000) }).then(
      (response) => response.status,
      () => 0,
    );
    if (status === 200) return;
    if (Date.now() > deadline) throw new Error('Mailpit is not ready');
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
}

export async function startMailpit(): Promise<StartedMailpit> {
  const smtpPort = await freePort();
  const httpPort = await freePort();
  const container = await new GenericContainer(MAILPIT_IMAGE)
    .withExposedPorts(
      { container: SMTP_PORT, host: smtpPort },
      { container: HTTP_PORT, host: httpPort },
    )
    .withWaitStrategy(Wait.forHttp('/readyz', HTTP_PORT))
    .start();
  const host = container.getHost();
  const apiUrl = `http://${host}:${String(httpPort)}`;
  const id = container.getId();
  await waitUntilReady(apiUrl);
  return {
    smtpUrl: `smtp://${host}:${String(smtpPort)}`,
    apiUrl,
    async stopServer() {
      await run('docker', ['stop', '-t', '0', id]);
    },
    async startServer() {
      await run('docker', ['start', id]);
      await waitUntilReady(apiUrl);
    },
    async stop() {
      await removeContainer(container);
    },
  };
}
