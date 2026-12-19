// A Redis of its own for each test file. It is always a new container, also when TEST_REDIS_URL
// is set: a test can stop it or flush it, and no other test file uses it. The host port is fixed,
// so the URL is the same after stopServer() and startServer(). The server has no persistence:
// a stop removes all data.
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { Redis } from 'ioredis';
import { GenericContainer, Wait } from 'testcontainers';
import { freePort } from './free-port.js';
import { removeContainer } from './remove-container.js';

const run = promisify(execFile);

const IMAGE = 'redis:7-alpine';
const CONTAINER_PORT = 6379;

export interface OwnRedis {
  url: string; // redis://host:port, the same after stopServer() and startServer()
  stopServer(): Promise<void>; // docker stop: the data is lost (no persistence)
  startServer(): Promise<void>; // docker start, then wait for PONG
  stop(): Promise<void>; // remove the container
}

function ignore(): void {
  // The rejected connect() gives the error to the caller.
}

async function ping(url: string, password: string | undefined): Promise<boolean> {
  const redis = new Redis(url, {
    lazyConnect: true,
    connectTimeout: 1000,
    maxRetriesPerRequest: 0,
    retryStrategy: () => null,
    ...(password === undefined ? {} : { password }),
  });
  redis.on('error', ignore);
  try {
    await redis.connect();
    await redis.ping();
    return true;
  } catch {
    return false;
  } finally {
    redis.disconnect();
  }
}

async function waitForPong(url: string, password: string | undefined): Promise<void> {
  const deadline = Date.now() + 60_000;
  while (!(await ping(url, password))) {
    if (Date.now() > deadline) throw new Error('own Redis does not answer PING');
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
}

// With a password, the server starts with --requirepass. The URL does not hold the password.
export async function startOwnRedis(options: { password?: string } = {}): Promise<OwnRedis> {
  const { password } = options;
  const port = await freePort();
  const container = await new GenericContainer(IMAGE)
    .withCommand([
      'redis-server',
      '--save',
      '',
      '--appendonly',
      'no',
      ...(password === undefined ? [] : ['--requirepass', password]),
    ])
    .withExposedPorts({ container: CONTAINER_PORT, host: port })
    .withWaitStrategy(Wait.forListeningPorts())
    .start();
  const url = `redis://${container.getHost()}:${String(port)}`;
  const id = container.getId();
  await waitForPong(url, password);
  return {
    url,
    async stopServer() {
      await run('docker', ['stop', '-t', '0', id]);
    },
    async startServer() {
      await run('docker', ['start', id]);
      await waitForPong(url, password);
    },
    async stop() {
      await removeContainer(container);
    },
  };
}
