import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import cookieParser from 'cookie-parser';
import { env } from './config/env';
import { apiRateLimiter } from './middleware/rateLimit.middleware';
import { requireAuth } from './middleware/auth.middleware';
import { errorMiddleware } from './middleware/error.middleware';
import authRoutes from './routes/auth.routes';
import slackRoutes from './routes/slack.routes';
import senderRoutes from './routes/sender.routes';
import emailRoutes from './routes/email.routes';
import campaignRoutes from './routes/campaign.routes';
import { createBullBoardRouter } from './queues/bullBoard';
import { emailQueue } from './queues/email.queue';

export function createApp() {
  const app = express();

  app.set('trust proxy', 1);

  app.use(
    helmet({
      contentSecurityPolicy: false, // Allow Bull Board assets when rendered
    })
  );

  app.use(
    cors({
      origin: env.FRONTEND_URL,
      credentials: true,
    })
  );

  app.use(express.json({ limit: '2mb' }));
  app.use(express.urlencoded({ extended: true }));
  app.use(cookieParser());

  app.get('/health', (_req, res) => {
    res.json({ status: 'ok', timestamp: new Date().toISOString() });
  });

  app.use('/api', apiRateLimiter);

  app.use('/api/auth', authRoutes);
  app.use('/api/slack', slackRoutes);
  app.use('/api/senders', senderRoutes);
  app.use('/api/emails', emailRoutes);
  app.use('/api/campaigns', campaignRoutes);

  // Protected queue summary API for dashboard UI
  app.get('/api/queues/summary', requireAuth, async (_req, res, next) => {
    try {
      const counts = await emailQueue.getJobCounts(
        'waiting',
        'delayed',
        'active',
        'completed',
        'failed'
      );
      res.json({ success: true, queue: emailQueue.name, counts });
    } catch (err) {
      next(err);
    }
  });

  // Protected Bull Board dashboard
  app.use('/admin/queues', requireAuth, createBullBoardRouter());

  app.use(errorMiddleware);

  return app;
}
