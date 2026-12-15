import { describe, it, expect, vi, beforeEach } from 'vitest';
import request from 'supertest';
import { Job } from 'bullmq';

// Set required env vars before importing app/services
process.env.PORT = '5000';
process.env.NODE_ENV = 'test';
process.env.DATABASE_URL = 'postgresql://reachinbox:reachinbox_password@localhost:5432/reachinbox';
process.env.REDIS_HOST = 'localhost';
process.env.REDIS_PORT = '6379';
process.env.FRONTEND_URL = 'http://localhost:5173';
process.env.SESSION_SECRET = 'test-session-secret-at-least-32-characters';
process.env.ENCRYPTION_KEY = '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';
process.env.ELASTICSEARCH_URL = 'http://localhost:9200';

// Mock Prisma, Redis, BullMQ, SMTP, Slack, Elasticsearch using vi.hoisted
const {
  mockPrisma,
  mockRedisStore,
  mockRedis,
  mockEnqueueEmailJob,
  mockSendEmail,
  mockSlackPostMessage,
  mockSearchEmailsInEs,
  mockIndexEmailDocument,
} = vi.hoisted(() => {
  const store = new Map<string, string>();
  const redisMock = {
    get: vi.fn(async (key: string) => store.get(key) ?? null),
    set: vi.fn(async (key: string, val: string, ...args: unknown[]) => {
      if (args.includes('NX') && store.has(key)) return null;
      store.set(key, val);
      return 'OK';
    }),
    del: vi.fn(async (key: string) => {
      store.delete(key);
      return 1;
    }),
    eval: vi.fn(),
    quit: vi.fn(),
    on: vi.fn(),
  };

  return {
    mockRedisStore: store,
    mockRedis: redisMock,
    mockPrisma: {
      user: {
        findUnique: vi.fn(),
        upsert: vi.fn(),
      },
      sender: {
        findFirst: vi.fn(),
        findMany: vi.fn(),
        findUnique: vi.fn(),
        create: vi.fn(),
        deleteMany: vi.fn(),
      },
      emailCampaign: {
        create: vi.fn(),
        findMany: vi.fn(),
        count: vi.fn(),
      },
      email: {
        create: vi.fn(),
        findUnique: vi.fn(),
        findFirst: vi.fn(),
        findMany: vi.fn(),
        update: vi.fn(),
        updateMany: vi.fn(),
        count: vi.fn(),
      },
      emailSendAttempt: {
        create: vi.fn(),
        update: vi.fn(),
      },
      rateLimitReservation: {
        create: vi.fn(),
        updateMany: vi.fn(),
      },
      slackConnection: {
        findUnique: vi.fn(),
        update: vi.fn(),
        upsert: vi.fn(),
        deleteMany: vi.fn(),
      },
      outboxEvent: {
        create: vi.fn(),
        findMany: vi.fn(),
        update: vi.fn(),
      },
      $transaction: vi.fn(),
      $connect: vi.fn(),
      $disconnect: vi.fn(),
    },
    mockEnqueueEmailJob: vi.fn(async (payload: { emailId: string }) => `email-${payload.emailId}`),
    mockSendEmail: vi.fn(),
    mockSlackPostMessage: vi.fn(),
    mockSearchEmailsInEs: vi.fn(),
    mockIndexEmailDocument: vi.fn(),
  };
});

vi.mock('../src/config/prisma', () => ({
  prisma: mockPrisma,
}));

vi.mock('../src/config/redis', () => ({
  redis: mockRedis,
  createRedisConnection: vi.fn(() => mockRedis),
}));

vi.mock('../src/queues/email.queue', () => ({
  EMAIL_QUEUE_NAME: 'email-sending-queue',
  emailQueue: {
    name: 'email-sending-queue',
    add: vi.fn(),
    getJobCounts: vi.fn(async () => ({
      waiting: 2,
      delayed: 5,
      active: 1,
      completed: 10,
      failed: 0,
    })),
  },
  enqueueEmailJob: mockEnqueueEmailJob,
  getStableJobId: (id: string) => `email-${id}`,
  closeEmailQueue: vi.fn(),
}));

vi.mock('../src/queues/bullBoard', () => ({
  createBullBoardRouter: () => (_req: unknown, res: { sendStatus: (code: number) => void }) =>
    res.sendStatus(200),
}));

vi.mock('../src/integrations/smtp/smtp.service', () => ({
  sendEmail: mockSendEmail,
}));

vi.mock('@slack/web-api', () => ({
  WebClient: vi.fn().mockImplementation(() => ({
    chat: { postMessage: mockSlackPostMessage },
    conversations: { list: vi.fn(async () => ({ channels: [] })) },
  })),
}));

vi.mock('../src/integrations/elasticsearch/elasticsearch.service', () => ({
  ensureEmailIndex: vi.fn(),
  indexEmailDocument: mockIndexEmailDocument,
  searchEmailsInEs: mockSearchEmailsInEs,
}));

import { createApp } from '../src/app';
import { signSessionToken, SESSION_COOKIE_NAME } from '../src/middleware/auth.middleware';
import { processEmailJob } from '../src/workers/email.worker';
import { encryptSecret } from '../src/utils/encryption';
import { sendSlackRateLimitNotification } from '../src/integrations/slack/slack.service';
import { acquireSlackRateLimitNotificationLock } from '../src/services/rateLimit.service';

const app = createApp();

const USER_A = {
  id: 'user-a',
  email: 'alice@reachinbox.dev',
  name: 'Alice',
  avatarUrl: null,
  role: 'USER' as const,
};

function authCookieFor(user = USER_A) {
  const token = signSessionToken({ userId: user.id, email: user.email });
  return `${SESSION_COOKIE_NAME}=${token}`;
}

describe('ReachInbox Email Job Scheduler', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockRedisStore.clear();
    mockPrisma.user.findUnique.mockResolvedValue(USER_A);
    mockPrisma.outboxEvent.findMany.mockResolvedValue([]);
  });

  describe('Authentication & User Isolation', () => {
    it('rejects unauthenticated requests to protected routes', async () => {
      const res = await request(app).get('/api/auth/me');
      expect(res.status).toBe(401);
    });

    it('returns authenticated user profile for valid session cookie', async () => {
      const res = await request(app)
        .get('/api/auth/me')
        .set('Cookie', [authCookieFor(USER_A)]);
      expect(res.status).toBe(200);
      expect(res.body.user.email).toBe(USER_A.email);
    });

    it('prevents cross-user access when scheduling with another user senderId', async () => {
      mockPrisma.sender.findFirst.mockResolvedValue(null); // sender does not belong to user-a

      const res = await request(app)
        .post('/api/emails/schedule')
        .set('Cookie', [authCookieFor(USER_A)])
        .send({
          senderId: 'sender-owned-by-user-b',
          subject: 'Hello',
          body: 'Test body',
          recipients: ['lead@example.com'],
          startTime: new Date(Date.now() + 60000).toISOString(),
          delayBetweenEmails: 2000,
          hourlyLimit: 100,
        });

      expect(res.status).toBe(404);
    });
  });

  describe('POST /api/emails/schedule', () => {
    it('rejects invalid recipient email addresses', async () => {
      const res = await request(app)
        .post('/api/emails/schedule')
        .set('Cookie', [authCookieFor()])
        .send({
          senderId: 'sender-1',
          subject: 'Hello',
          body: 'Test body',
          recipients: ['not-an-email'],
          startTime: new Date(Date.now() + 60000).toISOString(),
        });

      expect(res.status).toBe(400);
      expect(res.body.error).toBe('Validation error');
    });

    it('rejects a past start time', async () => {
      const res = await request(app)
        .post('/api/emails/schedule')
        .set('Cookie', [authCookieFor()])
        .send({
          senderId: 'sender-1',
          subject: 'Hello',
          body: 'Test body',
          recipients: ['valid@example.com'],
          startTime: new Date(Date.now() - 60000).toISOString(),
        });

      expect(res.status).toBe(400);
      expect(res.body.error).toMatch(/past/i);
    });

    it('schedules valid emails, deduplicates recipients, and creates BullMQ delayed jobs', async () => {
      mockPrisma.sender.findFirst.mockResolvedValue({
        id: 'sender-1',
        userId: USER_A.id,
        email: 'outreach@ethereal.email',
        isActive: true,
        hourlyLimit: 100,
      });

      let emailSeq = 0;
      mockPrisma.$transaction.mockImplementation(async (cb: (tx: typeof mockPrisma) => unknown) => {
        const tx = {
          ...mockPrisma,
          emailCampaign: {
            create: vi.fn().mockResolvedValue({
              id: 'camp-1',
              startTime: new Date(Date.now() + 60000),
            }),
          },
          email: {
            create: vi.fn().mockImplementation(async ({ data }) => {
              emailSeq++;
              return {
                id: `email-${emailSeq}`,
                ...data,
                sentAt: null,
                failedAt: null,
              };
            }),
          },
          outboxEvent: {
            create: vi.fn().mockResolvedValue({ id: 'outbox-1' }),
          },
        };
        return cb(tx as unknown as typeof mockPrisma);
      });

      const res = await request(app)
        .post('/api/emails/schedule')
        .set('Cookie', [authCookieFor()])
        .send({
          senderId: 'sender-1',
          subject: 'Introduction',
          body: 'Hello, this is a test email.',
          recipients: ['Lead1@Example.com', 'lead1@example.com', 'lead2@example.com'],
          startTime: new Date(Date.now() + 60000).toISOString(),
          delayBetweenEmails: 2000,
          hourlyLimit: 100,
        });

      expect(res.status).toBe(201);
      expect(res.body.campaignId).toBe('camp-1');
      expect(res.body.scheduledCount).toBe(2);
      expect(res.body.duplicateCount).toBe(1);
      expect(mockEnqueueEmailJob).toHaveBeenCalledTimes(2);
    });
  });

  describe('BullMQ Worker, SMTP, Rate Limiting, and Idempotency', () => {
    const baseEmail = {
      id: 'email-1',
      userId: USER_A.id,
      senderId: 'sender-1',
      campaignId: 'camp-1',
      recipient: 'prospect@example.com',
      subject: 'Hello',
      body: 'Body text',
      status: 'SCHEDULED',
      attemptCount: 0,
      scheduledAt: new Date(),
      sender: {
        id: 'sender-1',
        email: 'sender@ethereal.email',
        name: 'Sender',
        smtpHost: 'smtp.ethereal.email',
        smtpPort: 587,
        smtpUser: 'sender@ethereal.email',
        smtpPassEncrypted: encryptSecret('super-secret-pass'),
        hourlyLimit: 100,
      },
      campaign: {
        id: 'camp-1',
        hourlyLimit: 100,
        delayBetweenEmails: 2000,
      },
    };

    it('sends email via Ethereal SMTP and updates status to SENT', async () => {
      mockPrisma.email.findUnique.mockResolvedValue(baseEmail);
      mockPrisma.email.updateMany.mockResolvedValue({ count: 1 });
      mockRedis.eval.mockResolvedValue([1, Date.now(), 1]); // Slot reserved
      mockPrisma.rateLimitReservation.create.mockResolvedValue({ id: 'res-1' });
      mockPrisma.emailSendAttempt.create.mockResolvedValue({ id: 'att-1' });
      mockPrisma.email.update.mockResolvedValue(baseEmail);
      mockSendEmail.mockResolvedValue({
        messageId: '<msg-123@ethereal.email>',
        previewUrl: 'https://ethereal.email/message/123',
      });
      mockPrisma.$transaction.mockImplementation(async (cb: (tx: typeof mockPrisma) => unknown) => {
        const tx = {
          ...mockPrisma,
          email: {
            update: vi.fn().mockResolvedValue({
              ...baseEmail,
              status: 'SENT',
              sentAt: new Date(),
              failedAt: null,
            }),
          },
          emailSendAttempt: { update: vi.fn() },
          rateLimitReservation: { updateMany: vi.fn() },
          outboxEvent: { create: vi.fn() },
        };
        return cb(tx as unknown as typeof mockPrisma);
      });

      const fakeJob = {
        id: 'email-email-1',
        data: { emailId: 'email-1', userId: USER_A.id, senderId: 'sender-1', campaignId: 'camp-1' },
        attemptsMade: 0,
        opts: { attempts: 5 },
      } as unknown as Job;

      await processEmailJob(fakeJob);

      expect(mockSendEmail).toHaveBeenCalledTimes(1);
      expect(mockPrisma.$transaction).toHaveBeenCalledTimes(1);
    });

    it('skips duplicate delivery if email is already marked SENT', async () => {
      mockPrisma.email.findUnique.mockResolvedValue({ ...baseEmail, status: 'SENT' });

      const fakeJob = {
        id: 'email-email-1',
        data: { emailId: 'email-1', userId: USER_A.id, senderId: 'sender-1', campaignId: 'camp-1' },
        attemptsMade: 0,
        opts: { attempts: 5 },
      } as unknown as Job;

      await processEmailJob(fakeJob);

      expect(mockPrisma.email.updateMany).not.toHaveBeenCalled();
      expect(mockSendEmail).not.toHaveBeenCalled();
    });

    it('reschedules job and sends deduplicated Slack alert when hourly limit is reached', async () => {
      mockPrisma.email.findUnique.mockResolvedValue(baseEmail);
      mockPrisma.email.updateMany.mockResolvedValue({ count: 1 });
      const nextHourMs = Date.now() + 1800000;
      mockRedis.eval.mockResolvedValue([0, nextHourMs, 100]); // Hourly limit reached
      mockPrisma.slackConnection.findUnique.mockResolvedValue({
        userId: USER_A.id,
        isActive: true,
        channelId: 'C12345',
        accessTokenEncrypted: encryptSecret('xoxb-real-token'),
      });

      const moveToDelayed = vi.fn();
      const fakeJob = {
        id: 'email-email-1',
        data: { emailId: 'email-1', userId: USER_A.id, senderId: 'sender-1', campaignId: 'camp-1' },
        attemptsMade: 0,
        opts: { attempts: 5 },
        moveToDelayed,
      } as unknown as Job;

      await expect(processEmailJob(fakeJob, 'lock-token')).rejects.toThrow();
      expect(moveToDelayed).toHaveBeenCalledWith(nextHourMs, 'lock-token');
      expect(mockSlackPostMessage).toHaveBeenCalledTimes(1);
      expect(mockSendEmail).not.toHaveBeenCalled();
    });
  });

  describe('Slack Notifications & Deduplication', () => {
    it('safely skips notification when Slack is disconnected', async () => {
      mockPrisma.slackConnection.findUnique.mockResolvedValue(null);
      const sent = await sendSlackRateLimitNotification({
        userId: USER_A.id,
        senderEmail: 'sender@ethereal.email',
        hourlyLimit: 100,
        windowStart: new Date(),
        windowEnd: new Date(Date.now() + 3600000),
      });
      expect(sent).toBe(false);
      expect(mockSlackPostMessage).not.toHaveBeenCalled();
    });

    it('deduplicates Slack notifications per sender and hour window', async () => {
      const first = await acquireSlackRateLimitNotificationLock('sender-1', 499000);
      const second = await acquireSlackRateLimitNotificationLock('sender-1', 499000);
      expect(first).toBe(true);
      expect(second).toBe(false);
    });
  });

  describe('Elasticsearch Search', () => {
    it('searches emails scoped to authenticated user via Elasticsearch', async () => {
      mockSearchEmailsInEs.mockResolvedValue({ ids: ['email-1'], total: 1 });
      mockPrisma.email.findMany.mockResolvedValue([
        {
          id: 'email-1',
          userId: USER_A.id,
          recipient: 'lead@example.com',
          subject: 'ReachInbox Demo',
          status: 'SENT',
        },
      ]);

      const res = await request(app)
        .get('/api/emails/search?q=ReachInbox')
        .set('Cookie', [authCookieFor()]);

      expect(res.status).toBe(200);
      expect(res.body.engine).toBe('elasticsearch');
      expect(res.body.emails).toHaveLength(1);
      expect(mockSearchEmailsInEs).toHaveBeenCalledWith(
        expect.objectContaining({ userId: USER_A.id, q: 'ReachInbox' })
      );
    });
  });
});
