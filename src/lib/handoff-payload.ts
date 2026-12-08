import sanitizeHtml from "sanitize-html";
import { z } from "zod";
import {
  PARAGRAPH_SANITIZE,
  TABLE_SANITIZE,
  buildRegexFigureMap,
  resolveBibliographyUrl,
  toClientPayload,
} from "./paper";
import type {
  BibliographyEntry,
  Figure,
  Paragraph,
  ReaderPayload,
  Section,
} from "./types";

export const MAX_PAYLOAD_BYTES = 2 * 1024 * 1024;
export const MAX_PARAGRAPHS = 500;
export const MAX_FIGURES = 100;
export const MAX_BIBLIOGRAPHY = 200;
export const MAX_SECTIONS = 100;
export const MAX_PDF_PAGE = 200;

const CONTROL_CHARS = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g;

export type PublishErrorCode =
  | "INVALID_ARXIV_ID"
  | "INVALID_SCHEMA"
  | "INVALID_FIGURE_SOURCE";

export class PublishPayloadError extends Error {
  constructor(
    readonly code: PublishErrorCode,
    readonly status: number,
    message: string,
    readonly details?: unknown,
  ) {
    super(message);
  }
}

const ParagraphSchema = z
  .object({
    id: z.string().regex(/^p[1-9]\d*$/),
    text: z.string().min(1).max(20_000),
    html: z.string().max(100_000),
    mathTex: z.array(z.string().max(4_000)).max(100),
  })
  .strict();

const BboxSchema = z
  .tuple([z.number(), z.number(), z.number(), z.number()])
  .refine(([x, y, w, h]) => [x, y, w, h].every((v) => v >= 0 && v <= 1), {
    message: "bbox values must be in [0,1]",
  })
  .refine(([x, y, w, h]) => x + w <= 1.0001 && y + h <= 1.0001, {
    message: "bbox must fit inside the page",
  });

const FigureSchema = z
  .object({
    id: z.string().regex(/^f[1-9]\d*$/),
    label: z.string().min(1).max(100),
    number: z.number().int().nonnegative().nullable(),
    kind: z.enum(["figure", "table"]),
    caption: z.string().min(1).max(5_000),
    imageUrl: z.unknown().optional(),
    imageUrls: z.unknown().optional(),
    panelRows: z.unknown().optional(),
    tableHtml: z.string().max(200_000).nullable().optional(),
    explanation: z.string().max(500).optional(),
    pdfPage: z.number().int().min(1).max(MAX_PDF_PAGE).optional(),
    bbox: BboxSchema.optional(),
  })
  .strict();

const ClientSchema = z
  .object({
    name: z.string().max(80).optional(),
    model: z.string().max(120).optional(),
    skillVersion: z.string().max(40).optional(),
  })
  .strict();

const BibliographySchema = z
  .object({
    id: z.string().regex(/^r[1-9]\d*$/),
    label: z.string().min(1).max(200),
    text: z.string().min(1).max(2000),
    url: z.string().max(2000).optional(),
  })
  .strict();

const SectionSchema = z
  .object({
    id: z.string().regex(/^s[1-9]\d*$/),
    title: z.string().min(1).max(200),
    level: z.union([z.literal(1), z.literal(2), z.literal(3)]),
    paragraphId: z.string().regex(/^p[1-9]\d*$/),
  })
  .strict();

const PublishSchema = z
  .object({
    arxivId: z.string().regex(/^\d{4}\.\d{4,5}$/),
    title: z.string().min(1).max(500),
    authors: z.array(z.string().min(1).max(200)).min(1).max(100),
    paragraphs: z.array(ParagraphSchema).min(1).max(MAX_PARAGRAPHS),
    figures: z.array(FigureSchema).max(MAX_FIGURES),
    paraFigureMap: z
      .record(z.string(), z.array(z.string().max(40)).max(20))
      .optional(),
    bibliography: z.array(BibliographySchema).max(MAX_BIBLIOGRAPHY).optional(),
    sections: z.array(SectionSchema).max(MAX_SECTIONS).optional(),
    client: ClientSchema.optional(),
  })
  .strict();

type PublishInput = z.infer<typeof PublishSchema>;

export interface BuiltHandoff {
  arxivId: string;
  title: string;
  authors: string[];
  payload: ReaderPayload;
  client?: PublishInput["client"];
}

function plainText(value: string): string {
  return sanitizeHtml(value, { allowedTags: [], allowedAttributes: {} })
    .replace(CONTROL_CHARS, "")
    .replace(/\s+/g, " ")
    .trim();
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function sanitizeBibliography(
  input: PublishInput["bibliography"],
): BibliographyEntry[] {
  if (!input) return [];
  const entries: BibliographyEntry[] = [];
  for (const item of input) {
    const label = plainText(item.label);
    const text = plainText(item.text);
    if (!label || !text) {
      throw new PublishPayloadError(
        "INVALID_SCHEMA",
        400,
        `Bibliography entry ${item.id} needs a label and text.`,
      );
    }
    const url = resolveBibliographyUrl(text, item.url);
    entries.push({
      id: item.id,
      label,
      text,
      ...(url ? { url } : {}),
    });
  }
  return entries;
}

function sanitizeSections(
  input: PublishInput["sections"],
  paraIds: Set<string>,
): Section[] {
  if (!input) return [];
  const sections: Section[] = [];
  for (const item of input) {
    const title = plainText(item.title);
    if (!title) {
      throw new PublishPayloadError(
        "INVALID_SCHEMA",
        400,
        `Section ${item.id} needs a title.`,
      );
    }
    if (!paraIds.has(item.paragraphId)) {
      throw new PublishPayloadError(
        "INVALID_SCHEMA",
        400,
        `Section ${item.id} points at an unknown paragraph.`,
      );
    }
    sections.push({
      id: item.id,
      title,
      level: item.level,
      paragraphId: item.paragraphId,
    });
  }
  return sections;
}

function applyBibliographyMarkers(
  html: string,
  bibliography: BibliographyEntry[],
): string {
  const byId = new Map(bibliography.map((entry) => [entry.id, entry]));
  return html.replace(/@@R\{([a-zA-Z0-9_-]+)\}@@/g, (_match, id: string) => {
    const entry = byId.get(id);
    if (!entry) return "";
    const label = escapeHtml(entry.label);
    if (!entry.url) return label;
    const url = escapeHtml(entry.url);
    const title = escapeHtml(entry.text);
    return `<a href="${url}" target="_blank" rel="noopener noreferrer" title="${title}">${label}</a>`;
  });
}

function sanitizeParagraph(
  input: PublishInput["paragraphs"][number],
  bibliography: BibliographyEntry[],
): Paragraph {
  const text = plainText(input.text);
  const html =
    applyBibliographyMarkers(
      sanitizeHtml(input.html, PARAGRAPH_SANITIZE).replace(/\s+/g, " ").trim(),
      bibliography,
    ) ||
    sanitizeHtml(text, { allowedTags: [], allowedAttributes: {} });

  return {
    id: input.id,
    text,
    html,
    mathTex: input.mathTex.map((tex) => tex.replace(CONTROL_CHARS, "").trim()),
  };
}

function sanitizeFigure(input: PublishInput["figures"][number]): Figure {
  if (
    (input.imageUrl !== undefined && input.imageUrl !== null) ||
    (input.imageUrls !== undefined && input.imageUrls !== null) ||
    (input.panelRows !== undefined && input.panelRows !== null)
  ) {
    throw new PublishPayloadError(
      "INVALID_FIGURE_SOURCE",
      422,
      `Figure ${input.id} must not use imageUrl/imageUrls/panelRows in v1; use tableHtml or pdfPage/bbox.`,
    );
  }

  if (input.bbox && input.pdfPage === undefined) {
    throw new PublishPayloadError(
      "INVALID_FIGURE_SOURCE",
      422,
      `Figure ${input.id} has a bbox but no pdfPage.`,
    );
  }

  const tableHtml = input.tableHtml
    ? sanitizeHtml(input.tableHtml, TABLE_SANITIZE).trim()
    : null;

  if (!tableHtml && input.pdfPage === undefined) {
    throw new PublishPayloadError(
      "INVALID_FIGURE_SOURCE",
      422,
      `Figure ${input.id} needs tableHtml or pdfPage.`,
    );
  }

  const label = plainText(input.label);
  const caption = plainText(input.caption);
  if (!label || !caption) {
    throw new PublishPayloadError(
      "INVALID_SCHEMA",
      400,
      `Figure ${input.id} label/caption must contain visible text.`,
    );
  }

  const figure: Figure = {
    id: input.id,
    label,
    number: input.number,
    kind: input.kind,
    caption,
    imageUrl: null,
    tableHtml,
  };

  if (input.explanation) {
    figure.explanation = plainText(input.explanation);
  }
  if (input.pdfPage !== undefined) figure.pdfPage = input.pdfPage;
  if (input.bbox) figure.bbox = input.bbox;

  return figure;
}

function filterParaFigureMap(
  value: PublishInput["paraFigureMap"],
  paragraphs: Paragraph[],
  figures: Figure[],
): Record<string, string[]> {
  if (!value) return {};
  const paraIds = new Set(paragraphs.map((p) => p.id));
  const figureIds = new Set(figures.map((f) => f.id));
  const filtered: Record<string, string[]> = {};

  for (const [paraId, ids] of Object.entries(value)) {
    if (!paraIds.has(paraId)) continue;
    const valid = [...new Set(ids.filter((id) => figureIds.has(id)))];
    if (valid.length > 0) filtered[paraId] = valid;
  }
  return filtered;
}

function assertUnique(ids: string[], what: string): void {
  if (new Set(ids).size !== ids.length) {
    throw new PublishPayloadError(
      "INVALID_SCHEMA",
      400,
      `Duplicate ${what} ids are not allowed.`,
    );
  }
}

/**
 * Validate, sanitize, and normalize an untrusted publish body. The model's
 * paragraph text is kept for regex mapping and then stripped from the payload.
 */
export function buildHandoffPayload(body: unknown): BuiltHandoff {
  const arxivId =
    body && typeof body === "object"
      ? (body as { arxivId?: unknown }).arxivId
      : undefined;
  if (typeof arxivId !== "string" || !/^\d{4}\.\d{4,5}$/.test(arxivId)) {
    throw new PublishPayloadError(
      "INVALID_ARXIV_ID",
      422,
      "arxivId must look like 2401.01234.",
    );
  }

  const parsed = PublishSchema.safeParse(body);
  if (!parsed.success) {
    throw new PublishPayloadError(
      "INVALID_SCHEMA",
      400,
      "The payload does not match the expected schema.",
      parsed.error.issues.slice(0, 20).map((issue) => ({
        path: issue.path.join("."),
        message: issue.message,
      })),
    );
  }

  const input = parsed.data;
  assertUnique(input.paragraphs.map((p) => p.id), "paragraph");
  assertUnique(input.figures.map((f) => f.id), "figure");
  if (input.bibliography) {
    assertUnique(input.bibliography.map((entry) => entry.id), "bibliography entry");
  }
  if (input.sections) {
    assertUnique(input.sections.map((section) => section.id), "section");
  }
  const bibliography = sanitizeBibliography(input.bibliography);

  const paragraphs = input.paragraphs.map((paragraph) =>
    sanitizeParagraph(paragraph, bibliography),
  );
  const sections = sanitizeSections(
    input.sections,
    new Set(paragraphs.map((paragraph) => paragraph.id)),
  );
  const figures = input.figures.map(sanitizeFigure);

  const clientMap = filterParaFigureMap(
    input.paraFigureMap,
    paragraphs,
    figures,
  );
  const regexMap = buildRegexFigureMap(paragraphs, figures);

  const title = plainText(input.title);
  if (!title) {
    throw new PublishPayloadError(
      "INVALID_SCHEMA",
      400,
      "The title must contain visible text.",
    );
  }

  const readerData = {
    source: "arxiv" as const,
    sourceId: input.arxivId,
    title,
    authors: input.authors.map(plainText).filter(Boolean),
    paragraphs,
    figures,
    paraFigureMap: { ...clientMap, ...regexMap },
    ...(sections.length ? { sections } : {}),
    ...(bibliography.length ? { bibliography } : {}),
    provenance: "byom" as const,
    format: "pdf" as const,
  };

  if (readerData.authors.length === 0) {
    throw new PublishPayloadError(
      "INVALID_SCHEMA",
      400,
      "At least one author is required.",
    );
  }

  return {
    arxivId: input.arxivId,
    title: readerData.title,
    authors: readerData.authors,
    payload: toClientPayload(readerData),
    ...(input.client ? { client: input.client } : {}),
  };
}
