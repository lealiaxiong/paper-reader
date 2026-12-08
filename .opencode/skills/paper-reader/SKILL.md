---
name: paper-reader
description: Use when the user wants to read a PDF-only paper in Paper Reader, write “In short” figure notes with their own model, or wants an invented worked-example payload for testing. This skill extracts a paper with the user's agent and publishes it through Paper Reader; the server never parses the PDF.
---

# Paper Reader: Agent Assist

## Start

1. If the user supplies an arXiv ID, call `find_library_paper` first. If it returns `found: true`, use that durable `?d=` link; do not re-parse unless the user asks to refresh.
2. If no saved copy exists, check whether the paper has an HTML or ar5iv reader at `/read/arxiv/<id>`; prefer the deterministic version.
3. If no deterministic reader exists, or the user wants an invented example, use this skill.
4. Call `paper_format` first and use its schema and worked example.
5. Read the PDF natively with the `read` tool. If that fails, follow [rasterization] below.
6. Emit the payload. Before publishing, ask the user where to save it as a JSON file. Suggest `~/Documents/paper-reader/payloads/paper-reader-<arxivId>.json` by default; use the directory or filename they choose. Do not save payloads inside the paper-reader repository unless the user explicitly asks. Then call `publish_paper`.
7. Return the published URL and the saved payload path. If the server says `HTML_AVAILABLE`, use its deterministic URL instead; retry on `RATE_LIMITED` or `METADATA_UNAVAILABLE`.

## Re-publishing after expiry

Save the emitted payload to the user-approved JSON file and note its path.
Treat that file as the reusable source of truth for the reading link. When the
link expires, re-send the saved file with `publish_paper` instead of extracting
the PDF again. If the user has not chosen a location, propose
`~/Documents/paper-reader/payloads/paper-reader-<arxivId>.json` and wait for
their confirmation before saving.

## Extraction contract

- Paragraphs are `p1`, `p2`, … in reading order. Each has plain `text`, sanitized `html`, and ordered `mathTex`.
- Paragraph HTML may use only `a`, `b`, `i`, `em`, `strong`, `cite`, `sub`, `sup`, `code`, `span`, and `br`.
- Inline math is `@@K0@@`, `@@K1@@`, … in the same order as `mathTex`.
- Citations use `@@R{r1}@@`, `@@R{r2}@@`, … in `html` with the visible label in `text`; include `bibliography` entries (`id: r1`, `r2`, …, `label`, full plain-text `text`, optional `url`) for every cited work. Copy citation labels and reference text from the PDF; never invent numbers.
- Sections use `s1`, `s2`, … with `title`, `level` (1–3), and `paragraphId` pointing at the section's first paragraph, for the reader table of contents.
- Figures are `f1`, `f2`, …; copy captions verbatim and never invent numbers.
- A figure uses `tableHtml` or a one-based `pdfPage`, with `bbox` as normalized `[x, y, width, height]`. Do not use `imageUrl`.
- Include `paraFigureMap` only for mappings the server's regex would miss.
- `client` selects `name`, `model`, and `skillVersion` so provenance remains useful.

## Native PDF reading

Attach the PDF natively (vision-capable hosts attach pages directly) or ask
for vision when the attached pages need figures or equations; do not paste
PDF bytes into a prompt. Rasterization below is the fallback for hosts that
cannot take PDFs natively.

## Rasterization

When native PDF reading is unavailable, run the bundled script inside this
skill directory (the `scripts/crop-figures.mjs` next to this file):

```sh
node <skill-dir>/scripts/crop-figures.mjs <paper.pdf> <output-dir>
```

The script tries `pdftoppm`, then `mutool`, then `pdfimages`. It writes one PNG per page and a JSON manifest with normalized page rectangles. Read those PNGs with your native tool, then publish page/bbox data. Rasters never leave the machine.

## Results

- `201` returns a short-lived handoff URL.
- `200` with `deduped: true` returns the previous link; do not extend it.
- `410` means the link expired; re-send the saved payload file with `publish_paper`. Do not re-read the PDF unless the paper or saved payload is stale.
- `422` means the metadata or figure source was wrong; inspect the expected values in `details` and fix the payload.
- `409 HTML_AVAILABLE` means the deterministic reader is preferable.
- With an account-issued agent key, the response also includes a durable
  `libraryUrl` (`?d=`, no expiry) saved to the publisher's library — prefer
  it for stable sharing/citation over the expiring `?h=` link. The tool
  already surfaces it as `saved to library: …`; pass that URL to the user.

## Writing “In short” figure notes

Use this when the user asks for figure or table notes (or asks to replace the
server's notes with their model's). If the user gave only an arXiv ID, call
`find_library_paper` first and use the returned `?d=` URL when a saved copy
exists. Prefer the deterministic reader when there is no saved Agent Assist
copy: load `/read/arxiv/<id>`, use each figure or table's caption plus the
paragraphs that cite it (from the reader's figure rail — tables share the same
`f1`, `f2`, … ids as figures, with `kind: "table"`), and write notes keyed by
figure/table id.

- One or two plain-English sentences per figure or table; plain text only, at
  most 500 characters. Never invent numbers beyond the caption and citing text.
- Call `publish_explanations` with the paper's URL, the notes map, and a
  `client` object identifying you (`name`, `model`, `skillVersion`), e.g.
  `publish_explanations("<paperUrl>", { "f1": "…" }, { "name": "<agent>", "model": "<your model>" })`.
  For an Agent Assist paper, pass its `/read/arxiv/<id>?h=<slug>` URL so the
  notes update the handoff in place; for a durable saved paper, pass its
  `/read/arxiv/<id>?d=<slug>` URL so the owner's library copy updates in
  place. The reader credits these notes as "In short notes provided by
  <your model>".
- Return the URL the tool gives you: `/read/arxiv/<id>?e=<slug>` for an
  overlay (or the same `?h=`/`?d=` URL for an in-place update). Only the
  overlay expires like other capability links; durable `?d=` updates do not.
  Notes replace the server's notes for those figures at render time; the
  paragraphs and figure map are unchanged.

## Invented example

Use an invented paper only when requested for testing. Keep title, authors, and captions invented and label the example explicitly.
