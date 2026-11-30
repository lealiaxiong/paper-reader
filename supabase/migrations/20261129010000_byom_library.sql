-- Durable BYOM library for arXiv PDF-only papers (post-M6).
-- Owner-scoped, no TTL: an entry lives until the owner deletes it.
-- Reads are capability-only via the unguessable slug (shareable
-- unlisted link); mutations require the owning user session.
-- Complements the ephemeral handoff namespace (anonymous readers).

create table if not exists public.byom_entries (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique,
  owner_id uuid not null references auth.users (id) on delete cascade,
  arxiv_id text not null,
  payload jsonb not null,
  client jsonb,
  content_hash text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (owner_id, arxiv_id)
);
create index if not exists byom_entries_owner_idx
  on public.byom_entries (owner_id, updated_at desc);

alter table public.byom_entries enable row level security;

drop policy if exists "byom_entries_own" on public.byom_entries;
create policy "byom_entries_own" on public.byom_entries
  for all using (auth.uid() = owner_id) with check (auth.uid() = owner_id);

-- Serving the shared link is capability-only (the slug is the secret):
-- reads go through the service role after slug lookup (mutations still
-- require the owning session and are enforced in the API routes).
