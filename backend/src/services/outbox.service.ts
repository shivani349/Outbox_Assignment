import { Prisma } from '@prisma/client';
import { prisma } from '../config/prisma';
import { indexEmailDocument, EmailSearchDocument } from '../integrations/elasticsearch/elasticsearch.service';
import { logger } from '../utils/logger';

export function buildEmailSearchDocument(params: {
  id: string;
  userId: string;
  senderId: string;
  senderEmail: string;
  campaignId: string;
  recipient: string;
  subject: string;
  body: string;
  status: string;
  scheduledAt: Date;
  sentAt: Date | null;
  failedAt: Date | null;
}): EmailSearchDocument {
  return {
    id: params.id,
    userId: params.userId,
    senderId: params.senderId,
    senderEmail: params.senderEmail,
    campaignId: params.campaignId,
    recipient: params.recipient,
    subject: params.subject,
    body: params.body,
    status: params.status,
    scheduledAt: params.scheduledAt.toISOString(),
    sentAt: params.sentAt ? params.sentAt.toISOString() : null,
    failedAt: params.failedAt ? params.failedAt.toISOString() : null,
  };
}

export async function createOutboxEmailEvent(
  tx: Prisma.TransactionClient,
  doc: EmailSearchDocument
): Promise<void> {
  await tx.outboxEvent.create({
    data: {
      aggregateType: 'EMAIL',
      aggregateId: doc.id,
      eventType: 'EMAIL_UPSERT',
      payload: doc as unknown as Prisma.InputJsonValue,
      status: 'PENDING',
    },
  });
}

export async function processPendingOutboxEvents(batchSize = 50): Promise<number> {
  const events = await prisma.outboxEvent.findMany({
    where: {
      status: 'PENDING',
      nextRetryAt: { lte: new Date() },
    },
    orderBy: { createdAt: 'asc' },
    take: batchSize,
  });

  if (events.length === 0) return 0;

  let processedCount = 0;

  for (const event of events) {
    try {
      if (event.aggregateType === 'EMAIL' && event.eventType === 'EMAIL_UPSERT') {
        const doc = event.payload as unknown as EmailSearchDocument;
        await indexEmailDocument(doc);
      }

      await prisma.outboxEvent.update({
        where: { id: event.id },
        data: { status: 'PROCESSED', lastError: null },
      });
      processedCount++;
    } catch (err) {
      const nextRetryCount = event.retryCount + 1;
      const backoffMs = Math.min(300000, Math.pow(2, nextRetryCount) * 1000);
      const isPermanent = nextRetryCount >= 10;

      await prisma.outboxEvent.update({
        where: { id: event.id },
        data: {
          status: isPermanent ? 'FAILED' : 'PENDING',
          retryCount: nextRetryCount,
          nextRetryAt: new Date(Date.now() + backoffMs),
          lastError: err instanceof Error ? err.message : String(err),
        },
      });

      logger.warn('Outbox event processing failed; scheduled retry', {
        eventId: event.id,
        aggregateId: event.aggregateId,
        retryCount: nextRetryCount,
      });
    }
  }

  return processedCount;
}
