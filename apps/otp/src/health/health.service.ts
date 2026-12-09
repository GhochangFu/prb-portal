import { Inject, Injectable, type OnModuleDestroy } from '@nestjs/common';
import { Redis } from 'ioredis';
import { REDIS_QUEUE_URL, REDIS_URL } from '../tokens.js';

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

// A lazy client of the check. An error of the connection must not stop the process.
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

// Checks the 2 Redis servers that the OTP service uses: the Redis of the OTP state and the Redis of
// the queue (R1-39). The queue Redis has its own client, also when the 2 URLs are equal. Each check
// takes 2 seconds at most. The error of a check is not given to the caller: it can hold a host name
// or a password.
@Injectable()
export class HealthService implements OnModuleDestroy {
  private readonly redis: Redis;
  private readonly queueRedis: Redis;

  constructor(@Inject(REDIS_URL) redisUrl: string, @Inject(REDIS_QUEUE_URL) redisQueueUrl: string) {
    this.redis = checkClient(redisUrl);
    this.queueRedis = checkClient(redisQueueUrl);
  }

  redisState(): Promise<CheckState> {
    return stateOf(this.redis);
  }

  queueRedisState(): Promise<CheckState> {
    return stateOf(this.queueRedis);
  }

  onModuleDestroy(): void {
    this.queueRedis.disconnect();
    this.redis.disconnect();
  }
}
