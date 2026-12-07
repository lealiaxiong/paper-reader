import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ByomEntry } from "@/lib/byom-library";
import type { ReaderPayload } from "@/lib/types";

vi.mock("@/lib/byom-library", () => ({
  getByomEntry: vi.fn(),
  updateByomEntryExplanations: vi.fn(),
}));

import { getByomEntry, updateByomEntryExplanations } from "@/lib/byom-library";
import { runExplanationsCore } from "@/lib/explanations-core";

const mockedGet = vi.mocked(getByomEntry);
const mockedUpdate = vi.mocked(updateByomEntryExplanations);

function entry(over: Partial<ByomEntry> = {}): ByomEntry {
  const payload: ReaderPayload = {
    source: "arxiv",
    sourceId: "2401.01234",
    title: "A Test Paper",
    authors: ["Ada Lovelace"],
    paragraphs: [{ id: "p1", html: "Figure 1 shows it.", mathTex: [] }],
    figures: [
      {
        id: "f1",
        label: "Figure 1",
        number: 1,
        kind: "figure",
        caption: "Figure 1: Results.",
        imageUrl: null,
        tableHtml: null,
      },
    ],
    paraFigureMap: { p1: ["f1"] },
    provenance: "byom",
    format: "pdf",
  };
  return {
    id: "entry-1",
    slug: "AAAAAAAAAAAAAAAAAAAAAAAA",
    ownerId: "owner-1",
    arxivId: "2401.01234",
    payload,
    contentHash: "hash",
    createdAt: "2026-12-01T00:00:00.000Z",
    updatedAt: "2026-12-01T00:00:00.000Z",
    ...over,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe("runExplanationsCore library mode", () => {
  it("updates the owner's durable library copy in place", async () => {
    const source = entry();
    const updated = entry({
      payload: {
        ...source.payload,
        figures: [
          { ...source.payload.figures[0], explanation: "New note." },
        ],
        explanationSource: "byom",
      },
      updatedAt: "2026-12-07T00:00:00.000Z",
    });
    mockedGet.mockResolvedValue(source);
    mockedUpdate.mockResolvedValue(updated);

    const outcome = await runExplanationsCore(
      {
        librarySlug: source.slug,
        arxivId: source.arxivId,
        explanations: { f1: "New note." },
        client: { name: "claude-web", model: "Claude" },
      },
      { publisherId: "user:owner-1" },
    );

    expect(outcome.ok).toBe(true);
    if (outcome.ok) {
      expect(outcome.status).toBe(200);
      expect(outcome.result.url).toBe(
        `/read/arxiv/2401.01234?d=${source.slug}`,
      );
      expect(outcome.result.durable).toBe(true);
      expect(outcome.result.updatedAt).toBe("2026-12-07T00:00:00.000Z");
      expect(outcome.result.expiresAt).toBeUndefined();
    }
    expect(mockedUpdate).toHaveBeenCalledWith(
      source.slug,
      {
        f1: "New note.",
      },
      { name: "claude-web", model: "Claude" },
    );
  });

  it("rejects another account's library copy", async () => {
    mockedGet.mockResolvedValue(entry());

    const outcome = await runExplanationsCore(
      {
        librarySlug: "AAAAAAAAAAAAAAAAAAAAAAAA",
        explanations: { f1: "Hijack." },
      },
      { publisherId: "user:someone-else" },
    );

    expect(outcome.ok).toBe(false);
    if (!outcome.ok) {
      expect(outcome.error.status).toBe(403);
      expect(outcome.error.code).toBe("FORBIDDEN");
    }
    expect(mockedUpdate).not.toHaveBeenCalled();
  });

  it("returns 404 for a missing library copy", async () => {
    mockedGet.mockResolvedValue(null);

    const outcome = await runExplanationsCore(
      {
        librarySlug: "AAAAAAAAAAAAAAAAAAAAAAAA",
        explanations: { f1: "New note." },
      },
      { publisherId: "user:owner-1" },
    );

    expect(outcome.ok).toBe(false);
    if (!outcome.ok) {
      expect(outcome.error.status).toBe(404);
      expect(outcome.error.code).toBe("LIBRARY_NOT_FOUND");
    }
    expect(mockedUpdate).not.toHaveBeenCalled();
  });
});
