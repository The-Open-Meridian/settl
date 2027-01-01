-- Hardened Settl Live Trips table + capability-token RPCs
-- RLS is enabled with zero direct public table access so nobody can enumerate or delete trips.
-- Friends with the exact unguessable 12-char room ID sync via get_settl_trip / upsert_settl_trip.

create table if not exists public.settl_trips (
  id text primary key check (id ~ '^[a-z0-9_-]{10,32}$'),
  payload jsonb not null check (jsonb_typeof(payload) = 'object' and octet_length(payload::text) <= 65536),
  updated_at timestamptz not null default now()
);

alter table public.settl_trips enable row level security;

revoke all on table public.settl_trips from public, anon, authenticated;

create or replace function public.get_settl_trip(p_id text)
returns table (payload jsonb, updated_at timestamptz)
language plpgsql
security definer
set search_path = ''
as $$
begin
  if p_id is null or p_id !~ '^[a-z0-9_-]{10,32}$' then
    return;
  end if;

  return query
    select t.payload, t.updated_at
    from public.settl_trips as t
    where t.id = p_id
    limit 1;
end;
$$;

create or replace function public.upsert_settl_trip(p_id text, p_payload jsonb)
returns timestamptz
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_now timestamptz := now();
begin
  if p_id is null or p_id !~ '^[a-z0-9_-]{10,32}$' then
    raise exception 'Invalid room id' using errcode = '22023';
  end if;

  if p_payload is null or jsonb_typeof(p_payload) <> 'object' or octet_length(p_payload::text) > 65536 then
    raise exception 'Invalid or oversized payload' using errcode = '22023';
  end if;

  insert into public.settl_trips (id, payload, updated_at)
  values (p_id, p_payload, v_now)
  on conflict (id) do update
    set payload = excluded.payload,
        updated_at = v_now;

  return v_now;
end;
$$;

revoke all on function public.get_settl_trip(text) from public;
revoke all on function public.upsert_settl_trip(text, jsonb) from public;
grant execute on function public.get_settl_trip(text) to anon, authenticated;
grant execute on function public.upsert_settl_trip(text, jsonb) to anon, authenticated;
