import crypto from 'crypto';
import { Request, Response, NextFunction } from 'express';
import { z } from 'zod';
import { env } from '../config/env';
import { prisma } from '../config/prisma';
import { redis } from '../config/redis';
import {
  buildGoogleAuthUrl,
  exchangeGoogleCodeForProfile,
  upsertGoogleUser,
} from '../integrations/google/google.service';
import {
  clearSessionCookie,
  setSessionCookie,
  signSessionToken,
} from '../middleware/auth.middleware';
import { AppError } from '../middleware/error.middleware';
import { logger } from '../utils/logger';

const GOOGLE_STATE_PREFIX = 'oauth:google:state:';

const registerSchema = z.object({
  name: z.string().trim().min(2, 'Name must be at least 2 characters').max(80),
  email: z.string().trim().email('Valid email is required'),
  password: z.string().min(6, 'Password must be at least 6 characters').max(128),
});

const loginSchema = z.object({
  email: z.string().trim().email('Valid email is required'),
  password: z.string().min(1, 'Password is required'),
});

function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

function verifyPassword(password: string, storedHash: string): boolean {
  const [salt, keyHex] = storedHash.split(':');
  if (!salt || !keyHex) return false;
  const derived = crypto.scryptSync(password, salt, 64);
  const storedKey = Buffer.from(keyHex, 'hex');
  if (derived.length !== storedKey.length) return false;
  return crypto.timingSafeEqual(derived, storedKey);
}

function isGoogleConfigured(): boolean {
  return Boolean(
    env.GOOGLE_CLIENT_ID &&
      env.GOOGLE_CLIENT_SECRET &&
      !env.GOOGLE_CLIENT_ID.startsWith('your-') &&
      !env.GOOGLE_CLIENT_SECRET.startsWith('your-')
  );
}

export async function getAuthProviders(_req: Request, res: Response) {
  res.json({
    success: true,
    providers: {
      google: isGoogleConfigured(),
      local: true,
      demo: env.NODE_ENV !== 'production',
    },
  });
}

export async function registerUser(req: Request, res: Response, next: NextFunction) {
  try {
    const parsed = registerSchema.safeParse(req.body);
    if (!parsed.success) {
      return next(new AppError(400, parsed.error.issues[0]?.message || 'Invalid registration data'));
    }

    const email = parsed.data.email.toLowerCase();
    const existing = await prisma.user.findUnique({ where: { email }, select: { id: true } });
    if (existing) {
      return next(new AppError(409, 'An account with this email already exists'));
    }

    const user = await prisma.user.create({
      data: {
        email,
        name: parsed.data.name,
        passwordHash: hashPassword(parsed.data.password),
      },
      select: {
        id: true,
        email: true,
        name: true,
        avatarUrl: true,
        role: true,
      },
    });

    const token = signSessionToken({ userId: user.id, email: user.email });
    setSessionCookie(res, token);

    res.status(201).json({ success: true, user });
  } catch (err) {
    next(err);
  }
}

export async function loginUser(req: Request, res: Response, next: NextFunction) {
  try {
    const parsed = loginSchema.safeParse(req.body);
    if (!parsed.success) {
      return next(new AppError(400, parsed.error.issues[0]?.message || 'Invalid credentials'));
    }

    const email = parsed.data.email.toLowerCase();
    const user = await prisma.user.findUnique({
      where: { email },
      select: {
        id: true,
        email: true,
        name: true,
        avatarUrl: true,
        role: true,
        passwordHash: true,
      },
    });

    if (!user || !user.passwordHash || !verifyPassword(parsed.data.password, user.passwordHash)) {
      return next(new AppError(401, 'Invalid email or password'));
    }

    const token = signSessionToken({ userId: user.id, email: user.email });
    setSessionCookie(res, token);

    const { passwordHash: _ignored, ...safeUser } = user;
    res.json({ success: true, user: safeUser });
  } catch (err) {
    next(err);
  }
}

export async function loginDemoUser(_req: Request, res: Response, next: NextFunction) {
  try {
    if (env.NODE_ENV === 'production') {
      return next(new AppError(403, 'Demo login is disabled in production'));
    }

    const demoEmail = 'demo@reachinbox.local';
    const user = await prisma.user.upsert({
      where: { email: demoEmail },
      create: {
        email: demoEmail,
        name: 'Demo User',
      },
      update: {},
      select: {
        id: true,
        email: true,
        name: true,
        avatarUrl: true,
        role: true,
      },
    });

    const token = signSessionToken({ userId: user.id, email: user.email });
    setSessionCookie(res, token);

    res.json({ success: true, user });
  } catch (err) {
    next(err);
  }
}

export async function initiateGoogleAuth(_req: Request, res: Response, next: NextFunction) {
  try {
    if (!isGoogleConfigured()) {
      return res.redirect(`${env.FRONTEND_URL}/login?error=google_oauth_not_configured`);
    }

    const state = crypto.randomBytes(24).toString('hex');
    await redis.set(`${GOOGLE_STATE_PREFIX}${state}`, '1', 'EX', 600);

    const authUrl = buildGoogleAuthUrl(state);
    res.redirect(authUrl);
  } catch (err) {
    next(err);
  }
}

export async function handleGoogleCallback(req: Request, res: Response) {
  const { code, state, error } = req.query as Record<string, string | undefined>;

  if (error) {
    logger.warn('Google OAuth returned error', { error });
    return res.redirect(`${env.FRONTEND_URL}/login?error=${encodeURIComponent(error)}`);
  }

  if (!code || !state) {
    return res.redirect(`${env.FRONTEND_URL}/login?error=missing_oauth_params`);
  }

  try {
    const stateKey = `${GOOGLE_STATE_PREFIX}${state}`;
    const validState = await redis.get(stateKey);
    if (!validState) {
      return res.redirect(`${env.FRONTEND_URL}/login?error=invalid_oauth_state`);
    }
    await redis.del(stateKey);

    const profile = await exchangeGoogleCodeForProfile(code);
    const user = await upsertGoogleUser(profile);

    const token = signSessionToken({ userId: user.id, email: user.email });
    setSessionCookie(res, token);

    return res.redirect(`${env.FRONTEND_URL}/dashboard`);
  } catch (err) {
    logger.error('Google OAuth callback failed', {
      error: err instanceof Error ? err.message : String(err),
    });
    return res.redirect(`${env.FRONTEND_URL}/login?error=oauth_callback_failed`);
  }
}

export async function getCurrentUser(req: Request, res: Response) {
  res.json({
    success: true,
    user: req.user,
  });
}

export async function logout(_req: Request, res: Response) {
  clearSessionCookie(res);
  res.json({
    success: true,
    message: 'Logged out successfully',
  });
}
