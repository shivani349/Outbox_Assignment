import axios from 'axios';
import { WebClient } from '@slack/web-api';
import { env } from '../../config/env';
import { prisma } from '../../config/prisma';
import { decryptSecret, encryptSecret } from '../../utils/encryption';
import { logger } from '../../utils/logger';

const SLACK_OAUTH_URL = 'https://slack.com/oauth/v2/authorize';
const SLACK_TOKEN_URL = 'https://slack.com/api/oauth.v2.access';

export function buildSlackAuthUrl(state: string): string {
  const params = new URLSearchParams({
    client_id: env.SLACK_CLIENT_ID,
    scope: 'chat:write,channels:read,groups:read',
    redirect_uri: env.SLACK_CALLBACK_URL,
    state,
  });
  return `${SLACK_OAUTH_URL}?${params.toString()}`;
}

export interface SlackTokenExchangeResult {
  accessToken: string;
  teamId: string;
  teamName: string;
  botUserId: string | null;
}

export async function exchangeSlackCode(code: string): Promise<SlackTokenExchangeResult> {
  const params = new URLSearchParams({
    client_id: env.SLACK_CLIENT_ID,
    client_secret: env.SLACK_CLIENT_SECRET,
    code,
    redirect_uri: env.SLACK_CALLBACK_URL,
  });

  const response = await axios.post(SLACK_TOKEN_URL, params.toString(), {
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
  });

  const data = response.data;
  if (!data.ok) {
    throw new Error(`Slack OAuth error: ${data.error || 'unknown_error'}`);
  }

  return {
    accessToken: data.access_token,
    teamId: data.team?.id || '',
    teamName: data.team?.name || 'Slack Workspace',
    botUserId: data.bot_user_id || null,
  };
}

export const DEMO_SLACK_TOKEN_PREFIX = 'demo-slack-token-';

export const DEMO_SLACK_CHANNELS: Array<{ id: string; name: string }> = [
  { id: 'C_DEMO_ALERTS', name: 'alerts' },
  { id: 'C_DEMO_GENERAL', name: 'general' },
  { id: 'C_DEMO_OUTBOX', name: 'outbox-monitoring' },
];

export function isDemoSlackToken(token: string): boolean {
  return token.startsWith(DEMO_SLACK_TOKEN_PREFIX);
}

export async function fetchSlackChannels(accessToken: string): Promise<Array<{ id: string; name: string }>> {
  if (isDemoSlackToken(accessToken)) {
    return DEMO_SLACK_CHANNELS;
  }

  const client = new WebClient(accessToken);
  const res = await client.conversations.list({
    types: 'public_channel,private_channel',
    exclude_archived: true,
    limit: 100,
  });

  const channels = res.channels || [];
  return channels
    .filter((c) => c.id && c.name)
    .map((c) => ({ id: c.id as string, name: c.name as string }));
}

export async function saveSlackConnection(
  userId: string,
  tokenResult: SlackTokenExchangeResult
) {
  const encryptedToken = encryptSecret(tokenResult.accessToken);

  // Try to find a default channel (#general or first available)
  let defaultChannelId: string | null = null;
  let defaultChannelName: string | null = null;
  try {
    const channels = await fetchSlackChannels(tokenResult.accessToken);
    const general = channels.find((c) => c.name === 'general') || channels[0];
    if (general) {
      defaultChannelId = general.id;
      defaultChannelName = general.name;
    }
  } catch (err) {
    logger.warn('Could not auto-fetch Slack channels during connect', {
      userId,
      error: err instanceof Error ? err.message : String(err),
    });
  }

  return prisma.slackConnection.upsert({
    where: { userId },
    create: {
      userId,
      teamId: tokenResult.teamId,
      teamName: tokenResult.teamName,
      botUserId: tokenResult.botUserId,
      accessTokenEncrypted: encryptedToken,
      channelId: defaultChannelId,
      channelName: defaultChannelName,
      isActive: true,
    },
    update: {
      teamId: tokenResult.teamId,
      teamName: tokenResult.teamName,
      botUserId: tokenResult.botUserId,
      accessTokenEncrypted: encryptedToken,
      ...(defaultChannelId ? { channelId: defaultChannelId, channelName: defaultChannelName } : {}),
      isActive: true,
    },
  });
}

function formatHourWindow(start: Date, end: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  const startStr = `${pad(start.getUTCHours())}:${pad(start.getUTCMinutes())}`;
  const endStr = `${pad(end.getUTCHours())}:${pad(end.getUTCMinutes())}`;
  return `${startStr}–${endStr} UTC`;
}

export async function sendSlackRateLimitNotification(params: {
  userId: string;
  senderEmail: string;
  hourlyLimit: number;
  windowStart: Date;
  windowEnd: Date;
}): Promise<boolean> {
  const connection = await prisma.slackConnection.findUnique({
    where: { userId: params.userId },
  });

  if (!connection || !connection.isActive) {
    logger.info('Slack not connected or inactive; skipping rate-limit notification', {
      userId: params.userId,
    });
    return false;
  }

  if (!connection.channelId) {
    logger.warn('Slack connected but no notification channel selected; skipping', {
      userId: params.userId,
    });
    return false;
  }

  let accessToken: string;
  try {
    accessToken = decryptSecret(connection.accessTokenEncrypted);
  } catch (err) {
    logger.error('Failed to decrypt Slack access token', { userId: params.userId });
    return false;
  }

  if (isDemoSlackToken(accessToken)) {
    logger.info('Simulated Slack rate-limit notification (Demo Workspace)', {
      userId: params.userId,
      channel: connection.channelName,
      senderEmail: params.senderEmail,
      hourlyLimit: params.hourlyLimit,
      window: formatHourWindow(params.windowStart, params.windowEnd),
    });
    return true;
  }

  const client = new WebClient(accessToken);
  const windowLabel = formatHourWindow(params.windowStart, params.windowEnd);
  const text = [
    'Rate limit reached!',
    `Sender: ${params.senderEmail}`,
    `Hourly limit: ${params.hourlyLimit} emails`,
    `Current window: ${windowLabel}`,
    'Remaining emails have been rescheduled to the next available window.',
  ].join('\n');

  try {
    await client.chat.postMessage({
      channel: connection.channelId,
      text,
    });
    logger.info('Sent Slack rate-limit notification', {
      userId: params.userId,
      channelId: connection.channelId,
      senderEmail: params.senderEmail,
    });
    return true;
  } catch (err: unknown) {
    const slackErr = err as { data?: { error?: string }; message?: string };
    const code = slackErr?.data?.error;
    logger.error('Slack chat.postMessage failed', {
      userId: params.userId,
      slackError: code || slackErr?.message,
    });

    if (code === 'token_revoked' || code === 'invalid_auth' || code === 'account_inactive') {
      await prisma.slackConnection.update({
        where: { userId: params.userId },
        data: { isActive: false },
      });
    }
    return false;
  }
}
