import Redis from 'ioredis';
import { env } from './env';
import { logger } from '../utils/logger';

export function createRedisConnection(name = 'default'): Redis {
  const client = new Redis({
    host: env.REDIS_HOST,
    port: env.REDIS_PORT,
    password: env.REDIS_PASSWORD || undefined,
    maxRetriesPerRequest: null, // Required by BullMQ
    enableReadyCheck: true,
    retryStrategy(times) {
      const delay = Math.min(times * 200, 5000);
      return delay;
    },
  });

  client.on('connect', () => {
    logger.info(`Redis (${name}) connected`, { host: env.REDIS_HOST, port: env.REDIS_PORT });
  });

  client.on('error', (err) => {
    logger.error(`Redis (${name}) error`, { error: err.message });
  });

  return client;
}

export const redis = createRedisConnection('main');
