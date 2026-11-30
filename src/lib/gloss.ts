import { redis } from "./redis";
import { handoffTtlSeconds, newSlug, SLUG_PATTERN } from "./handoff";

export { SLUG_PATTERN };

const GLOSS_VERSION = "v1";

export interface GlossRecord {
  version: 1;
  slug: string;
  arxivId: string;
  publisherId: string;
  explanations: Record<string, string>;
  client?: { name?: string; model?: string; skillVersion?: string };
  createdAt: number;
  expiresAt: number;
}

export interface CreateGlossInput {
  arxivId: string;
  publisherId: string;
  explanations: Record<string, string>;
  client?: { name?: string; model?: string; skillVersion?: string };
}

export class GlossStorageError extends Error {}

/** Per-instance fallback when Redis is not configured (local dev, tests). */
const memory = new Map<string, GlossRecord>();

function recordKey(slug: string): string {
  return `gloss:${GLOSS_VERSION}:${slug}`;
}

function isExpired(record: GlossRecord, now = Date.now()): boolean {
  return record.expiresAt <= now;
}

function pruneMemory(now = Date.now()): void {
  for (const [slug, record] of memory) {
    if (isExpired(record, now)) memory.delete(slug);
  }
}

export async function createGloss(
  input: CreateGlossInput,
): Promise<GlossRecord> {
  const now = Date.now();
  const ttl = handoffTtlSeconds();
  const record: GlossRecord = {
    version: 1,
    slug: newSlug(),
    arxivId: input.arxivId,
    publisherId: input.publisherId,
    explanations: input.explanations,
    ...(input.client ? { client: input.client } : {}),
    createdAt: now,
    expiresAt: now + ttl * 1000,
  };

  if (!redis) {
    pruneMemory(now);
    memory.set(record.slug, record);
    return record;
  }

  try {
    await redis.set(recordKey(record.slug), record, { ex: ttl });
    return record;
  } catch (err) {
    throw new GlossStorageError("Gloss write failed", { cause: err });
  }
}

export async function getGloss(
  slug: string,
): Promise<GlossRecord | undefined> {
  if (!redis) {
    pruneMemory();
    const record = memory.get(slug);
    if (record && isExpired(record)) {
      memory.delete(slug);
      return undefined;
    }
    return record;
  }

  try {
    const record = await redis.get<GlossRecord>(recordKey(slug));
    if (record && isExpired(record)) {
      await redis.del(recordKey(slug));
      return undefined;
    }
    return record ?? undefined;
  } catch (err) {
    throw new GlossStorageError("Gloss read failed", { cause: err });
  }
}

/** Test-only: clear the process-local store. */
export function resetGlossMemoryForTests(): void {
  memory.clear();
}
