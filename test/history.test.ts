import { describe, expect, it } from "vitest";
import { resolveHistoryEntry, type HistoryRow } from "@/lib/history";

function row(over: Partial<HistoryRow> = {}): HistoryRow {
  return {
    id: "history-1",
    source: "arxiv",
    paper_id: "2401.01234",
    title: "A Test Paper",
    format: "pdf",
    provenance: "byom",
    handoff_slug: null,
    opened_at: "2026-12-01T00:00:00.000Z",
    ...over,
  };
}

describe("history entries", () => {
  it("marks an agent paper deleted when its library copy is gone", () => {
    expect(resolveHistoryEntry(row(), null)).toMatchObject({
      librarySlug: null,
      deleted: true,
    });
  });

  it("keeps a live library link open", () => {
    expect(resolveHistoryEntry(row(), "AAAAAAAAAAAAAAAAAAAAAAAA")).toMatchObject({
      librarySlug: "AAAAAAAAAAAAAAAAAAAAAAAA",
      deleted: false,
    });
  });

  it("keeps a live handoff link open", () => {
    expect(
      resolveHistoryEntry(row({ handoff_slug: "handoff-slug-value" }), null),
    ).toMatchObject({
      handoff_slug: "handoff-slug-value",
      deleted: false,
    });
  });

  it("never marks deterministic papers deleted", () => {
    expect(
      resolveHistoryEntry(row({ provenance: "deterministic" }), null).deleted,
    ).toBe(false);
  });
});
