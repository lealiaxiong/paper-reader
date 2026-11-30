import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { NextRequest } from "next/server";
import { POST } from "@/app/api/explanations/route";
import { GET as GET_GLOSS } from "@/app/api/gloss/[slug]/route";
import { createHandoff, resetHandoffMemoryForTests } from "@/lib/handoff";
import { publisherIdFor } from "@/lib/publish-auth";
import { resetGlossMemoryForTests } from "@/lib/gloss";
import type { ReaderPayload } from "@/lib/types";

function payload(): ReaderPayload {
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

function postRequest(body: unknown, token?: string): NextRequest {
  return new NextRequest("http://localhost/api/explanations", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      ...(token ? { authorization: `Bearer ${token}` } : {}),
    },
    body: JSON.stringify(body),
  });
}

function context(slug: string) {
  return { params: Promise.resolve({ slug }) };
}

beforeEach(() => {
  resetHandoffMemoryForTests();
  resetGlossMemoryForTests();
  process.env.PUBLISH_TOKENS = "test-token,other-token";
  delete process.env.ADMIN_TOKEN;
});

afterEach(() => {
  delete process.env.PUBLISH_TOKENS;
  delete process.env.ADMIN_TOKEN;
});

describe("explanations routes", () => {
  it("creates an overlay readable via the gloss route", async () => {
    const res = await POST(
      postRequest(
        {
          arxivId: "2401.01234",
          explanations: { f1: "Short gloss." },
          client: { name: "opencode", model: "muse-ember" },
        },
        "test-token",
      ),
    );
    expect(res.status).toBe(201);
    const body = (await res.json()) as { slug: string; url: string };
    expect(body.url).toBe(`/read/arxiv/2401.01234?e=${body.slug}`);

    const glossRes = await GET_GLOSS(
      new NextRequest("http://localhost/api/gloss"),
      context(body.slug),
    );
    expect(glossRes.status).toBe(200);
    expect(glossRes.headers.get("cache-control")).toBe("private, no-store");
    const glossBody = (await glossRes.json()) as {
      explanations: Record<string, string>;
      arxivId: string;
      client?: { name?: string; model?: string };
    };
    expect(glossBody.arxivId).toBe("2401.01234");
    expect(glossBody.explanations).toEqual({ f1: "Short gloss." });
    expect(glossBody.client?.model).toBe("muse-ember");
  });

  it("returns 410 for an unknown gloss slug", async () => {
    const res = await GET_GLOSS(
      new NextRequest("http://localhost/api/gloss"),
      context("a".repeat(24)),
    );
    expect(res.status).toBe(410);
  });

  it("requires a publisher token and rejects unauthenticated writes", async () => {
    const res = await POST(
      postRequest({ arxivId: "2401.01234", explanations: { f1: "Hi" } }),
    );
    expect(res.status).toBe(401);
  });

  it("updates a handoff in place and enforces ownership", async () => {
    const created = await createHandoff({
      arxivId: "2401.01234",
      publisherId: publisherIdFor("test-token"),
      payload: payload(),
    });

    const stranger = await POST(
      postRequest(
        { slug: created.record.slug, explanations: { f1: "Hijack." } },
        "other-token",
      ),
    );
    expect(stranger.status).toBe(403);

    const owner = await POST(
      postRequest(
        { slug: created.record.slug, explanations: { f1: "New gloss." } },
        "test-token",
      ),
    );
    expect(owner.status).toBe(200);
    const body = (await owner.json()) as { url: string };
    expect(body.url).toBe(`/read/arxiv/2401.01234?h=${created.record.slug}`);
  });

  it("fails closed when publishing is not configured", async () => {
    delete process.env.PUBLISH_TOKENS;
    const res = await POST(
      postRequest(
        { arxivId: "2401.01234", explanations: { f1: "Hi" } },
        "test-token",
      ),
    );
    expect(res.status).toBe(503);
  });
});
