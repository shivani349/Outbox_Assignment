import crypto from 'crypto';
import { EmailStatus } from '@prisma/client';
import { z } from 'zod';
import { env } from '../config/env';
import { prisma } from '../config/prisma';
import { enqueueEmailJob } from '../queues/email.queue';
import { buildEmailSearchDocument, createOutboxEmailEvent, processPendingOutboxEvents } from './outbox.service';
import { AppError } from '../middleware/error.middleware';

export const scheduleEmailSchema = z.object({
  senderId: z.string().min(1, 'senderId is required'),
  subject: z.string().trim().min(1, 'Subject is required').max(500),
  body: z.string().trim().min(1, 'Body is required'),
  recipients: z
    .array(z.string().trim().email('Invalid recipient email address'))
    .min(1, 'At least one valid recipient is required'),
  startTime: z.string().datetime({ message: 'startTime must be a valid ISO 8601 datetime' }),
  delayBetweenEmails: z.coerce.number().int().min(0).default(env.MIN_DELAY_MS),
  hourlyLimit: z.coerce.number().int().min(1).max(10000).default(env.MAX_EMAILS_PER_HOUR_PER_SENDER),
});

export type ScheduleEmailInput = z.infer<typeof scheduleEmailSchema>;

export async function scheduleEmailCampaign(userId: string, input: ScheduleEmailInput) {
  const startDate = new Date(input.startTime);
  if (Number.isNaN(startDate.getTime())) {
    throw new AppError(400, 'Invalid startTime');
  }
  // Reject past start times (allow 5-second clock skew tolerance)
  if (startDate.getTime() < Date.now() - 5000) {
    throw new AppError(400, 'startTime cannot be in the past');
  }

  const sender = await prisma.sender.findFirst({
    where: { id: input.senderId, userId },
  });
  if (!sender) {
    throw new AppError(404, 'Sender not found or does not belong to your account');
  }
  if (!sender.isActive) {
    throw new AppError(400, 'Selected sender is inactive');
  }

  // Deduplicate recipients case-insensitively while preserving order
  const seen = new Set<string>();
  const uniqueRecipients: string[] = [];
  for (const raw of input.recipients) {
    const normalized = raw.trim().toLowerCase();
    if (!seen.has(normalized)) {
      seen.add(normalized);
      uniqueRecipients.push(normalized);
    }
  }

  const duplicateCount = input.recipients.length - uniqueRecipients.length;

  const { campaign, createdEmails } = await prisma.$transaction(async (tx) => {
    const camp = await tx.emailCampaign.create({
      data: {
        userId,
        senderId: sender.id,
        subject: input.subject,
        body: input.body,
        startTime: startDate,
        delayBetweenEmails: input.delayBetweenEmails,
        hourlyLimit: input.hourlyLimit,
        totalRecipients: uniqueRecipients.length,
      },
    });

    const emails = [];
    for (let i = 0; i < uniqueRecipients.length; i++) {
      const recipient = uniqueRecipients[i];
      const scheduledAt = new Date(startDate.getTime() + i * input.delayBetweenEmails);
      const idempotencyKey = crypto
        .createHash('sha256')
        .update(`${camp.id}:${recipient}`)
        .digest('hex');

      const emailRecord = await tx.email.create({
        data: {
          userId,
          senderId: sender.id,
          campaignId: camp.id,
          recipient,
          subject: input.subject,
          body: input.body,
          status: EmailStatus.SCHEDULED,
          scheduledAt,
          idempotencyKey,
        },
      });

      await createOutboxEmailEvent(
        tx,
        buildEmailSearchDocument({
          id: emailRecord.id,
          userId: emailRecord.userId,
          senderId: emailRecord.senderId,
          senderEmail: sender.email,
          campaignId: emailRecord.campaignId,
          recipient: emailRecord.recipient,
          subject: emailRecord.subject,
          body: emailRecord.body,
          status: emailRecord.status,
          scheduledAt: emailRecord.scheduledAt,
          sentAt: emailRecord.sentAt,
          failedAt: emailRecord.failedAt,
        })
      );

      emails.push(emailRecord);
    }

    return { campaign: camp, createdEmails: emails };
  });

  // Enqueue one BullMQ delayed job per email with stable job ID
  await Promise.all(
    createdEmails.map((email) =>
      enqueueEmailJob(
        {
          emailId: email.id,
          userId,
          senderId: sender.id,
          campaignId: campaign.id,
        },
        email.scheduledAt
      )
    )
  );

  // Best-effort outbox flush
  processPendingOutboxEvents(50).catch(() => undefined);

  return {
    campaignId: campaign.id,
    scheduledCount: createdEmails.length,
    duplicateCount,
    startTime: campaign.startTime,
  };
}
