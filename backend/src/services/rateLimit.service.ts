import { redis } from '../config/redis';
import { prisma } from '../config/prisma';
import { logger } from '../utils/logger';

/**
 * Atomic Lua script for sender-level hourly rate limiting + min delay enforcement.
 *
 * KEYS[1] = hourly counter key (ratelimit:sender:{senderId}:hour:{hourBucket})
 * KEYS[2] = last send timestamp key (ratelimit:sender:{senderId}:last_send)
 *
 * ARGV[1] = hourlyLimit (integer)
 * ARGV[2] = minDelayMs (integer)
 * ARGV[3] = nowMs (integer)
 * ARGV[4] = hourWindowEndMs (integer)
 * ARGV[5] = ttlSeconds (integer)
 *
 * Returns:
 *   [1, nowMs, newCount]              -> Slot reserved! Proceed to send.
 *   [0, hourWindowEndMs, currentCount]-> Hourly limit reached! Reschedule to next hour window.
 *   [2, earliestNext, currentCount]   -> Min delay not elapsed! Reschedule to earliestNext.
 */
const RESERVE_SLOT_LUA = `
local hourlyKey = KEYS[1]
local lastSendKey = KEYS[2]

local hourlyLimit = tonumber(ARGV[1])
local minDelayMs = tonumber(ARGV[2])
local nowMs = tonumber(ARGV[3])
local hourWindowEndMs = tonumber(ARGV[4])
local ttlSeconds = tonumber(ARGV[5])

local currentCount = tonumber(redis.call('GET', hourlyKey) or '0')
if currentCount >= hourlyLimit then
  return { 0, hourWindowEndMs, currentCount }
end

local lastSend = tonumber(redis.call('GET', lastSendKey) or '0')
local earliestNext = lastSend + minDelayMs

if lastSend > 0 and nowMs < earliestNext then
  if earliestNext >= hourWindowEndMs then
    return { 0, hourWindowEndMs, currentCount }
  end
  return { 2, earliestNext, currentCount }
end

local newCount = redis.call('INCR', hourlyKey)
redis.call('EXPIRE', hourlyKey, ttlSeconds)
redis.call('SET', lastSendKey, tostring(nowMs), 'EX', ttlSeconds)

return { 1, nowMs, newCount }
`;

export interface ReservationResult {
  allowed: boolean;
  reason?: 'HOURLY_LIMIT_REACHED' | 'MIN_DELAY_ACTIVE';
  retryAtMs: number;
  currentCount: number;
  hourBucket: number;
  windowStart: Date;
  windowEnd: Date;
}

export function getHourWindow(nowMs = Date.now()): {
  hourBucket: number;
  windowStart: Date;
  windowEnd: Date;
  windowEndMs: number;
} {
  const HOUR_MS = 3600 * 1000;
  const hourBucket = Math.floor(nowMs / HOUR_MS);
  const windowStartMs = hourBucket * HOUR_MS;
  const windowEndMs = (hourBucket + 1) * HOUR_MS;
  return {
    hourBucket,
    windowStart: new Date(windowStartMs),
    windowEnd: new Date(windowEndMs),
    windowEndMs,
  };
}

export async function reserveSendingSlot(
  senderId: string,
  emailId: string,
  hourlyLimit: number,
  minDelayMs: number,
  nowMs = Date.now()
): Promise<ReservationResult> {
  const { hourBucket, windowStart, windowEnd, windowEndMs } = getHourWindow(nowMs);
  const hourlyKey = `ratelimit:sender:${senderId}:hour:${hourBucket}`;
  const lastSendKey = `ratelimit:sender:${senderId}:last_send`;
  const ttlSeconds = 7200; // 2 hours

  const rawResult = (await redis.eval(
    RESERVE_SLOT_LUA,
    2,
    hourlyKey,
    lastSendKey,
    hourlyLimit.toString(),
    minDelayMs.toString(),
    nowMs.toString(),
    windowEndMs.toString(),
    ttlSeconds.toString()
  )) as [number, number, number];

  const [code, timestampMs, count] = rawResult;

  if (code === 1) {
    // Record reservation in PostgreSQL for auditability
    try {
      await prisma.rateLimitReservation.create({
        data: {
          senderId,
          emailId,
          windowStart,
          status: 'RESERVED',
        },
      });
    } catch (err) {
      logger.warn('Failed to persist RateLimitReservation record', {
        senderId,
        emailId,
        error: err instanceof Error ? err.message : String(err),
      });
    }

    return {
      allowed: true,
      retryAtMs: nowMs,
      currentCount: Number(count),
      hourBucket,
      windowStart,
      windowEnd,
    };
  }

  return {
    allowed: false,
    reason: code === 0 ? 'HOURLY_LIMIT_REACHED' : 'MIN_DELAY_ACTIVE',
    retryAtMs: Number(timestampMs),
    currentCount: Number(count),
    hourBucket,
    windowStart,
    windowEnd,
  };
}

export async function getSenderCurrentWindowCount(senderId: string): Promise<number> {
  const { hourBucket } = getHourWindow();
  const hourlyKey = `ratelimit:sender:${senderId}:hour:${hourBucket}`;
  const val = await redis.get(hourlyKey);
  return val ? parseInt(val, 10) : 0;
}

/**
 * Deduplicates Slack rate-limit notifications per sender + hour window.
 * Returns true if THIS caller should send the Slack notification.
 */
export async function acquireSlackRateLimitNotificationLock(
  senderId: string,
  hourBucket: number
): Promise<boolean> {
  const key = `ratelimit:slack_notified:${senderId}:hour:${hourBucket}`;
  const result = await redis.set(key, '1', 'EX', 3600, 'NX');
  return result === 'OK';
}
