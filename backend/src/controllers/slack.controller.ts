import crypto from 'crypto';
import { Request, Response, NextFunction } from 'express';
import { WebClient } from '@slack/web-api';
import { z } from 'zod';
import { env } from '../config/env';
import { prisma } from '../config/prisma';
import { redis } from '../config/redis';
import {
  buildSlackAuthUrl,
  DEMO_SLACK_TOKEN_PREFIX,
  exchangeSlackCode,
  fetchSlackChannels,
  saveSlackConnection,
} from '../integrations/slack/slack.service';
import { decryptSecret } from '../utils/encryption';
import { AppError } from '../middleware/error.middleware';
import { logger } from '../utils/logger';

const SLACK_STATE_PREFIX = 'oauth:slack:state:';

function isSlackOAuthConfigured(): boolean {
  return Boolean(
    env.SLACK_CLIENT_ID &&
      env.SLACK_CLIENT_SECRET &&
      !env.SLACK_CLIENT_ID.startsWith('your-') &&
      !env.SLACK_CLIENT_SECRET.startsWith('your-')
  );
}

export async function connectSlack(req: Request, res: Response, next: NextFunction) {
  try {
    if (!isSlackOAuthConfigured()) {
      return next(
        new AppError(
          503,
          'Slack OAuth is not configured. Please set SLACK_CLIENT_ID and SLACK_CLIENT_SECRET.'
        )
      );
    }

    const userId = req.user!.id;
    const state = crypto.randomBytes(24).toString('hex');
    await redis.set(`${SLACK_STATE_PREFIX}${state}`, userId, 'EX', 600);

    const url = buildSlackAuthUrl(state);

    if (req.query.mode === 'json') {
      return res.json({ success: true, url });
    }
    res.redirect(url);
  } catch (err) {
    next(err);
  }
}

export async function handleSlackCallback(req: Request, res: Response) {
  const { code, state, error } = req.query as Record<string, string | undefined>;

  if (error) {
    logger.warn('Slack OAuth returned error', { error });
    return res.redirect(`${env.FRONTEND_URL}/integrations?slack_error=${encodeURIComponent(error)}`);
  }

  if (!code || !state) {
    return res.redirect(`${env.FRONTEND_URL}/integrations?slack_error=missing_oauth_params`);
  }

  try {
    const stateKey = `${SLACK_STATE_PREFIX}${state}`;
    const userId = await redis.get(stateKey);
    if (!userId) {
      return res.redirect(`${env.FRONTEND_URL}/integrations?slack_error=invalid_oauth_state`);
    }
    await redis.del(stateKey);

    const tokenResult = await exchangeSlackCode(code);
    await saveSlackConnection(userId, tokenResult);

    return res.redirect(`${env.FRONTEND_URL}/integrations?slack=connected`);
  } catch (err) {
    logger.error('Slack OAuth callback failed', {
      error: err instanceof Error ? err.message : String(err),
    });
    return res.redirect(`${env.FRONTEND_URL}/integrations?slack_error=oauth_callback_failed`);
  }
}

export async function getSlackStatus(req: Request, res: Response, next: NextFunction) {
  try {
    const userId = req.user!.id;
    const connection = await prisma.slackConnection.findUnique({
      where: { userId },
      select: {
        id: true,
        teamId: true,
        teamName: true,
        channelId: true,
        channelName: true,
        isActive: true,
        accessTokenEncrypted: true,
        updatedAt: true,
      },
    });

    if (!connection) {
      return res.json({
        success: true,
        connected: false,
        oauthConfigured: isSlackOAuthConfigured(),
        demoAvailable: env.NODE_ENV !== 'production',
        connection: null,
        channels: [],
      });
    }

    let channels: Array<{ id: string; name: string }> = [];
    if (connection.isActive) {
      try {
        const token = decryptSecret(connection.accessTokenEncrypted);
        channels = await fetchSlackChannels(token);
      } catch (err) {
        logger.warn('Could not fetch Slack channels for status', {
          userId,
          error: err instanceof Error ? err.message : String(err),
        });
      }
    }

    res.json({
      success: true,
      connected: connection.isActive,
      oauthConfigured: isSlackOAuthConfigured(),
      demoAvailable: env.NODE_ENV !== 'production',
      connection: {
        teamId: connection.teamId,
        teamName: connection.teamName,
        channelId: connection.channelId,
        channelName: connection.channelName,
        isActive: connection.isActive,
        updatedAt: connection.updatedAt,
      },
      channels,
    });
  } catch (err) {
    next(err);
  }
}

const updateChannelSchema = z.object({
  channelId: z.string().min(1),
  channelName: z.string().min(1),
});

export async function updateSlackChannel(req: Request, res: Response, next: NextFunction) {
  try {
    const userId = req.user!.id;
    const body = updateChannelSchema.parse(req.body);

    const existing = await prisma.slackConnection.findUnique({ where: { userId } });
    if (!existing) {
      return next(new AppError(404, 'No Slack connection found'));
    }

    const updated = await prisma.slackConnection.update({
      where: { userId },
      data: {
        channelId: body.channelId,
        channelName: body.channelName,
      },
      select: {
        teamId: true,
        teamName: true,
        channelId: true,
        channelName: true,
        isActive: true,
      },
    });

    res.json({ success: true, connection: updated });
  } catch (err) {
    next(err);
  }
}

export async function connectDemoSlack(req: Request, res: Response, next: NextFunction) {
  try {
    if (env.NODE_ENV === 'production') {
      return next(new AppError(403, 'Demo Slack connection is disabled in production'));
    }

    const userId = req.user!.id;
    await saveSlackConnection(userId, {
      accessToken: `${DEMO_SLACK_TOKEN_PREFIX}${userId}`,
      teamId: 'T_DEMO_WORKSPACE',
      teamName: 'ReachInbox Demo Workspace',
      botUserId: 'U_DEMO_BOT',
    });

    res.json({
      success: true,
      message: 'Connected to Demo Slack Workspace',
    });
  } catch (err) {
    next(err);
  }
}

const connectTokenSchema = z.object({
  botToken: z.string().trim().min(10, 'Valid Slack Bot Token (xoxb-...) is required'),
});

export async function connectSlackWithToken(req: Request, res: Response, next: NextFunction) {
  try {
    const userId = req.user!.id;
    const parsed = connectTokenSchema.safeParse(req.body);
    if (!parsed.success) {
      return next(new AppError(400, parsed.error.issues[0]?.message || 'Invalid Slack Bot Token'));
    }

    const client = new WebClient(parsed.data.botToken);
    const auth = await client.auth.test();
    if (!auth.ok) {
      return next(new AppError(400, 'Slack token verification failed'));
    }

    await saveSlackConnection(userId, {
      accessToken: parsed.data.botToken,
      teamId: (auth.team_id as string) || 'T_CUSTOM',
      teamName: (auth.team as string) || 'Slack Workspace',
      botUserId: (auth.user_id as string) || null,
    });

    res.json({
      success: true,
      message: `Connected to ${auth.team || 'Slack Workspace'}`,
    });
  } catch (err) {
    next(
      new AppError(
        400,
        err instanceof Error ? err.message : 'Failed to verify Slack Bot Token'
      )
    );
  }
}

export async function disconnectSlack(req: Request, res: Response, next: NextFunction) {
  try {
    const userId = req.user!.id;
    await prisma.slackConnection.deleteMany({
      where: { userId },
    });

    res.json({
      success: true,
      message: 'Slack disconnected successfully',
    });
  } catch (err) {
    next(err);
  }
}
