import { describe, expect, it } from "vitest";
import { buildPageMap } from "@/lib/pdf-page-map";

describe("buildPageMap", () => {
  it("maps paragraphs to the page containing their opening words", () => {
    const map = buildPageMap(
      [
        { id: "p1", text: "Introduction We introduce the transformer architecture for sequences." },
        { id: "p2", text: "Attention Scaled dot product attention weights each value by queries and keys." },
        { id: "p3", text: "Training The model is trained with cross entropy loss on GPUs." },
      ],
      [
        "Introduction We introduce the transformer architecture for sequences and more text.",
        "Attention Scaled dot product attention weights each value by queries and keys. Extra.",
        "Training The model is trained with cross entropy loss on GPUs. Done.",
      ],
    );
    expect(map).toEqual({ p1: 1, p2: 2, p3: 3 });
  });

  it("is monotonic and tolerates html and math markers", () => {
    const map = buildPageMap(
      [
        { id: "p1", text: "<p>Hello <b>world</b> @@K0@@ test paragraph here</p>" },
        { id: "p2", text: "" },
        { id: "p3", text: "Hello world test paragraph again on page two" },
      ],
      ["Hello world test paragraph here on page one", "Filler page", "Hello world test paragraph again on page two"],
    );
    expect(map.p1).toBe(1);
    expect(map.p2).toBe(1);
    expect(map.p3).toBe(3);
    expect(map.p3).toBeGreaterThanOrEqual(map.p1);
  });

  it("falls back to the previous page when text is not found", () => {
    const map = buildPageMap(
      [
        { id: "p1", text: "Known intro opening words here" },
        { id: "p2", text: "Completely unknown paraphrase with no match anywhere" },
      ],
      ["Known intro opening words here"],
    );
    expect(map).toEqual({ p1: 1, p2: 1 });
  });
});
