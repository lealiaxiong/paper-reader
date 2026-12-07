import sanitizeHtml from "sanitize-html";
import { z } from "zod";

export const MAX_GLOSS_BYTES = 128 * 1024;
export const MAX_GLOSS_COUNT = 100;
export const MAX_GLOSS_CHARS = 500;

const CONTROL_CHARS = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g;
const ARXIV_ID_PATTERN = /^\d{4}\.\d{4,5}$/;
const FIGURE_ID_PATTERN = /^f[1-9]\d*$/;

export type ExplanationsErrorCode =
  | "INVALID_ARXIV_ID"
  | "INVALID_SCHEMA"
  | "INVALID_SLUG";

export class ExplanationsPayloadError extends Error {
  constructor(
    readonly code: ExplanationsErrorCode,
    readonly status: number,
    message: string,
    readonly details?: unknown,
  ) {
    super(message);
  }
}

const ClientSchema = z
  .object({
    name: z.string().max(80).optional(),
    model: z.string().max(120).optional(),
    skillVersion: z.string().max(40).optional(),
  })
  .strict();

const ExplanationsSchema = z
  .object({
    slug: z.string().optional(),
    librarySlug: z.string().optional(),
    arxivId: z.string().optional(),
    explanations: z.record(z.string(), z.string()),
    client: ClientSchema.optional(),
  })
  .strict();

export interface BuiltExplanations {
  slug?: string;
  librarySlug?: string;
  arxivId?: string;
  explanations: Record<string, string>;
  client?: { name?: string; model?: string; skillVersion?: string };
}

function plainText(value: string): string {
  return sanitizeHtml(value, { allowedTags: [], allowedAttributes: {} })
    .replace(CONTROL_CHARS, "")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Validate and sanitize an untrusted explanations body. Glosses are plain
 * text only: HTML is stripped, control characters removed, each gloss capped
 * at 500 chars, and unknown figure ids are kept here — they are filtered
 * against the real paper at merge time (the overlay has no payload at write
 * time). Empty glosses are dropped; a body with no usable gloss is invalid.
 */
export function buildExplanationsPayload(body: unknown): BuiltExplanations {
  const parsed = ExplanationsSchema.safeParse(body);
  if (!parsed.success) {
    throw new ExplanationsPayloadError(
      "INVALID_SCHEMA",
      400,
      "The explanations body does not match the expected schema.",
      parsed.error.issues.slice(0, 20).map((issue) => ({
        path: issue.path.join("."),
        message: issue.message,
      })),
    );
  }

  const input = parsed.data;
  if (!input.slug && !input.librarySlug && !input.arxivId) {
    throw new ExplanationsPayloadError(
      "INVALID_SCHEMA",
      400,
      "Provide a handoff slug, library slug, or arxivId.",
    );
  }

  if (
    input.arxivId &&
    (typeof input.arxivId !== "string" || !ARXIV_ID_PATTERN.test(input.arxivId))
  ) {
    throw new ExplanationsPayloadError(
      "INVALID_ARXIV_ID",
      422,
      "arxivId must look like 2401.01234.",
    );
  }

  const entries = Object.entries(input.explanations);
  if (entries.length === 0) {
    throw new ExplanationsPayloadError(
      "INVALID_SCHEMA",
      400,
      "At least one explanation is required.",
    );
  }
  if (entries.length > MAX_GLOSS_COUNT) {
    throw new ExplanationsPayloadError(
      "INVALID_SCHEMA",
      400,
      `At most ${MAX_GLOSS_COUNT} explanations are allowed.`,
    );
  }

  const explanations: Record<string, string> = {};
  for (const [figureId, raw] of entries) {
    if (!FIGURE_ID_PATTERN.test(figureId)) {
      throw new ExplanationsPayloadError(
        "INVALID_SCHEMA",
        400,
        `Figure id ${figureId} must look like f1.`,
      );
    }
    const gloss = plainText(raw).slice(0, MAX_GLOSS_CHARS);
    if (gloss.length > 0) explanations[figureId] = gloss;
  }

  if (Object.keys(explanations).length === 0) {
    throw new ExplanationsPayloadError(
      "INVALID_SCHEMA",
      400,
      "At least one explanation must contain visible text.",
    );
  }

  return {
    ...(input.slug ? { slug: input.slug } : {}),
    ...(input.librarySlug ? { librarySlug: input.librarySlug } : {}),
    ...(input.arxivId ? { arxivId: input.arxivId } : {}),
    explanations,
    ...(input.client ? { client: input.client } : {}),
  };
}
