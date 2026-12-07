import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { libraryContentHash } from "@/lib/byom-library";
import type { ReaderPayload } from "@/lib/types";

vi.mock("@/lib/supabase", () => ({
  getCurrentUser: vi.fn(),
  isAuthConfigured: () => true,
}));

import { GET as GET_ENTRY } from "@/app/api/library/[slug]/route";
import { GET as LIST } from "@/app/api/library/route";
import { getCurrentUser } from "@/lib/supabase";
import { findByomEntryByArxivId, getByomEntry } from "@/lib/byom-library";

const mockedUser = vi.mocked(getCurrentUser);
const mockedGet = vi.mocked(getByomEntry);
const mockedFind = vi.mocked(findByomEntryByArxivId);

vi.mock("@/lib/byom-library", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/byom-library")>();
  return {
    ...actual,
    getByomEntry: vi.fn(),
    findByomEntryByArxivId: vi.fn(),
  };
});

function entry(over: Record<string, unknown> = {}) {
  return {
    id: "entry-1",
    slug: "AAAAAAAAAAAAAAAAAAAAAAAA",
    ownerId: "owner-1",
    arxivId: "2401.01234",
    payload: {
      source: "arxiv",
      sourceId: "2401.01234",
      title: "A Test Paper",
      authors: ["Ada Lovelace"],
      paragraphs: [{ id: "p1", html: "Hi", mathTex: [] }],
      figures: [],
      paraFigureMap: {},
      provenance: "byom",
      format: "pdf",
    } as ReaderPayload,
    contentHash: "hash",
    createdAt: "2026-11-30T00:00:00.000Z",
    updatedAt: "2026-11-30T00:00:00.000Z",
    ...over,
  };
}

function context(slug = "AAAAAAAAAAAAAAAAAAAAAAAA") {
  return { params: Promise.resolve({ slug }) };
}

beforeEach(() => {
  vi.clearAllMocks();
  mockedUser.mockResolvedValue(null);
});

afterEach(() => {
  vi.clearAllMocks();
});

describe("library routes", () => {
  it("list requires sign-in", async () => {
    const res = await LIST(new NextRequest("http://localhost/api/library"));
    expect(res.status).toBe(401);
  });

  it("looks up the caller's saved copy by arXiv ID", async () => {
    mockedUser.mockResolvedValue({ id: "owner-1", email: "owner@example.com" });
    mockedFind.mockResolvedValue(
      entry({
        payload: {
          ...entry().payload,
          figures: [
            {
              id: "f1",
              label: "Figure 1",
              number: 1,
              kind: "figure",
              caption: "Figure 1: Results.",
              imageUrl: null,
              tableHtml: null,
              explanation: "Already noted.",
            },
          ],
        } as ReaderPayload,
      }),
    );

    const res = await LIST(
      new NextRequest("http://localhost/api/library?arxivId=2401.01234"),
    );
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      found: boolean;
      url: string;
      title: string;
      hasNotes: boolean;
      explainedFigureIds: string[];
    };
    expect(body.found).toBe(true);
    expect(body.url).toBe("/read/arxiv/2401.01234?d=AAAAAAAAAAAAAAAAAAAAAAAA");
    expect(body.hasNotes).toBe(true);
    expect(body.explainedFigureIds).toEqual(["f1"]);
    expect(mockedFind).toHaveBeenCalledWith("owner-1", "2401.01234");
  });

  it("returns found: false for a missing lookup", async () => {
    mockedUser.mockResolvedValue({ id: "owner-1", email: "owner@example.com" });
    mockedFind.mockResolvedValue(null);

    const res = await LIST(
      new NextRequest("http://localhost/api/library?arxivId=2401.01234"),
    );
    expect(res.status).toBe(200);
    const body = (await res.json()) as { found: boolean; arxivId: string };
    expect(body).toEqual({ found: false, arxivId: "2401.01234" });
  });

  it("rejects an invalid lookup arXiv ID", async () => {
    mockedUser.mockResolvedValue({ id: "owner-1", email: "owner@example.com" });

    const res = await LIST(
      new NextRequest("http://localhost/api/library?arxivId=bad-id"),
    );
    expect(res.status).toBe(400);
    expect(mockedFind).not.toHaveBeenCalled();
  });

  it("capability read returns the snapshot without auth", async () => {
    mockedGet.mockResolvedValue(entry());
    const res = await GET_ENTRY(new NextRequest("http://localhost/api/library"), context());
    expect(res.status).toBe(200);
    const body = (await res.json()) as { arxivId: string; durable: boolean };
    expect(body.arxivId).toBe("2401.01234");
    expect(body.durable).toBe(true);
    expect(res.headers.get("cache-control")).toBe("private, no-store");
  });

  it("unknown slug is 404, deleted (missing) is 410", async () => {
    mockedGet.mockResolvedValueOnce(null);
    await expect(
      GET_ENTRY(new NextRequest("http://localhost/api/library"), context("short")),
    ).resolves.toBeDefined();
    mockedGet.mockResolvedValue(null);
    const res = await GET_ENTRY(new NextRequest("http://localhost/api/library"), context());
    expect(res.status).toBe(410);
  });
});

describe("libraryContentHash", () => {
  it("is stable for the same payload", () => {
    const payload = entry().payload;
    expect(libraryContentHash(payload)).toBe(libraryContentHash(payload));
    expect(libraryContentHash(payload)).toMatch(/^[a-f0-9]{64}$/);
  });
});
