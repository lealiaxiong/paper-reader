import { describe, expect, it } from "vitest";
import {
  buildFigureCitations,
  paragraphPlainText,
} from "@/lib/figure-citations";
import type { Figure, Paragraph, Section } from "@/lib/types";

function fig(id: string, number: number, kind: Figure["kind"] = "figure"): Figure {
  return {
    id,
    label: `${kind === "table" ? "Table" : "Figure"} ${number}`,
    number,
    kind,
    caption: "",
    imageUrl: null,
  };
}

function para(id: string, html: string): Omit<Paragraph, "text"> {
  return { id, html, mathTex: [] };
}

function section(id: string, title: string, paragraphId: string): Section {
  return { id, title, level: 1, paragraphId };
}

describe("paragraphPlainText", () => {
  it("strips tags, collapses whitespace, decodes entities, and neutralises math", () => {
    expect(
      paragraphPlainText(
        "  See <em>Figure 2</em> &amp; <strong>Table\u00a01</strong> where @@K0@@ holds.  ",
      ),
    ).toBe("See Figure 2 & Table 1 where … holds.");
  });

  it("keeps unknown entities and decodes numeric references", () => {
    expect(paragraphPlainText("x &#8212; y &bogus; &#x2014; z")).toBe(
      "x — y &bogus; — z",
    );
  });

  it("drops inline tags without adding spaces and keeps block boundaries", () => {
    expect(
      paragraphPlainText(
        "in Table <span>2</span>) and <em>after</em>, <a href=\"#\">linked</a>.",
      ),
    ).toBe("in Table 2) and after, linked.");
    expect(
      paragraphPlainText("<p>First sentence.</p><p>Second<br/>line</p>"),
    ).toBe("First sentence. Second line");
  });
});

describe("buildFigureCitations", () => {
  const figures = [fig("f1", 1), fig("f2", 2), fig("t1", 1, "table")];
  const paragraphs = [
    para("p1", "As shown in Figure 1, the model has two heads."),
    para(
      "p10",
      "In Table 1 we report every score. Additional discussion of the experimental setup, datasets, and hyperparameters fills this part of the appendix before the plot; Figure 2 plots the curve. Figure 2 again later.",
    ),
    para("p11", "The results in Figures 1 and 2 agree with Section 4."),
    para("p12", "No figure reference here."),
  ];
  const sections = [
    section("s1", "Introduction", "p1"),
    section("s2", "Experiments", "p10"),
  ];
  const paraFigureMap = {
    p1: ["f1"],
    p10: ["t1", "f2"],
    p11: ["f1", "f2"],
  };

  it("inverts the map in reading order and attributes sections", () => {
    const citations = buildFigureCitations({
      figures,
      paragraphs,
      paraFigureMap,
      sections,
    });

    expect(citations.f1.map((c) => [c.paraId, c.paraIndex, c.sectionTitle])).toEqual([
      ["p1", 0, "Introduction"],
      ["p11", 2, "Experiments"],
    ]);
    expect(citations.f2.map((c) => [c.paraId, c.sectionTitle])).toEqual([
      ["p10", "Experiments"],
      ["p11", "Experiments"],
    ]);
    expect(citations.t1.map((c) => c.paraId)).toEqual(["p10"]);
    // Never cited: absent so the card can show "Not cited in the text".
    expect(citations.f99).toBeUndefined();
  });

  it("keeps one entry per paragraph even when the map repeats an id", () => {
    const citations = buildFigureCitations({
      figures,
      paragraphs,
      paraFigureMap: { p1: ["f1", "f1"] },
    });
    expect(citations.f1).toHaveLength(1);
  });

  it("builds a snippet around the figure's own mention", () => {
    const citations = buildFigureCitations({
      figures,
      paragraphs,
      paraFigureMap,
      sections,
    });
    // p10 mentions Table 1 before Figure 2; the Figure 2 snippet starts there.
    expect(citations.f2[0].snippet).toContain("Figure 2 plots the curve");
    expect(citations.f2[0].snippet).not.toContain("Table 1");
    expect(citations.f1[0].snippet).toBe("As shown in Figure 1, the model has two heads.");
  });

  it("adds ellipses when the mention sits deep in a long paragraph", () => {
    const long = `${"word ".repeat(40)}see Figure 1 here ${"tail ".repeat(40)}`;
    const citations = buildFigureCitations({
      figures,
      paragraphs: [para("p1", long)],
      paraFigureMap: { p1: ["f1"] },
    });
    const snippet = citations.f1[0].snippet;
    expect(snippet.startsWith("…")).toBe(true);
    expect(snippet.endsWith("…")).toBe(true);
    expect(snippet).toContain("Figure 1");
    expect(snippet.length).toBeLessThan(180);
  });

  it("falls back cleanly without sections or matching figures", () => {
    const citations = buildFigureCitations({
      figures,
      paragraphs,
      paraFigureMap: { p1: ["f1", "gone"], ghost: ["f1"] },
    });
    expect(citations.f1).toHaveLength(1);
    expect(citations.f1[0].sectionTitle).toBeNull();
    expect(citations.f1[0].sectionId).toBeNull();
  });

  it("cleans inline markup and duplicate ellipses at snippet edges", () => {
    const withMarkup = buildFigureCitations({
      figures: [fig("f1", 1, "table")],
      paragraphs: [
        para("p1", "In Table <span>1</span>) we report every score."),
      ],
      paraFigureMap: { p1: ["f1"] },
    });
    expect(withMarkup.f1[0].snippet).toBe(
      "In Table 1) we report every score.",
    );
    expect(withMarkup.f1[0].snippet).not.toContain("1 )");

    const withEdgeMath = buildFigureCitations({
      figures: [fig("f1", 1)],
      paragraphs: [
        para(
          "p1",
          `Figure 1 ${"word ".repeat(17)}@@K0@@ BLEU ${"tail ".repeat(20)}`,
        ),
      ],
      paraFigureMap: { p1: ["f1"] },
    });
    const snippet = withEdgeMath.f1[0].snippet;
    expect(snippet).toContain("Figure 1");
    expect(snippet).not.toContain("……");
  });

  it("handles a figure without a parsed number using any mention", () => {
    const citations = buildFigureCitations({
      figures: [{ ...fig("f1", 1), number: null, label: "Figure" }],
      paragraphs: [para("p1", "Displayed in Figure 4 above.")],
      paraFigureMap: { p1: ["f1"] },
    });
    expect(citations.f1[0].snippet).toContain("Figure 4");
  });
});
