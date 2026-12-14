import { getRedisClient } from '@/lib/redis';
import { logWarn } from '@/lib/logger';

type RateLimitOptions = {
  limit: number;
  windowSeconds: number;
  failClosed?: boolean;
};

type MemoryEntry = {
  timestamps: number[];
  windowMs: number;
};

const memoryLimits = new Map<string, MemoryEntry>();

function checkMemoryLimit(key: string, limit: number, windowMs: number, now: number): boolean {
  const entry = memoryLimits.get(key) ?? { timestamps: [], windowMs };
  entry.windowMs = windowMs;

  const threshold = now - windowMs;
  entry.timestamps = entry.timestamps.filter((timestamp) => timestamp > threshold);

  if (entry.timestamps.length >= limit) {
    memoryLimits.set(key, entry);
    return false;
  }

  entry.timestamps.push(now);
  memoryLimits.set(key, entry);
  return true;
}

function pruneMemoryLimits() {
  const now = Date.now();
  for (const [key, entry] of memoryLimits.entries()) {
    const newest = entry.timestamps[entry.timestamps.length - 1] ?? 0;
    if (newest <= now - entry.windowMs) memoryLimits.delete(key);
  }
}

async function checkSlidingWindow(
  key: string,
  limit: number,
  windowSeconds: number,
  now: number
): Promise<boolean> {
  const client = await getRedisClient();
  const windowMs = windowSeconds * 1000;
  const member = `${now}-${Math.random().toString(36).slice(2)}`;

  const results = await client
    .multi()
    .zRemRangeByScore(key, 0, now - windowMs)
    .zAdd(key, { score: now, value: member })
    .zCard(key)
    .expire(key, windowSeconds)
    .exec();

  if (!results) {
    throw new Error('Redis rate limiter transaction aborted');
  }

  const count = Number(results[2]);
  if (count > limit) {
    await client.zRem(key, member);
    return true;
  }

  return false;
}

export async function isRateLimited(
  identifier: string,
  { limit, windowSeconds, failClosed = false }: RateLimitOptions
): Promise<boolean> {
  const now = Date.now();
  const windowMs = windowSeconds * 1000;
  const key = `rate:${identifier}:${windowSeconds}:${limit}`;

  try {
    return await checkSlidingWindow(key, limit, windowSeconds, now);
  } catch (error) {
    logWarn('Rate limiter unavailable', {
      error: error instanceof Error ? error.message : String(error),
      failClosed,
    });

    if (!failClosed) {
      return false;
    }

    pruneMemoryLimits();
    return !checkMemoryLimit(key, limit, windowMs, now);
  }
}
