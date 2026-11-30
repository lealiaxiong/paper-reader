-- Paper Reader identity + history (M6).
-- Apply in the Supabase SQL editor (or `supabase db push`). Anonymous
-- reading never touches these tables; RLS is deny-by-default and every
-- read/write is scoped to the owning user.

create extension if not exists "pgcrypto";

-- Reading history: one row per (user, source, paper), bumped on each read.
create table if not exists public.history (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  source text not null,
  paper_id text not null,
  title text not null default '',
  format text,
  provenance text,
  opened_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  unique (user_id, source, paper_id)
);
create index if not exists history_user_opened_idx
  on public.history (user_id, opened_at desc);

alter table public.history enable row level security;

drop policy if exists "history_own" on public.history;
create policy "history_own" on public.history
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

-- Per-user publishing credentials (revocable).
-- Only the SHA-256 hash is stored; the plain token is shown once at issue.
create table if not exists public.api_tokens (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  token_hash text not null unique,
  token_prefix text not null,
  label text not null default '',
  created_at timestamptz not null default now(),
  last_used_at timestamptz,
  revoked_at timestamptz
);
create index if not exists api_tokens_user_idx
  on public.api_tokens (user_id, revoked_at);

alter table public.api_tokens enable row level security;

drop policy if exists "api_tokens_own" on public.api_tokens;
create policy "api_tokens_own" on public.api_tokens
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

-- Server-side token verification uses the service role (bypasses RLS);
-- the service key is server-only and never shipped to the browser.

-- Private upload storage (used by M7; provisioned now so M6 ships the
-- identity foundation with the bucket in place).
insert into storage.buckets (id, name, public)
values ('uploads', 'uploads', false)
on conflict (id) do nothing;

drop policy if exists "uploads_owner" on storage.objects;
create policy "uploads_owner" on storage.objects
  for all using (bucket_id = 'uploads' and (storage.foldername(name))[1] = auth.uid()::text)
  with check (bucket_id = 'uploads' and (storage.foldername(name))[1] = auth.uid()::text);
