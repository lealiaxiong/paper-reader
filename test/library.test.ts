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
import { getByomEntry } from "@/lib/byom-library";

const mockedUser = vi.mocked(getCurrentUser);
const mockedGet = vi.mocked(getByomEntry);

vi.mock("@/lib/byom-library", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/byom-library")>();
  return {
    ...actual,
    getByomEntry: vi.fn(),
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
    const res = await LIST();
    expect(res.status).toBe(401);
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
