import { EmailStatus, Prisma } from '@prisma/client';
import { Request, Response, NextFunction } from 'express';
import { prisma } from '../config/prisma';
import { searchEmailsInEs } from '../integrations/elasticsearch/elasticsearch.service';
import { AppError } from '../middleware/error.middleware';
import { scheduleEmailCampaign, scheduleEmailSchema } from '../services/email.service';
import { logger } from '../utils/logger';

function parsePagination(query: Record<string, unknown>) {
  const page = Math.max(1, Number(query.page) || 1);
  const limit = Math.min(100, Math.max(1, Number(query.limit) || 20));
  return { page, limit, skip: (page - 1) * limit };
}

export async function scheduleEmails(req: Request, res: Response, next: NextFunction) {
  try {
    const userId = req.user!.id;
    const input = scheduleEmailSchema.parse(req.body);
    const result = await scheduleEmailCampaign(userId, input);
    res.status(201).json({
      success: true,
      ...result,
    });
  } catch (err) {
    next(err);
  }
}

export async function getScheduledEmails(req: Request, res: Response, next: NextFunction) {
  try {
    const userId = req.user!.id;
    const { page, limit, skip } = parsePagination(req.query as Record<string, unknown>);
    const statusParam = typeof req.query.status === 'string' ? req.query.status : undefined;
    const senderId = typeof req.query.senderId === 'string' ? req.query.senderId : undefined;
    const q = typeof req.query.q === 'string' ? req.query.q.trim() : undefined;

    const allowedStatuses: EmailStatus[] = ['SCHEDULED', 'PROCESSING', 'RETRYING'];
    const statusFilter: Prisma.EmailWhereInput['status'] =
      statusParam && allowedStatuses.includes(statusParam as EmailStatus)
        ? (statusParam as EmailStatus)
        : { in: allowedStatuses };

    const where: Prisma.EmailWhereInput = {
      userId,
      status: statusFilter,
      ...(senderId ? { senderId } : {}),
      ...(q
        ? {
            OR: [
              { recipient: { contains: q, mode: 'insensitive' } },
              { subject: { contains: q, mode: 'insensitive' } },
              { sender: { email: { contains: q, mode: 'insensitive' } } },
            ],
          }
        : {}),
    };

    const [emails, total] = await Promise.all([
      prisma.email.findMany({
        where,
        orderBy: { scheduledAt: 'asc' },
        skip,
        take: limit,
        include: {
          sender: { select: { id: true, email: true, name: true } },
        },
      }),
      prisma.email.count({ where }),
    ]);

    res.json({
      success: true,
      emails,
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit),
      },
    });
  } catch (err) {
    next(err);
  }
}

export async function getSentEmails(req: Request, res: Response, next: NextFunction) {
  try {
    const userId = req.user!.id;
    const { page, limit, skip } = parsePagination(req.query as Record<string, unknown>);
    const statusParam = typeof req.query.status === 'string' ? req.query.status : undefined;
    const senderId = typeof req.query.senderId === 'string' ? req.query.senderId : undefined;
    const q = typeof req.query.q === 'string' ? req.query.q.trim() : undefined;

    const allowedStatuses: EmailStatus[] = ['SENT', 'FAILED', 'RETRYING', 'DELIVERY_UNKNOWN'];
    const statusFilter: Prisma.EmailWhereInput['status'] =
      statusParam && allowedStatuses.includes(statusParam as EmailStatus)
        ? (statusParam as EmailStatus)
        : { in: allowedStatuses };

    const where: Prisma.EmailWhereInput = {
      userId,
      status: statusFilter,
      ...(senderId ? { senderId } : {}),
      ...(q
        ? {
            OR: [
              { recipient: { contains: q, mode: 'insensitive' } },
              { subject: { contains: q, mode: 'insensitive' } },
              { sender: { email: { contains: q, mode: 'insensitive' } } },
            ],
          }
        : {}),
    };

    const [emails, total] = await Promise.all([
      prisma.email.findMany({
        where,
        orderBy: [{ sentAt: 'desc' }, { updatedAt: 'desc' }],
        skip,
        take: limit,
        include: {
          sender: { select: { id: true, email: true, name: true } },
        },
      }),
      prisma.email.count({ where }),
    ]);

    res.json({
      success: true,
      emails,
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit),
      },
    });
  } catch (err) {
    next(err);
  }
}

export async function searchEmails(req: Request, res: Response, next: NextFunction) {
  try {
    const userId = req.user!.id;
    const { page, limit, skip } = parsePagination(req.query as Record<string, unknown>);
    const q = typeof req.query.q === 'string' ? req.query.q.trim() : '';
    const status = typeof req.query.status === 'string' ? req.query.status : undefined;
    const senderId = typeof req.query.senderId === 'string' ? req.query.senderId : undefined;

    try {
      const esResult = await searchEmailsInEs({
        userId,
        q,
        status,
        senderId,
        page,
        limit,
      });

      if (esResult.ids.length === 0) {
        return res.json({
          success: true,
          engine: 'elasticsearch',
          emails: [],
          pagination: { page, limit, total: 0, totalPages: 0 },
        });
      }

      const records = await prisma.email.findMany({
        where: { id: { in: esResult.ids }, userId },
        include: {
          sender: { select: { id: true, email: true, name: true } },
        },
      });

      const orderMap = new Map(esResult.ids.map((id, idx) => [id, idx]));
      records.sort((a, b) => (orderMap.get(a.id) ?? 0) - (orderMap.get(b.id) ?? 0));

      return res.json({
        success: true,
        engine: 'elasticsearch',
        emails: records,
        pagination: {
          page,
          limit,
          total: esResult.total,
          totalPages: Math.ceil(esResult.total / limit),
        },
      });
    } catch (esErr) {
      logger.warn('Elasticsearch search failed; falling back to PostgreSQL', {
        error: esErr instanceof Error ? esErr.message : String(esErr),
      });

      const where: Prisma.EmailWhereInput = {
        userId,
        ...(status ? { status: status as EmailStatus } : {}),
        ...(senderId ? { senderId } : {}),
        ...(q
          ? {
              OR: [
                { recipient: { contains: q, mode: 'insensitive' } },
                { subject: { contains: q, mode: 'insensitive' } },
                { body: { contains: q, mode: 'insensitive' } },
                { sender: { email: { contains: q, mode: 'insensitive' } } },
              ],
            }
          : {}),
      };

      const [emails, total] = await Promise.all([
        prisma.email.findMany({
          where,
          orderBy: { scheduledAt: 'desc' },
          skip,
          take: limit,
          include: {
            sender: { select: { id: true, email: true, name: true } },
          },
        }),
        prisma.email.count({ where }),
      ]);

      return res.json({
        success: true,
        engine: 'postgres-fallback',
        emails,
        pagination: {
          page,
          limit,
          total,
          totalPages: Math.ceil(total / limit),
        },
      });
    }
  } catch (err) {
    next(err);
  }
}

export async function getEmailStats(req: Request, res: Response, next: NextFunction) {
  try {
    const userId = req.user!.id;

    const [totalScheduled, totalSent, failedCount, connectedSenders, recentEmails] =
      await Promise.all([
        prisma.email.count({
          where: { userId, status: { in: ['SCHEDULED', 'PROCESSING', 'RETRYING'] } },
        }),
        prisma.email.count({
          where: { userId, status: 'SENT' },
        }),
        prisma.email.count({
          where: { userId, status: { in: ['FAILED', 'DELIVERY_UNKNOWN'] } },
        }),
        prisma.sender.count({
          where: { userId, isActive: true },
        }),
        prisma.email.findMany({
          where: { userId },
          orderBy: { updatedAt: 'desc' },
          take: 8,
          include: {
            sender: { select: { id: true, email: true, name: true } },
          },
        }),
      ]);

    res.json({
      success: true,
      stats: {
        totalScheduled,
        totalSent,
        failedCount,
        connectedSenders,
      },
      recentEmails,
    });
  } catch (err) {
    next(err);
  }
}

export async function getEmailById(req: Request, res: Response, next: NextFunction) {
  try {
    const userId = req.user!.id;
    const id = String(req.params.id);

    const email = await prisma.email.findFirst({
      where: { id, userId },
      include: {
        sender: { select: { id: true, email: true, name: true } },
        campaign: {
          select: {
            id: true,
            startTime: true,
            delayBetweenEmails: true,
            hourlyLimit: true,
            totalRecipients: true,
          },
        },
        sendAttempts: {
          orderBy: { attemptNumber: 'asc' },
        },
      },
    });

    if (!email) {
      return next(new AppError(404, 'Email not found'));
    }

    res.json({ success: true, email });
  } catch (err) {
    next(err);
  }
}

export async function listCampaigns(req: Request, res: Response, next: NextFunction) {
  try {
    const userId = req.user!.id;
    const { page, limit, skip } = parsePagination(req.query as Record<string, unknown>);

    const [campaigns, total] = await Promise.all([
      prisma.emailCampaign.findMany({
        where: { userId },
        orderBy: { createdAt: 'desc' },
        skip,
        take: limit,
        include: {
          sender: { select: { id: true, email: true, name: true } },
          _count: { select: { emails: true } },
        },
      }),
      prisma.emailCampaign.count({ where: { userId } }),
    ]);

    res.json({
      success: true,
      campaigns,
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit),
      },
    });
  } catch (err) {
    next(err);
  }
}
