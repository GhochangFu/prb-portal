import { Injectable, type OnModuleDestroy } from '@nestjs/common';
import { Redis } from 'ioredis';
import pg from 'pg';

export type CheckState = 'up' | 'down';

export const CHECK_TIMEOUT_MS = 2000;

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

// Checks PostgreSQL and Redis. Each check takes 2 seconds at most. The error of a check is not
// given to the caller: it can hold a host name or a password.
@Injectable()
export class HealthService implements OnModuleDestroy {
  private readonly pool: pg.Pool;
  private readonly redis: Redis;

  constructor(databaseUrl: string, redisUrl: string) {
    this.pool = new pg.Pool({
      connectionString: databaseUrl,
      max: 2,
      connectionTimeoutMillis: CHECK_TIMEOUT_MS,
      query_timeout: CHECK_TIMEOUT_MS,
    });
    // An error of an idle client must not stop the process.
    this.pool.on('error', () => undefined);
    this.redis = new Redis(redisUrl, {
      lazyConnect: true,
      connectTimeout: CHECK_TIMEOUT_MS,
      commandTimeout: CHECK_TIMEOUT_MS,
      maxRetriesPerRequest: 1,
    });
    this.redis.on('error', () => undefined);
  }

  async postgres(): Promise<CheckState> {
    try {
      await withTimeout(this.pool.query('select 1'), CHECK_TIMEOUT_MS);
      return 'up';
    } catch {
      return 'down';
    }
  }

  async redisState(): Promise<CheckState> {
    try {
      await withTimeout(this.redis.ping(), CHECK_TIMEOUT_MS);
      return 'up';
    } catch {
      return 'down';
    }
  }

  async onModuleDestroy(): Promise<void> {
    this.redis.disconnect();
    await this.pool.end().catch(() => undefined);
  }
}
