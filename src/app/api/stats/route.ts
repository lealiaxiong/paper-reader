import { timingSafeEqual } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { redis } from "@/lib/redis";

const DAY_MS = 86_400_000;
const MAX_DAYS = 90;
const NO_STORE = { "Cache-Control": "private, no-store" };

function tokenMatches(provided: string, expected: string): boolean {
  const a = Buffer.from(provided);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

/**
 * Usage counters written by /api/fetch on production deployments.
 * Protected by STATS_TOKEN via `Authorization: Bearer <token>` only — query
 * strings end up in logs and browser history, so they are not accepted.
 */
export async function GET(req: NextRequest) {
  const expected = process.env.STATS_TOKEN;
  const provided =
    req.headers.get("authorization")?.replace(/^Bearer\s+/i, "") ?? "";
  if (!expected || !tokenMatches(provided, expected)) {
    return NextResponse.json(
      { error: "Unauthorized" },
      { status: 401, headers: NO_STORE },
    );
  }
  if (!redis) {
    return NextResponse.json(
      { error: "Redis is not configured" },
      { status: 503, headers: NO_STORE },
    );
  }

  const requestedDays = Number.parseInt(
    req.nextUrl.searchParams.get("days") ?? "14",
    10,
  );
  const days = Math.min(
    Math.max(Number.isFinite(requestedDays) ? requestedDays : 14, 1),
    MAX_DAYS,
  );
  const dates = Array.from({ length: days }, (_, i) =>
    new Date(Date.now() - i * DAY_MS).toISOString().slice(0, 10),
  );

  const [loads, papers, cacheHits, cacheMisses, errors, byom, providers] =
    await Promise.all([
      redis.mget<(number | null)[]>(...dates.map((d) => `stats:loads:${d}`)),
      redis.hgetall<Record<string, unknown>>("stats:papers"),
      redis.get<number>("stats:cache:hits"),
      redis.get<number>("stats:cache:misses"),
      redis.get<number>("stats:errors"),
      redis.mget<(number | null)[]>(
        "stats:byom:publish:ok",
        "stats:byom:publish:fail",
        "stats:byom:sanitize-rejections",
        "stats:byom:handoff-hits",
        "stats:byom:handoff-expired",
        "stats:byom:explanations:ok",
        "stats:byom:explanations:fail",
        "stats:byom:gloss-hits",
        "stats:byom:gloss-expired",
      ),
      redis.mget<(number | null)[]>(
        "stats:provider:arxiv-html",
        "stats:provider:ar5iv",
      ),
    ]);

  const loadsByDay = dates.map((date, i) => ({
    date,
    loads: Number(loads[i] ?? 0),
  }));
  const hits = Number(cacheHits ?? 0);
  const misses = Number(cacheMisses ?? 0);
  const topPapers = Object.entries(papers ?? {})
    .map(([key, count]) => {
      const separator = key.indexOf(":");
      const source = separator === -1 ? "arxiv" : key.slice(0, separator);
      const id = separator === -1 ? key : key.slice(separator + 1);
      return { source, id, loads: Number(count) };
    })
    .sort((a, b) => b.loads - a.loads)
    .slice(0, 20);

  return NextResponse.json(
    {
      updatedAt: new Date().toISOString(),
      days,
      loadsByDay,
      totalLoads: loadsByDay.reduce((n, d) => n + d.loads, 0),
      cache: {
        hits,
        misses,
        hitRate: hits + misses > 0 ? hits / (hits + misses) : null,
      },
      errors: Number(errors ?? 0),
      byom: {
        publishOk: Number(byom[0] ?? 0),
        publishFail: Number(byom[1] ?? 0),
        sanitizeRejections: Number(byom[2] ?? 0),
        handoffHits: Number(byom[3] ?? 0),
        handoffExpired: Number(byom[4] ?? 0),
        explanationsOk: Number(byom[5] ?? 0),
        explanationsFail: Number(byom[6] ?? 0),
        glossHits: Number(byom[7] ?? 0),
        glossExpired: Number(byom[8] ?? 0),
      },
      providers: {
        arxivHtml: Number(providers[0] ?? 0),
        ar5iv: Number(providers[1] ?? 0),
      },
      topPapers,
    },
    { headers: NO_STORE },
  );
}
