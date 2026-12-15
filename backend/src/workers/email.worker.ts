import { Worker, Job, DelayedError } from 'bullmq';
import { env } from '../config/env';
import { prisma } from '../config/prisma';
import { createRedisConnection } from '../config/redis';
import { EMAIL_QUEUE_NAME, EmailJobPayload } from '../queues/email.queue';
import {
  reserveSendingSlot,
  acquireSlackRateLimitNotificationLock,
} from '../services/rateLimit.service';
import { sendEmail } from '../integrations/smtp/smtp.service';
import { sendSlackRateLimitNotification } from '../integrations/slack/slack.service';
import {
  buildEmailSearchDocument,
  createOutboxEmailEvent,
  processPendingOutboxEvents,
} from '../services/outbox.service';
import { logger } from '../utils/logger';

function isAmbiguousSmtpError(err: unknown): boolean {
  const e = err as { code?: string; message?: string };
  const code = e?.code || '';
  const msg = (e?.message || '').toLowerCase();
  // Network/socket drop mid-transmission where server may or may not have accepted DATA
  return (
    code === 'ETIMEDOUT' ||
    code === 'ESOCKET' ||
    code === 'ECONNRESET' ||
    msg.includes('socket close') ||
    msg.includes('unexpected end of file')
  );
}

export async function processEmailJob(job: Job<EmailJobPayload>, token?: string): Promise<void> {
  const { emailId } = job.data;

  const email = await prisma.email.findUnique({
    where: { id: emailId },
    include: {
      sender: true,
      campaign: true,
    },
  });

  if (!email) {
    logger.warn('Email record not found for job; skipping', { emailId, jobId: job.id });
    return;
  }

  if (email.status === 'SENT') {
    logger.info('Email already marked SENT; skipping duplicate delivery', { emailId });
    return;
  }

  if (email.status === 'DELIVERY_UNKNOWN') {
    logger.warn('Email is in DELIVERY_UNKNOWN state; skipping automatic resend', { emailId });
    return;
  }

  // Atomic conditional claim in PostgreSQL
  const claimed = await prisma.email.updateMany({
    where: {
      id: emailId,
      status: { in: ['SCHEDULED', 'RETRYING'] },
    },
    data: {
      status: 'PROCESSING',
    },
  });

  if (claimed.count === 0) {
    logger.info('Email already claimed by another worker; skipping', { emailId });
    return;
  }

  const effectiveHourlyLimit = Math.min(
    email.campaign.hourlyLimit || env.MAX_EMAILS_PER_HOUR_PER_SENDER,
    email.sender.hourlyLimit || env.MAX_EMAILS_PER_HOUR_PER_SENDER
  );
  const effectiveMinDelayMs =
    email.campaign.delayBetweenEmails ?? env.MIN_DELAY_MS;

  // Atomic Redis rate-limit + min-delay reservation
  const reservation = await reserveSendingSlot(
    email.senderId,
    email.id,
    effectiveHourlyLimit,
    effectiveMinDelayMs
  );

  if (!reservation.allowed) {
    const rescheduledAt = new Date(reservation.retryAtMs);

    await prisma.email.update({
      where: { id: email.id },
      data: {
        status: 'SCHEDULED',
        scheduledAt: rescheduledAt,
      },
    });

    if (reservation.reason === 'HOURLY_LIMIT_REACHED') {
      const shouldNotify = await acquireSlackRateLimitNotificationLock(
        email.senderId,
        reservation.hourBucket
      );
      if (shouldNotify) {
        await sendSlackRateLimitNotification({
          userId: email.userId,
          senderEmail: email.sender.email,
          hourlyLimit: effectiveHourlyLimit,
          windowStart: reservation.windowStart,
          windowEnd: reservation.windowEnd,
        });
      }
    }

    logger.info('Rescheduling email job due to rate limit / min delay', {
      emailId: email.id,
      reason: reservation.reason,
      retryAt: rescheduledAt.toISOString(),
    });

    if (token) {
      await job.moveToDelayed(reservation.retryAtMs, token);
      throw new DelayedError();
    } else {
      throw new Error(`Rate limited (${reservation.reason}); retry at ${rescheduledAt.toISOString()}`);
    }
  }

  const attemptNumber = email.attemptCount + 1;
  const attempt = await prisma.emailSendAttempt.create({
    data: {
      emailId: email.id,
      attemptNumber,
      status: 'STARTED',
    },
  });

  await prisma.email.update({
    where: { id: email.id },
    data: { attemptCount: attemptNumber },
  });

  try {
    const result = await sendEmail({
      sender: email.sender,
      recipient: email.recipient,
      subject: email.subject,
      body: email.body,
    });

    const sentAt = new Date();

    await prisma.$transaction(async (tx) => {
      const updated = await tx.email.update({
        where: { id: email.id },
        data: {
          status: 'SENT',
          sentAt,
          providerMessageId: result.messageId,
          etherealPreviewUrl: result.previewUrl,
          errorMessage: null,
        },
      });

      await tx.emailSendAttempt.update({
        where: { id: attempt.id },
        data: {
          status: 'SUCCEEDED',
          providerMessageId: result.messageId,
          finishedAt: sentAt,
        },
      });

      await tx.rateLimitReservation.updateMany({
        where: { emailId: email.id, status: 'RESERVED' },
        data: { status: 'CONSUMED' },
      });

      await createOutboxEmailEvent(
        tx,
        buildEmailSearchDocument({
          id: updated.id,
          userId: updated.userId,
          senderId: updated.senderId,
          senderEmail: email.sender.email,
          campaignId: updated.campaignId,
          recipient: updated.recipient,
          subject: updated.subject,
          body: updated.body,
          status: updated.status,
          scheduledAt: updated.scheduledAt,
          sentAt: updated.sentAt,
          failedAt: updated.failedAt,
        })
      );
    });

    // Best-effort immediate outbox flush
    await processPendingOutboxEvents(10);
  } catch (err) {
    const errorMessage = err instanceof Error ? err.message : String(err);
    const ambiguous = isAmbiguousSmtpError(err);
    const maxAttempts = job.opts.attempts ?? 5;
    const isFinalAttempt = job.attemptsMade + 1 >= maxAttempts;

    if (ambiguous) {
      await prisma.$transaction(async (tx) => {
        const updated = await tx.email.update({
          where: { id: email.id },
          data: {
            status: 'DELIVERY_UNKNOWN',
            errorMessage: `Ambiguous SMTP result: ${errorMessage}`,
          },
        });

        await tx.emailSendAttempt.update({
          where: { id: attempt.id },
          data: {
            status: 'AMBIGUOUS',
            errorMessage,
            finishedAt: new Date(),
          },
        });

        await createOutboxEmailEvent(
          tx,
          buildEmailSearchDocument({
            id: updated.id,
            userId: updated.userId,
            senderId: updated.senderId,
            senderEmail: email.sender.email,
            campaignId: updated.campaignId,
            recipient: updated.recipient,
            subject: updated.subject,
            body: updated.body,
            status: updated.status,
            scheduledAt: updated.scheduledAt,
            sentAt: updated.sentAt,
            failedAt: updated.failedAt,
          })
        );
      });

      logger.error('Ambiguous SMTP error; marked DELIVERY_UNKNOWN to avoid duplicate send', {
        emailId: email.id,
        error: errorMessage,
      });
      return;
    }

    const nextStatus = isFinalAttempt ? 'FAILED' : 'RETRYING';
    const failedAt = isFinalAttempt ? new Date() : null;

    await prisma.$transaction(async (tx) => {
      const updated = await tx.email.update({
        where: { id: email.id },
        data: {
          status: nextStatus,
          failedAt,
          errorMessage,
        },
      });

      await tx.emailSendAttempt.update({
        where: { id: attempt.id },
        data: {
          status: 'FAILED',
          errorMessage,
          finishedAt: new Date(),
        },
      });

      await createOutboxEmailEvent(
        tx,
        buildEmailSearchDocument({
          id: updated.id,
          userId: updated.userId,
          senderId: updated.senderId,
          senderEmail: email.sender.email,
          campaignId: updated.campaignId,
          recipient: updated.recipient,
          subject: updated.subject,
          body: updated.body,
          status: updated.status,
          scheduledAt: updated.scheduledAt,
          sentAt: updated.sentAt,
          failedAt: updated.failedAt,
        })
      );
    });

    logger.error('Email send attempt failed', {
      emailId: email.id,
      attemptNumber,
      nextStatus,
      error: errorMessage,
    });

    if (!isFinalAttempt) {
      throw err; // Let BullMQ retry with exponential backoff
    }
  }
}

export function startEmailWorker() {
  const workerConnection = createRedisConnection('bullmq-worker');

  const worker = new Worker<EmailJobPayload>(
    EMAIL_QUEUE_NAME,
    async (job, token) => {
      await processEmailJob(job, token);
    },
    {
      connection: workerConnection,
      concurrency: env.WORKER_CONCURRENCY,
    }
  );

  worker.on('completed', (job) => {
    logger.info('Worker completed email job', { jobId: job.id, emailId: job.data.emailId });
  });

  worker.on('failed', (job, err) => {
    logger.error('Worker job failed', {
      jobId: job?.id,
      emailId: job?.data?.emailId,
      error: err.message,
    });
  });

  // Periodic outbox flush for Elasticsearch reliability
  const outboxTimer = setInterval(() => {
    processPendingOutboxEvents(25).catch((err) => {
      logger.warn('Outbox background flush error', {
        error: err instanceof Error ? err.message : String(err),
      });
    });
  }, 10000);

  const shutdown = async (signal: string) => {
    logger.info(`Received ${signal}, shutting down email worker gracefully...`);
    clearInterval(outboxTimer);
    await worker.close();
    await workerConnection.quit();
    await prisma.$disconnect();
    process.exit(0);
  };

  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));

  logger.info('BullMQ Email Worker started', {
    concurrency: env.WORKER_CONCURRENCY,
    minDelayMs: env.MIN_DELAY_MS,
    maxEmailsPerHourPerSender: env.MAX_EMAILS_PER_HOUR_PER_SENDER,
  });

  return worker;
}

if (require.main === module) {
  startEmailWorker();
}
