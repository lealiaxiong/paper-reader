"use client";

import type { PDFDocumentProxy } from "pdfjs-dist";

type PdfJSLib = typeof import("pdfjs-dist");

/** One `getDocument` promise per paper so crops and the pane share a load. */
const docCache = new Map<string, Promise<PDFDocumentProxy>>();
let libPromise: Promise<PdfJSLib> | null = null;

/**
 * Lazy-load pdfjs-dist so deterministic readers (which never open the pane)
 * don't pay for the bundle. The worker is same-origin via `worker-src`.
 */
export function loadPdfLib(): Promise<PdfJSLib> {
  if (libPromise) return libPromise;
  libPromise = import("pdfjs-dist").then((lib) => {
    lib.GlobalWorkerOptions.workerSrc = new URL(
      "pdfjs-dist/build/pdf.worker.min.mjs",
      import.meta.url,
    ).toString();
    return lib;
  });
  return libPromise;
}

export function loadPdfDocument(
  lib: PdfJSLib,
  arxivId: string,
): Promise<PDFDocumentProxy> {
  const cached = docCache.get(arxivId);
  if (cached) return cached;
  const task = lib.getDocument({
    url: `/api/pdf/arxiv/${encodeURIComponent(arxivId)}`,
    enableXfa: false,
  });
  const promise = task.promise;
  docCache.set(arxivId, promise);
  promise.catch(() => {
    if (docCache.get(arxivId) === promise) docCache.delete(arxivId);
  });
  return promise;
}
