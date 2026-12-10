import { Injectable, type OnModuleDestroy } from '@nestjs/common';
import { Redis } from 'ioredis';
import pg from 'pg';

export type CheckState = 'up' | 'down';

const CHECK_TIMEOUT_MS = 2000;

function withTimeout<T>(work: Promise<T>, ms: number): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => {
      reject(new Error('timeout'));
    }, ms);
  });
  return Promise.race([work, timeout]).finally(() => {
    clearTimeout(timer);
  });
}

// A lazy client of a check. An error of the connection must not stop the process.
function checkClient(url: string): Redis {
  const redis = new Redis(url, {
    lazyConnect: true,
    connectTimeout: CHECK_TIMEOUT_MS,
    commandTimeout: CHECK_TIMEOUT_MS,
    maxRetriesPerRequest: 1,
  });
  redis.on('error', () => undefined);
  return redis;
}

async function stateOf(redis: Redis): Promise<CheckState> {
  try {
    await withTimeout(redis.ping(), CHECK_TIMEOUT_MS);
    return 'up';
  } catch {
    return 'down';
  }
}

// Checks PostgreSQL, Redis and, with a queue URL, the Redis of the queues (R1-39; its own client,
// also when the 2 URLs are equal). Each check takes 2 seconds at most. The error of a check is not
// given to the caller: it can hold a host name or a password.
@Injectable()
export class HealthService implements OnModuleDestroy {
  private readonly pool: pg.Pool;
  private readonly redis: Redis;
  private readonly queueRedis: Redis | null;

  constructor(databaseUrl: string, redisUrl: string, queueRedisUrl: string | null) {
    this.pool = new pg.Pool({
      connectionString: databaseUrl,
      max: 2,
      connectionTimeoutMillis: CHECK_TIMEOUT_MS,
      query_timeout: CHECK_TIMEOUT_MS,
    });
    // An error of an idle client must not stop the process.
    this.pool.on('error', () => undefined);
    this.redis = checkClient(redisUrl);
    this.queueRedis = queueRedisUrl === null ? null : checkClient(queueRedisUrl);
  }

  async postgres(): Promise<CheckState> {
    try {
      await withTimeout(this.pool.query('select 1'), CHECK_TIMEOUT_MS);
      return 'up';
    } catch {
      return 'down';
    }
  }

  redisState(): Promise<CheckState> {
    return stateOf(this.redis);
  }

  // null: the group has no queue URL (the admin group adds no job).
  async queueRedisState(): Promise<CheckState | null> {
    return this.queueRedis === null ? null : stateOf(this.queueRedis);
  }

  async onModuleDestroy(): Promise<void> {
    this.queueRedis?.disconnect();
    this.redis.disconnect();
    await this.pool.end().catch(() => undefined);
  }
}
