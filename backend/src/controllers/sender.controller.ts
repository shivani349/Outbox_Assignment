import { Request, Response, NextFunction } from 'express';
import nodemailer from 'nodemailer';
import { z } from 'zod';
import { env } from '../config/env';
import { prisma } from '../config/prisma';
import { encryptSecret } from '../utils/encryption';
import { getSenderCurrentWindowCount } from '../services/rateLimit.service';
import { AppError } from '../middleware/error.middleware';

const createSenderSchema = z.object({
  email: z.string().email(),
  name: z.string().trim().max(100).optional(),
  smtpHost: z.string().min(1).default('smtp.ethereal.email'),
  smtpPort: z.coerce.number().int().min(1).max(65535).default(587),
  smtpUser: z.string().min(1),
  smtpPass: z.string().min(1),
  hourlyLimit: z.coerce.number().int().min(1).max(10000).default(env.MAX_EMAILS_PER_HOUR_PER_SENDER),
});

export async function listSenders(req: Request, res: Response, next: NextFunction) {
  try {
    const userId = req.user!.id;
    const senders = await prisma.sender.findMany({
      where: { userId },
      orderBy: { createdAt: 'desc' },
      select: {
        id: true,
        email: true,
        name: true,
        smtpHost: true,
        smtpPort: true,
        smtpUser: true,
        hourlyLimit: true,
        isActive: true,
        createdAt: true,
        updatedAt: true,
      },
    });

    const enriched = await Promise.all(
      senders.map(async (s) => {
        let sentInCurrentWindow = 0;
        try {
          sentInCurrentWindow = await getSenderCurrentWindowCount(s.id);
        } catch {
          sentInCurrentWindow = 0;
        }
        return {
          ...s,
          sentInCurrentWindow,
        };
      })
    );

    res.json({ success: true, senders: enriched });
  } catch (err) {
    next(err);
  }
}

export async function createSender(req: Request, res: Response, next: NextFunction) {
  try {
    const userId = req.user!.id;
    const input = createSenderSchema.parse(req.body);
    const normalizedEmail = input.email.toLowerCase();

    const existing = await prisma.sender.findUnique({
      where: { userId_email: { userId, email: normalizedEmail } },
    });
    if (existing) {
      return next(new AppError(409, 'A sender with this email already exists'));
    }

    const sender = await prisma.sender.create({
      data: {
        userId,
        email: normalizedEmail,
        name: input.name || null,
        smtpHost: input.smtpHost,
        smtpPort: input.smtpPort,
        smtpUser: input.smtpUser,
        smtpPassEncrypted: encryptSecret(input.smtpPass),
        hourlyLimit: input.hourlyLimit,
      },
      select: {
        id: true,
        email: true,
        name: true,
        smtpHost: true,
        smtpPort: true,
        smtpUser: true,
        hourlyLimit: true,
        isActive: true,
        createdAt: true,
      },
    });

    res.status(201).json({ success: true, sender: { ...sender, sentInCurrentWindow: 0 } });
  } catch (err) {
    next(err);
  }
}

export async function createEtherealSender(req: Request, res: Response, next: NextFunction) {
  try {
    const userId = req.user!.id;
    const name = typeof req.body?.name === 'string' ? req.body.name.trim() : 'Ethereal Test Sender';
    const hourlyLimit = Number(req.body?.hourlyLimit) || env.MAX_EMAILS_PER_HOUR_PER_SENDER;

    const testAccount = await nodemailer.createTestAccount();

    const sender = await prisma.sender.create({
      data: {
        userId,
        email: testAccount.user.toLowerCase(),
        name,
        smtpHost: testAccount.smtp.host,
        smtpPort: testAccount.smtp.port,
        smtpUser: testAccount.user,
        smtpPassEncrypted: encryptSecret(testAccount.pass),
        hourlyLimit,
      },
      select: {
        id: true,
        email: true,
        name: true,
        smtpHost: true,
        smtpPort: true,
        smtpUser: true,
        hourlyLimit: true,
        isActive: true,
        createdAt: true,
      },
    });

    res.status(201).json({ success: true, sender: { ...sender, sentInCurrentWindow: 0 } });
  } catch (err) {
    next(err);
  }
}

export async function deleteSender(req: Request, res: Response, next: NextFunction) {
  try {
    const userId = req.user!.id;
    const id = String(req.params.id);

    const deleted = await prisma.sender.deleteMany({
      where: { id, userId },
    });

    if (deleted.count === 0) {
      return next(new AppError(404, 'Sender not found'));
    }

    res.json({ success: true, message: 'Sender removed successfully' });
  } catch (err) {
    next(err);
  }
}
