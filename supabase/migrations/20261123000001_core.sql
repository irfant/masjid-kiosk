-- Core schema for the cloud: mosques, members, settings, screens, devices, pairing,
-- content, platform content, publish state and the audit log.
--
-- Access model (policies in 20261123000002_rls.sql):
--   * anon gets nothing in this schema.
--   * authenticated reaches rows only through RLS scoped by mosque membership,
--     with platform admins (public.platform_admins) able to see and change everything.
--   * service_role (server-only code: publishing, device API, invites) bypasses RLS.
-- Bilingual content: `_id` (Indonesian, required) and `_en` (English, optional, '' when unset).

-- ------------------------------------------------------------------------ helpers

-- True when `tz` is an IANA zone name Postgres knows (e.g. Asia/Jakarta).
create function public.is_valid_timezone(tz text)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select tz is not null and exists (select 1 from pg_catalog.pg_timezone_names where name = tz)
$$;

-- ------------------------------------------------------------------------- tables

create table public.platform_admins (
  user_id    uuid primary key references auth.users (id) on delete cascade,
  created_at timestamptz not null default now()
);

create table public.themes (
  id         text primary key check (id ~ '^[a-z0-9][a-z0-9-]*$'),
  data       jsonb not null check (jsonb_typeof(data) = 'object'),
  created_at timestamptz not null default now()
);

create table public.mosques (
  id             uuid primary key default gen_random_uuid(),
  name           text not null check (btrim(name) <> ''),
  place          text not null default '',
  lat            double precision not null check (lat between -90 and 90),
  lng            double precision not null check (lng between -180 and 180),
  timezone       text not null check (public.is_valid_timezone(timezone)),
  lang_primary   text not null default 'id' check (lang_primary in ('id', 'en')),
  lang_secondary text check (lang_secondary in ('id', 'en') and lang_secondary <> lang_primary),
  -- Unguessable key naming the public version file masjid-public/v/<public_key>.json.
  public_key     text not null unique default encode(extensions.gen_random_bytes(16), 'hex'),
  theme_id       text not null default 'langit-nusantara' references public.themes (id),
  logo_media_id  uuid, -- FK to media (same mosque) added below
  created_at     timestamptz not null default now()
);

create table public.mosque_members (
  mosque_id  uuid not null references public.mosques (id) on delete cascade,
  user_id    uuid not null references auth.users (id) on delete cascade,
  role       text not null check (role in ('owner', 'editor')),
  created_at timestamptz not null default now(),
  primary key (mosque_id, user_id)
);
create index mosque_members_user_id_idx on public.mosque_members (user_id);

-- Shapes follow @masjid/core SnapshotSchema (prayer, iqamah, jumuah, quiet); publishing
-- validates them with parseSnapshot. Defaults mirror fixtures/sample-snapshot.json.
create table public.mosque_settings (
  mosque_id  uuid primary key references public.mosques (id) on delete cascade,
  prayer     jsonb not null default '{"method":"kemenag","adjustments":{},"overrides":[],"hijriOffset":0}'
             check (jsonb_typeof(prayer) = 'object'),
  iqamah     jsonb not null default '{"subuh":{"mode":"after","minutes":10},"dzuhur":{"mode":"after","minutes":10},"ashar":{"mode":"after","minutes":10},"maghrib":{"mode":"after","minutes":5},"isya":{"mode":"after","minutes":10}}'
             check (jsonb_typeof(iqamah) = 'object'),
  jumuah     jsonb not null default '{"time":"12:00"}' check (jsonb_typeof(jumuah) = 'object'),
  quiet      jsonb not null default '{"dailyMinutes":8,"jumuahMinutes":40,"tarawihMinutes":75,"special":[]}'
             check (jsonb_typeof(quiet) = 'object'),
  updated_at timestamptz not null default now()
);

create table public.screens (
  id         uuid primary key default gen_random_uuid(),
  mosque_id  uuid not null references public.mosques (id) on delete cascade,
  key        text not null check (key ~ '^[a-z0-9][a-z0-9-]{0,39}$'),
  name_id    text not null check (btrim(name_id) <> ''),
  name_en    text not null default '',
  created_at timestamptz not null default now(),
  unique (mosque_id, key),
  unique (id, mosque_id) -- target of the devices (screen_id, mosque_id) FK
);

create table public.devices (
  id                uuid primary key default gen_random_uuid(),
  mosque_id         uuid references public.mosques (id) on delete cascade, -- null until paired
  role              text not null check (role in ('hub', 'player')),
  screen_id         uuid,
  name              text not null default '',
  token_hash        text unique check (token_hash ~ '^[0-9a-f]{64}$'), -- sha256 hex; never exposed to users
  paired_at         timestamptz,
  last_heartbeat_at timestamptz,
  last_version      integer,
  software_version  text,
  health            jsonb,
  revoked_at        timestamptz,
  created_at        timestamptz not null default now(),
  -- A device's screen always belongs to the device's mosque.
  foreign key (screen_id, mosque_id) references public.screens (id, mosque_id) on delete set null (screen_id)
);
create index devices_mosque_id_idx on public.devices (mosque_id);

-- Service role only: a hub's pairing session. token_once holds the plaintext device token
-- only until the hub fetches it once, then it is nulled.
create table public.pairings (
  code              text primary key check (code ~ '^[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{6}$'),
  device_id         uuid not null references public.devices (id) on delete cascade,
  secret_hash       text not null check (secret_hash ~ '^[0-9a-f]{64}$'),
  expires_at        timestamptz not null,
  claimed_mosque_id uuid references public.mosques (id) on delete cascade,
  claimed_at        timestamptz,
  token_once        text,
  created_at        timestamptz not null default now()
);
create index pairings_device_id_idx on public.pairings (device_id);

create table public.sermons (
  id         uuid primary key default gen_random_uuid(),
  mosque_id  uuid not null references public.mosques (id) on delete cascade,
  date       date not null,
  title_id   text not null check (btrim(title_id) <> ''),
  title_en   text not null default '',
  khatib     text not null default '',
  imam       text not null default '',
  created_at timestamptz not null default now()
);
create index sermons_mosque_date_idx on public.sermons (mosque_id, date);

create table public.classes (
  id         uuid primary key default gen_random_uuid(),
  mosque_id  uuid not null references public.mosques (id) on delete cascade,
  day        smallint not null check (day between 0 and 6), -- 0 = Sunday (JS getDay)
  slot_id    text not null check (btrim(slot_id) <> ''),
  slot_en    text not null default '',
  title_id   text not null check (btrim(title_id) <> ''),
  title_en   text not null default '',
  teacher    text not null default '',
  active     boolean not null default true,
  created_at timestamptz not null default now()
);
create index classes_mosque_id_idx on public.classes (mosque_id);

create table public.events (
  id         uuid primary key default gen_random_uuid(),
  mosque_id  uuid not null references public.mosques (id) on delete cascade,
  starts_at  timestamptz not null,
  title_id   text not null check (btrim(title_id) <> ''),
  title_en   text not null default '',
  place_id   text not null default '',
  place_en   text not null default '',
  created_at timestamptz not null default now()
);
create index events_mosque_starts_idx on public.events (mosque_id, starts_at);

create table public.announcements (
  id          uuid primary key default gen_random_uuid(),
  mosque_id   uuid not null references public.mosques (id) on delete cascade,
  text_id     text not null check (btrim(text_id) <> ''),
  text_en     text not null default '',
  screen_keys text[] check (screen_keys is null or cardinality(screen_keys) > 0), -- null = all screens
  starts_at   timestamptz,
  ends_at     timestamptz,
  created_at  timestamptz not null default now(),
  check (starts_at is null or ends_at is null or ends_at > starts_at)
);
create index announcements_mosque_id_idx on public.announcements (mosque_id);

create table public.quotes (
  id         uuid primary key default gen_random_uuid(),
  mosque_id  uuid references public.mosques (id) on delete cascade, -- null = platform quote
  kind       text not null check (kind in ('verse', 'hadith')),
  ar         text not null default '',
  text_id    text not null check (btrim(text_id) <> ''),
  text_en    text not null default '',
  ref_id     text not null check (btrim(ref_id) <> ''),
  ref_en     text not null default '',
  active     boolean not null default true,
  created_at timestamptz not null default now()
);
create index quotes_mosque_id_idx on public.quotes (mosque_id);

-- Platform-owned news ticker items.
create table public.news (
  id            uuid primary key default gen_random_uuid(),
  text_id       text not null check (btrim(text_id) <> ''),
  text_en       text not null default '',
  publish_from  timestamptz,
  publish_until timestamptz,
  created_at    timestamptz not null default now(),
  check (publish_from is null or publish_until is null or publish_until > publish_from)
);

-- Stored at masjid-private/media/<mosque_id|platform>/<sha256>.<ext> (per owner); the snapshot `file` is <sha256>.<ext>.
create table public.media (
  id          uuid primary key default gen_random_uuid(),
  mosque_id   uuid references public.mosques (id) on delete cascade, -- null = platform media
  kind        text not null check (kind in ('image', 'video')),
  sha256      text not null check (sha256 ~ '^[0-9a-f]{64}$'),
  ext         text not null check (ext in ('jpg', 'jpeg', 'png', 'webp', 'mp4')),
  bytes       bigint not null check (bytes > 0),
  width       integer check (width > 0),
  height      integer check (height > 0),
  name        text not null default '',
  place_id    text not null default '',
  place_en    text not null default '',
  credit      text not null default '',
  licence     text not null default '',
  in_rotation boolean not null default true,
  sort        integer not null default 0,
  created_at  timestamptz not null default now(),
  check ((kind = 'video') = (ext = 'mp4')),
  unique (id, mosque_id) -- target of the mosques.logo_media_id FK
);
create index media_mosque_sort_idx on public.media (mosque_id, sort);

-- A mosque's logo must be one of its own media rows.
alter table public.mosques
  add foreign key (logo_media_id, id) references public.media (id, mosque_id) on delete set null (logo_media_id);

-- Platform quotes/news/media a mosque chose not to show.
create table public.hidden_platform_items (
  mosque_id  uuid not null references public.mosques (id) on delete cascade,
  item_type  text not null check (item_type in ('quote', 'news', 'media')),
  item_id    uuid not null,
  created_at timestamptz not null default now(),
  primary key (mosque_id, item_type, item_id)
);

-- Publish state per mosque. Written only by the publisher (service role).
create table public.content_versions (
  mosque_id    uuid primary key references public.mosques (id) on delete cascade,
  version      integer not null default 0 check (version >= 0),
  published_at timestamptz,
  published_by uuid references auth.users (id) on delete set null,
  last_error   text
);

-- Written only by the audit trigger (20261123000003_audit.sql). No FK on mosque_id so the
-- history of a deleted mosque survives.
create table public.audit_log (
  id         bigint generated always as identity primary key,
  mosque_id  uuid,
  table_name text not null,
  row_id     text,
  action     text not null check (action in ('INSERT', 'UPDATE', 'DELETE')),
  actor      uuid,
  at         timestamptz not null default now(),
  diff       jsonb
);
create index audit_log_mosque_at_idx on public.audit_log (mosque_id, at desc);

-- ------------------------------------------------- access helper functions (RLS)
-- SECURITY DEFINER so they can read platform_admins / mosque_members without
-- recursing through those tables' own policies; search_path pinned to ''.

create function public.is_platform_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.platform_admins where user_id = (select auth.uid()))
$$;

create function public.is_member(p_mosque_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.mosque_members
    where mosque_id = p_mosque_id and user_id = (select auth.uid())
  )
$$;

create function public.is_owner(p_mosque_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.mosque_members
    where mosque_id = p_mosque_id and user_id = (select auth.uid()) and role = 'owner'
  )
$$;

-- Every new mosque gets a settings row (defaults) and a publish counter at version 0.
create function public.init_mosque()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.mosque_settings (mosque_id) values (new.id) on conflict (mosque_id) do nothing;
  insert into public.content_versions (mosque_id) values (new.id) on conflict (mosque_id) do nothing;
  return null;
end
$$;

create trigger mosques_init after insert on public.mosques
  for each row execute function public.init_mosque();

create function public.touch_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end
$$;

create trigger mosque_settings_touch before update on public.mosque_settings
  for each row execute function public.touch_updated_at();

-- ------------------------------------------------------------------------- grants
-- Start from nothing for anon and authenticated, then grant only what the dashboard needs.

alter default privileges for role postgres in schema public revoke all on tables from anon, authenticated;
alter default privileges for role postgres in schema public revoke all on sequences from anon, authenticated;
alter default privileges for role postgres in schema public revoke execute on functions from anon, authenticated, public;

revoke all on all tables in schema public from anon, authenticated;
revoke all on all sequences in schema public from anon, authenticated;
revoke execute on all functions in schema public from anon, authenticated, public;

grant execute on function public.is_platform_admin(), public.is_member(uuid), public.is_owner(uuid)
  to authenticated, service_role;
grant execute on function public.is_valid_timezone(text) to authenticated, service_role;

grant select on public.platform_admins to authenticated;
grant select, insert, update, delete on public.themes to authenticated;
grant select, insert, delete on public.mosques to authenticated;
-- public_key and id are fixed once created.
grant update (name, place, lat, lng, timezone, lang_primary, lang_secondary, theme_id, logo_media_id)
  on public.mosques to authenticated;
grant select, insert, update, delete on public.mosque_members to authenticated;
grant select, insert on public.mosque_settings to authenticated;
grant update (prayer, iqamah, jumuah, quiet) on public.mosque_settings to authenticated;
grant select, insert, update, delete on public.screens to authenticated;

-- devices: every column except token_hash is readable; only name and screen are editable.
-- Pairing, token rotation and revocation go through the service role.
grant select (id, mosque_id, role, screen_id, name, paired_at, last_heartbeat_at, last_version,
              software_version, health, revoked_at, created_at)
  on public.devices to authenticated;
grant update (name, screen_id) on public.devices to authenticated;

-- pairings: no grant at all (service role only).

grant select, insert, update, delete on
  public.sermons, public.classes, public.events, public.announcements,
  public.quotes, public.news, public.media, public.hidden_platform_items
  to authenticated;

grant select on public.content_versions to authenticated;
grant select on public.audit_log to authenticated;

-- service_role keeps full access (it bypasses RLS) for server-only code.
grant all on all tables in schema public to service_role;
grant all on all sequences in schema public to service_role;
