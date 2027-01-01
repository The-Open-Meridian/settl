-- Hardened Settl Schema: Zero-Login Live Trips (30-day TTL + View/Edit Keys) + Optional Google Auth Sync

create table if not exists public.settl_trips (
  id text primary key check (id ~ '^[a-z0-9_-]{10,32}$'),
  payload jsonb not null check (
    jsonb_typeof(payload) = 'object'
    and octet_length(payload::text) <= 65536
    and jsonb_typeof(payload->'name') = 'string'
    and jsonb_typeof(payload->'members') = 'array'
    and jsonb_typeof(payload->'expenses') = 'array'
  ),
  edit_key_hash text,
  owner_id uuid references auth.users(id) on delete set null,
  expires_at timestamptz,
  updated_at timestamptz not null default now()
);

create index if not exists idx_settl_trips_owner_id
  on public.settl_trips (owner_id) where owner_id is not null;

create index if not exists idx_settl_trips_expires_at
  on public.settl_trips (expires_at) where expires_at is not null;

alter table public.settl_trips enable row level security;
revoke all on table public.settl_trips from public, anon, authenticated;

-- Optional Google-signed-in user profiles (cross-device UPI ID & name sync)
create table if not exists public.user_profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  display_name text not null default '',
  upi_id text not null default '',
  phone text not null default '',
  updated_at timestamptz not null default now()
);

alter table public.user_profiles enable row level security;

create policy "Users can view own profile"
  on public.user_profiles for select to authenticated
  using ((select auth.uid()) = id);

create policy "Users can insert own profile"
  on public.user_profiles for insert to authenticated
  with check ((select auth.uid()) = id);

create policy "Users can update own profile"
  on public.user_profiles for update to authenticated
  using ((select auth.uid()) = id)
  with check ((select auth.uid()) = id);

create or replace function public.get_settl_trip(p_id text)
returns table (payload jsonb, updated_at timestamptz, expires_at timestamptz)
language plpgsql
security definer
set search_path = ''
as $$
begin
  if p_id is null or p_id !~ '^[a-z0-9_-]{10,32}$' then
    return;
  end if;

  return query
    select t.payload, t.updated_at, t.expires_at
    from public.settl_trips as t
    where t.id = p_id
      and (t.expires_at is null or t.expires_at > now())
    limit 1;
end;
$$;

create or replace function public.upsert_settl_trip(
  p_id text,
  p_payload jsonb,
  p_edit_key text default null
)
returns timestamptz
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_now timestamptz := now();
  v_uid uuid := auth.uid();
  v_key_hash text;
  v_existing record;
begin
  if p_id is null or p_id !~ '^[a-z0-9_-]{10,32}$' then
    raise exception 'Invalid room id' using errcode = '22023';
  end if;

  if p_payload is null
     or jsonb_typeof(p_payload) <> 'object'
     or octet_length(p_payload::text) > 65536
     or jsonb_typeof(p_payload->'name') <> 'string'
     or jsonb_typeof(p_payload->'members') <> 'array'
     or jsonb_typeof(p_payload->'expenses') <> 'array' then
    raise exception 'Invalid Settl trip payload' using errcode = '22023';
  end if;

  if p_edit_key is not null and length(p_edit_key) >= 8 then
    v_key_hash := encode(sha256(convert_to(p_edit_key, 'utf8')), 'hex');
  end if;

  delete from public.settl_trips
  where expires_at is not null and expires_at < v_now;

  select id, edit_key_hash, owner_id
    into v_existing
  from public.settl_trips
  where id = p_id;

  if not found then
    if v_uid is null and v_key_hash is null then
      raise exception 'Edit key or sign-in required to create room' using errcode = '42501';
    end if;

    insert into public.settl_trips (id, payload, edit_key_hash, owner_id, expires_at, updated_at)
    values (
      p_id,
      p_payload,
      v_key_hash,
      v_uid,
      case when v_uid is not null then null else v_now + interval '30 days' end,
      v_now
    );
  else
    if not coalesce(
      (v_uid is not null and v_existing.owner_id is not null and v_existing.owner_id = v_uid)
      or (v_existing.edit_key_hash is not null and v_key_hash is not null and v_key_hash = v_existing.edit_key_hash),
      false
    ) then
      raise exception 'Read-only trip link: edit key required' using errcode = '42501';
    end if;

    update public.settl_trips
    set payload = p_payload,
        owner_id = coalesce(v_existing.owner_id, v_uid),
        expires_at = case when coalesce(v_existing.owner_id, v_uid) is not null then null else v_now + interval '30 days' end,
        updated_at = v_now
    where id = p_id;
  end if;

  return v_now;
end;
$$;

create or replace function public.list_my_settl_trips()
returns table (id text, payload jsonb, updated_at timestamptz)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then
    return;
  end if;

  return query
    select t.id, t.payload, t.updated_at
    from public.settl_trips as t
    where t.owner_id = v_uid
    order by t.updated_at desc
    limit 50;
end;
$$;

create or replace function public.delete_my_settl_trip(p_id text)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_count integer;
begin
  if v_uid is null or p_id is null then
    return false;
  end if;

  delete from public.settl_trips
  where id = p_id and owner_id = v_uid;

  get diagnostics v_count = row_count;
  return v_count > 0;
end;
$$;

revoke all on function public.get_settl_trip(text) from public;
revoke all on function public.upsert_settl_trip(text, jsonb, text) from public;
revoke all on function public.list_my_settl_trips() from public;
revoke all on function public.delete_my_settl_trip(text) from public;

grant execute on function public.get_settl_trip(text) to anon, authenticated;
grant execute on function public.upsert_settl_trip(text, jsonb, text) to anon, authenticated;
grant execute on function public.list_my_settl_trips() to authenticated;
grant execute on function public.delete_my_settl_trip(text) to authenticated;
