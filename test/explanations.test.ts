import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  buildExplanationsPayload,
  ExplanationsPayloadError,
} from "@/lib/gloss-payload";
import { createGloss, getGloss, resetGlossMemoryForTests } from "@/lib/gloss";
import { createHandoff, resetHandoffMemoryForTests, updateHandoffExplanations } from "@/lib/handoff";
import { applyByomEntryExplanations, type ByomEntry } from "@/lib/byom-library";
import { mergeGlosses } from "@/lib/gloss-merge";
import { publisherIdFor } from "@/lib/publish-auth";
import type { ReaderPayload } from "@/lib/types";

beforeEach(() => {
  resetGlossMemoryForTests();
  resetHandoffMemoryForTests();
});

afterEach(() => {
  resetGlossMemoryForTests();
  resetHandoffMemoryForTests();
});

function handoffPayload(): ReaderPayload {
  return {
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
}

describe("buildExplanationsPayload", () => {
  it("carries a durable library slug through", () => {
    const built = buildExplanationsPayload({
      librarySlug: "AAAAAAAAAAAAAAAAAAAAAAAA",
      arxivId: "2401.01234",
      explanations: { f1: "Short gloss." },
    });
    expect(built.librarySlug).toBe("AAAAAAAAAAAAAAAAAAAAAAAA");
    expect(built.arxivId).toBe("2401.01234");
    expect(built.explanations).toEqual({ f1: "Short gloss." });
  });

  it("carries the publishing client through", () => {
    const built = buildExplanationsPayload({
      arxivId: "2401.01234",
      explanations: { f1: "Short gloss." },
      client: { name: "opencode", model: "muse-ember", skillVersion: "0.3.0" },
    });
    expect(built.client).toEqual({
      name: "opencode",
      model: "muse-ember",
      skillVersion: "0.3.0",
    });
  });

  it("strips HTML and control characters to plain text", () => {
    const built = buildExplanationsPayload({
      arxivId: "2401.01234",
      explanations: {
        f1: "The <b>loss</b> falls as epochs <script>alert(1)</script> grow.",
      },
    });
    expect(built.explanations).toEqual({
      f1: "The loss falls as epochs grow.",
    });
    expect(built.arxivId).toBe("2401.01234");
  });

  it("requires a slug or an arxivId", () => {
    expect(() =>
      buildExplanationsPayload({ explanations: { f1: "Hi" } }),
    ).toThrowError(ExplanationsPayloadError);
  });

  it("rejects bad figure ids, bad arxiv ids, and empty glosses", () => {
    expect(() =>
      buildExplanationsPayload({
        arxivId: "2401.01234",
        explanations: { x1: "Hi" },
      }),
    ).toThrowError(/f1/);
    expect(() =>
      buildExplanationsPayload({
        arxivId: "bad-id",
        explanations: { f1: "Hi" },
      }),
    ).toThrowError(ExplanationsPayloadError);
    expect(() =>
      buildExplanationsPayload({
        arxivId: "2401.01234",
        explanations: { f1: "   " },
      }),
    ).toThrowError(/visible text/);
  });

  it("caps very long glosses at 500 chars", () => {
    const built = buildExplanationsPayload({
      arxivId: "2401.01234",
      explanations: { f1: "x".repeat(600) },
    });
    expect(built.explanations.f1).toHaveLength(500);
  });
});

describe("gloss store", () => {
  it("creates, reads, and expires an overlay", async () => {
    const created = await createGloss({
      arxivId: "2401.01234",
      publisherId: publisherIdFor("test-token"),
      explanations: { f1: "Short gloss." },
    });
    expect(created.slug).toMatch(/^[A-Za-z0-9_-]{24,64}$/);
    expect(created.arxivId).toBe("2401.01234");
    const found = await getGloss(created.slug);
    expect(found?.explanations).toEqual({ f1: "Short gloss." });
  });
});

describe("updateHandoffExplanations", () => {
  it("updates only known figures and preserves the TTL record", async () => {
    const created = await createHandoff({
      arxivId: "2401.01234",
      publisherId: publisherIdFor("test-token"),
      payload: handoffPayload(),
    });
    const before = created.record.expiresAt;
    const updated = await updateHandoffExplanations(
      created.record.slug,
      {
        f1: "New gloss.",
        f99: "Ignored.",
      },
      { name: "claude-web", model: "Claude" },
    );
    expect(updated?.payload.figures[0].explanation).toBe("New gloss.");
    expect(updated?.payload.explanationClient).toEqual({
      name: "claude-web",
      model: "Claude",
    });
    expect(updated?.expiresAt).toBe(before);
    expect(updated?.payload.paraFigureMap).toEqual({ p1: ["f1"] });
  });
});

describe("applyByomEntryExplanations", () => {
  it("updates only known figures and marks the notes as agent-provided", () => {
    const entry: ByomEntry = {
      id: "entry-1",
      slug: "AAAAAAAAAAAAAAAAAAAAAAAA",
      ownerId: "owner-1",
      arxivId: "2401.01234",
      payload: handoffPayload(),
      contentHash: "hash",
      createdAt: "2026-11-30T00:00:00.000Z",
      updatedAt: "2026-11-30T00:00:00.000Z",
    };
    const updated = applyByomEntryExplanations(
      entry,
      {
        f1: "New note.",
        f99: "Ignored.",
      },
      { name: "claude-web", model: "Claude" },
    );
    expect(updated.slug).toBe(entry.slug);
    expect(updated.payload.figures[0].explanation).toBe("New note.");
    expect(updated.payload.explanationSource).toBe("byom");
    expect(updated.payload.explanationClient).toEqual({
      name: "claude-web",
      model: "Claude",
    });
    expect(updated.payload.paraFigureMap).toEqual({ p1: ["f1"] });
    expect(entry.payload.figures[0].explanation).toBeUndefined();
  });
});

describe("mergeGlosses", () => {
  it("applies glosses to tables as well as figures", () => {
    const payload = handoffPayload();
    payload.figures = [
      {
        id: "f1",
        label: "Table 1",
        number: 1,
        kind: "table",
        caption: "Table 1: Results.",
        imageUrl: null,
        tableHtml: "<table><tr><td>1</td></tr></table>",
      },
    ];
    payload.paraFigureMap = { p1: ["f1"] };
    const merged = mergeGlosses(payload, { f1: "Table gloss." });
    expect(merged.figures[0].kind).toBe("table");
    expect(merged.figures[0].tableHtml).toContain("<td>1</td>");
    expect(merged.figures[0].explanation).toBe("Table gloss.");
  });

  it("overlays glosses, ignores unknown ids, and never mutates input", () => {
    const payload = handoffPayload();
    payload.figures[0].explanation = "Server gloss.";
    const merged = mergeGlosses(payload, { f1: "BYOM gloss.", f99: "Nope." });
    expect(merged.figures[0].explanation).toBe("BYOM gloss.");
    expect(merged.explanationSource).toBe("byom");
    expect(merged.paraFigureMap).toEqual({ p1: ["f1"] });
    expect(merged.paragraphs).toBe(payload.paragraphs);
    // Input untouched.
    expect(payload.figures[0].explanation).toBe("Server gloss.");

    const unmerged = mergeGlosses(payload, { f99: "Nope." });
    expect(unmerged.figures[0].explanation).toBe("Server gloss.");
    expect(unmerged.explanationSource).toBeUndefined();
  });
});
