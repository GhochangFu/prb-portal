// Real PostgreSQL and Redis for integration tests (docs/process/delivery.md §3).
// If TEST_POSTGRES_URL or TEST_REDIS_URL is set (for example the CI services), the helper gives
// that URL and stop() does nothing. If not, it starts a container with Testcontainers.
import { PostgreSqlContainer } from '@testcontainers/postgresql';
import { RedisContainer } from '@testcontainers/redis';
import { removeContainer } from './remove-container.js';

export interface StartedService {
  url: string;
  stop(): Promise<void>;
}

const POSTGRES_IMAGE = 'postgres:16-alpine';
const REDIS_IMAGE = 'redis:7-alpine';

function fromEnv(name: string): StartedService | undefined {
  const url = process.env[name];
  if (!url) return undefined;
  return { url, stop: () => Promise.resolve() };
}

export async function startPostgres(): Promise<StartedService> {
  const external = fromEnv('TEST_POSTGRES_URL');
  if (external) return external;
  const container = await new PostgreSqlContainer(POSTGRES_IMAGE).start();
  return {
    url: container.getConnectionUri(),
    stop: async () => {
      await removeContainer(container);
    },
  };
}

export async function startRedis(): Promise<StartedService> {
  const external = fromEnv('TEST_REDIS_URL');
  if (external) return external;
  const container = await new RedisContainer(REDIS_IMAGE).start();
  return {
    url: container.getConnectionUrl(),
    stop: async () => {
      await removeContainer(container);
    },
  };
}
