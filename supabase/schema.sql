-- Run this once in your free Supabase project's SQL Editor to enable real-time Settl trip links.
create table if not exists public.settl_trips (
  id text primary key,
  payload jsonb not null,
  updated_at timestamptz not null default now()
);

alter table public.settl_trips enable row level security;

-- Unguessable 8-char room IDs act as capability tokens (zero-login sharing).
create policy "Allow read by room id"
  on public.settl_trips for select
  using (true);

create policy "Allow upsert by room id"
  on public.settl_trips for insert
  with check (length(id) >= 6);

create policy "Allow update by room id"
  on public.settl_trips for update
  using (true)
  with check (length(id) >= 6);
