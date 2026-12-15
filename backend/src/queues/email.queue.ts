import { Queue, QueueEvents } from 'bullmq';
import { createRedisConnection } from '../config/redis';

export const EMAIL_QUEUE_NAME = 'email-sending-queue';

export interface EmailJobPayload {
  emailId: string;
  userId: string;
  senderId: string;
  campaignId: string;
}

const queueConnection = createRedisConnection('bullmq-queue');
const eventsConnection = createRedisConnection('bullmq-events');

export const emailQueue = new Queue<EmailJobPayload>(EMAIL_QUEUE_NAME, {
  connection: queueConnection,
  defaultJobOptions: {
    attempts: 5,
    backoff: {
      type: 'exponential',
      delay: 5000,
    },
    removeOnComplete: {
      age: 86400, // keep 24 hours
      count: 2000,
    },
    removeOnFail: {
      age: 604800, // keep 7 days
    },
  },
});

export const emailQueueEvents = new QueueEvents(EMAIL_QUEUE_NAME, {
  connection: eventsConnection,
});

export function getStableJobId(emailId: string): string {
  return `email-${emailId}`;
}

export async function enqueueEmailJob(
  payload: EmailJobPayload,
  scheduledAt: Date
): Promise<string> {
  const delayMs = Math.max(0, scheduledAt.getTime() - Date.now());
  const jobId = getStableJobId(payload.emailId);

  await emailQueue.add('send-email', payload, {
    jobId,
    delay: delayMs,
  });

  return jobId;
}

export async function closeEmailQueue(): Promise<void> {
  await emailQueueEvents.close();
  await emailQueue.close();
  await queueConnection.quit();
  await eventsConnection.quit();
}
