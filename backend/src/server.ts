import { env } from './config/env';
import { prisma } from './config/prisma';
import { redis } from './config/redis';
import { closeEmailQueue } from './queues/email.queue';
import { ensureEmailIndex } from './integrations/elasticsearch/elasticsearch.service';
import { createApp } from './app';
import { logger } from './utils/logger';

async function bootstrap() {
  await prisma.$connect();
  logger.info('Connected to PostgreSQL');

  await ensureEmailIndex();

  const app = createApp();
  const server = app.listen(env.PORT, () => {
    logger.info(`ReachInbox Backend listening on http://localhost:${env.PORT}`);
  });

  const shutdown = async (signal: string) => {
    logger.info(`Received ${signal}, shutting down HTTP server...`);
    server.close(async () => {
      await closeEmailQueue();
      await redis.quit();
      await prisma.$disconnect();
      logger.info('Graceful shutdown complete');
      process.exit(0);
    });
  };

  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));
}

bootstrap().catch((err) => {
  logger.error('Failed to start backend server', {
    error: err instanceof Error ? err.message : String(err),
  });
  process.exit(1);
});
