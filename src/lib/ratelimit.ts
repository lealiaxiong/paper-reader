import { Ratelimit } from "@upstash/ratelimit";
import type { NextRequest } from "next/server";
import { redis } from "./redis";

/**
 * Per-IP rate limit for /api/fetch. Each request triggers an arXiv fetch and
 * (when enabled) paid model calls, so unlimited access is an abuse vector.
 * 20 requests/minute comfortably covers normal reading; falls back to no
 * limiting only when Redis is not configured (local dev, tests).
 */
export const fetchLimiter = redis
  ? new Ratelimit({
      redis,
      limiter: Ratelimit.slidingWindow(20, "1 m"),
      prefix: `ratelimit:${process.env.VERCEL_ENV ?? "local"}:fetch`,
    })
  : null;

/**
 * Per-publisher + per-IP limit for BYOM publishes and explanation writes.
 * Each request stores model output and may call the arXiv metadata API, so
 * bursts are capped independently of the reader fetch limit.
 */
export const publishLimiter = redis
  ? new Ratelimit({
      redis,
      limiter: Ratelimit.slidingWindow(20, "1 m"),
      prefix: `ratelimit:${process.env.VERCEL_ENV ?? "local"}:publish`,
    })
  : null;

/** Daily per-publisher quota for BYOM writes (publish + explanations). */
export function dailyQuota(): number {
  const parsed = Number(process.env.BYOM_DAILY_QUOTA ?? "200");
  return Number.isFinite(parsed) && parsed > 0 ? Math.floor(parsed) : 200;
}

/**
 * Fixed-window daily quota per publisher. Returns when the publisher is
 * over quota (caller returns 429). No Redis = unlimited (dev/tests), and a
 * limiter outage never blocks a valid write.
 */
export async function overDailyQuota(publisherId: string): Promise<boolean> {
  if (!redis) return false;
  try {
    const day = new Date().toISOString().slice(0, 10);
    const key = `quota:byom:${publisherId}:${day}`;
    const count = await redis.incr(key);
    if (count === 1) {
      await redis.expire(key, 86_400);
    }
    return count > dailyQuota();
  } catch (err) {
    console.warn("Daily quota check failed (allowing request):", err);
    return false;
  }
}

/** Client IP behind the Vercel proxy, with conservative fallbacks. */
export function clientIp(req: NextRequest): string {
  return (
    req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
    req.headers.get("x-real-ip") ||
    "unknown"
  );
}
