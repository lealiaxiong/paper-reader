import type { ReaderPayload } from "./types";

export const GLOSS_MIRROR_PREFIX = "paper-reader:glosses:";

export interface GlossMirror {
  explanations: Record<string, string>;
  savedAt: number;
}

/**
 * Merge user-supplied glosses onto a loaded payload. Overlay wins: a gloss
 * replaces whatever explanation was there; unknown figure ids are ignored.
 * Paragraphs and the figure map are never touched, and the input is not
 * mutated.
 */
export function mergeGlosses(
  payload: ReaderPayload,
  glosses: Record<string, string>,
): ReaderPayload {
  let changed = false;
  const figures = payload.figures.map((figure) => {
    const gloss = glosses[figure.id];
    if (gloss) {
      changed = true;
      return { ...figure, explanation: gloss };
    }
    return figure;
  });
  return {
    ...payload,
    figures,
    ...(changed ? { explanationSource: "byom" as const } : {}),
  };
}

export function mirrorKey(arxivId: string): string {
  return `${GLOSS_MIRROR_PREFIX}${arxivId}`;
}

/** Best-effort mirror read. Returns null outside the browser or on bad data. */
export function readGlossMirror(arxivId: string): GlossMirror | null {
  try {
    if (typeof window === "undefined") return null;
    const raw = window.localStorage.getItem(mirrorKey(arxivId));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<GlossMirror>;
    if (
      !parsed ||
      typeof parsed.explanations !== "object" ||
      parsed.explanations === null ||
      typeof parsed.savedAt !== "number"
    ) {
      return null;
    }
    const explanations: Record<string, string> = {};
    for (const [key, value] of Object.entries(parsed.explanations)) {
      if (typeof value === "string" && value.length > 0) explanations[key] = value;
    }
    return Object.keys(explanations).length > 0
      ? { explanations, savedAt: parsed.savedAt }
      : null;
  } catch {
    return null;
  }
}

/** Best-effort mirror write. Never throws. */
export function writeGlossMirror(
  arxivId: string,
  explanations: Record<string, string>,
): void {
  try {
    if (typeof window === "undefined") return;
    window.localStorage.setItem(
      mirrorKey(arxivId),
      JSON.stringify({ explanations, savedAt: Date.now() }),
    );
  } catch {
    // Private mode / quota: the overlay itself remains the reliable path.
  }
}
