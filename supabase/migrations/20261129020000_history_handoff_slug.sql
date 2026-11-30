-- History needs the handoff slug to deep-link BYOM reads
-- (/read/arxiv/<id>?h=<slug>) instead of dead-ending at the
-- deterministic route. NULL for deterministic reads.
alter table public.history
  add column if not exists handoff_slug text;
