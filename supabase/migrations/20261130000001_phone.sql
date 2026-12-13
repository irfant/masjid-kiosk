-- Phone page (Plan 3, Task 2): recordings (audio), phone video variants and the hotspot's network
-- settings.

-- ----------------------------------------------------------------------- media: audio, variants
alter table public.media drop constraint if exists media_kind_check;
alter table public.media drop constraint if exists media_ext_check;
alter table public.media drop constraint if exists media_check;

alter table public.media
  add column variant_of uuid references public.media (id) on delete cascade,
  add column duration_s integer check (duration_s is null or duration_s > 0);

alter table public.media
  add constraint media_kind_check check (kind in ('image', 'video', 'audio')),
  add constraint media_ext_check check (ext in ('jpg', 'jpeg', 'png', 'webp', 'mp4', 'mp3', 'm4a')),
  -- video <=> mp4, audio <=> mp3/m4a (everything else is an image)
  add constraint media_kind_ext_check check (
    (kind = 'video') = (ext = 'mp4')
    and (kind = 'audio') = (ext in ('mp3', 'm4a'))
  ),
  -- Audio and phone variants are never part of the TV's photo rotation.
  add constraint media_rotation_check check (not (kind = 'audio' or variant_of is not null) or not in_rotation);

-- At most one phone variant per original.
create unique index media_variant_of_key on public.media (variant_of) where variant_of is not null;

-- A variant is a video row of the same owner as its original, and the original is a video that is
-- not itself a variant (no chains, in either direction). A composite foreign key cannot say this:
-- platform media has a null owner and a null never matches. The same trigger keeps audio and
-- variant rows out of the TV rotation whatever the caller sent (media_rotation_check backs it up).
create function public.check_media_variant()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  orig public.media;
begin
  if new.kind = 'audio' or new.variant_of is not null then
    new.in_rotation := false;
  end if;
  if new.variant_of is null then
    return new;
  end if;
  select * into orig from public.media where id = new.variant_of;
  if new.kind <> 'video'
     or orig.id is null
     or orig.kind <> 'video'
     or orig.variant_of is not null
     or orig.mosque_id is distinct from new.mosque_id
     or exists (select 1 from public.media where variant_of = new.id) then
    raise exception 'a media variant must be a video of the same owner as its original video'
      using errcode = '23514';
  end if;
  return new;
end
$$;
revoke execute on function public.check_media_variant() from public, anon, authenticated;

create trigger media_variant_check before insert or update on public.media
  for each row execute function public.check_media_variant();

-- -------------------------------------------------------------------------------- audio_items
-- A recording of a sermon or class. The file itself is a media row of kind 'audio'.
create table public.audio_items (
  id         uuid primary key default gen_random_uuid(),
  mosque_id  uuid not null references public.mosques (id) on delete cascade,
  media_id   uuid not null,
  kind       text not null check (kind in ('sermon', 'class', 'other')),
  title_id   text not null check (btrim(title_id) <> ''),
  title_en   text not null default '',
  speaker    text not null default '',
  date       date,
  created_at timestamptz not null default now(),
  -- the recording is one of this mosque's own media rows
  foreign key (media_id, mosque_id) references public.media (id, mosque_id) on delete cascade
);
create index audio_items_mosque_date_idx on public.audio_items (mosque_id, date desc nulls last, created_at desc);
create index audio_items_media_id_idx on public.audio_items (media_id);

alter table public.audio_items enable row level security;
create policy audio_items_all on public.audio_items for all to authenticated
  using (public.is_member(mosque_id) or (select public.is_platform_admin()))
  with check (public.is_member(mosque_id) or (select public.is_platform_admin()));

grant select, insert, update, delete on public.audio_items to authenticated;
grant all on public.audio_items to service_role;

create trigger audit_row_change after insert or update or delete on public.audio_items
  for each row execute function public.audit_row_change('id');

-- A recording must point at an audio media row.
create function public.check_audio_item_media()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if not exists (select 1 from public.media where id = new.media_id and kind = 'audio') then
    raise exception 'an audio item needs an audio media file' using errcode = '23514';
  end if;
  return new;
end
$$;
revoke execute on function public.check_audio_item_media() from public, anon, authenticated;
create trigger audio_items_media_check before insert or update of media_id on public.audio_items
  for each row execute function public.check_audio_item_media();

-- ----------------------------------------------------------------------------- mosque_network
-- The hotspot's name and password, owner-only. A table of its own (not a column of
-- mosque_settings) so that nothing a member may read, and no audit_log diff, can ever carry the
-- password; its audit trigger (below) records changes with the password redacted. Shape: {"ssid"?: text, "password"?: text|null}.
-- Only the service role (the device API) reads it into the hub's answer; the snapshot never does.
create table public.mosque_network (
  mosque_id  uuid primary key references public.mosques (id) on delete cascade,
  network    jsonb not null default '{}'
             check (jsonb_typeof(network) = 'object'
                    and (not network ? 'ssid' or (jsonb_typeof(network -> 'ssid') = 'string'
                         and octet_length(network ->> 'ssid') between 1 and 32
                         and network ->> 'ssid' !~ '[\u0001-\u001f\u007f-\u009f]'))
                    and (not network ? 'password' or jsonb_typeof(network -> 'password') = 'null'
                         or (jsonb_typeof(network -> 'password') = 'string'
                             and network ->> 'password' ~ '^[!-~][ -~]{6,61}[!-~]$'))),
  updated_at timestamptz not null default now()
);

alter table public.mosque_network enable row level security;
create policy mosque_network_all on public.mosque_network for all to authenticated
  using (public.is_owner(mosque_id) or (select public.is_platform_admin()))
  with check (public.is_owner(mosque_id) or (select public.is_platform_admin()));

grant select, insert, update, delete on public.mosque_network to authenticated;
grant all on public.mosque_network to service_role;

create trigger mosque_network_touch before update on public.mosque_network
  for each row execute function public.touch_updated_at();

-- Audit with the password redacted: the diff holds {ssid: {old,new}} when the name changed and
-- password: "set" | "changed" | "cleared" when the password changed. The value is never written.
create function public.audit_network_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  o jsonb := case when tg_op in ('UPDATE', 'DELETE') then old.network else '{}'::jsonb end;
  n jsonb := case when tg_op in ('INSERT', 'UPDATE') then new.network else '{}'::jsonb end;
  o_pw text := o ->> 'password';
  n_pw text := n ->> 'password';
  diff jsonb := '{}'::jsonb;
begin
  if (o ->> 'ssid') is distinct from (n ->> 'ssid') then
    diff := diff || jsonb_build_object('ssid', jsonb_build_object('old', o -> 'ssid', 'new', n -> 'ssid'));
  end if;
  if o_pw is distinct from n_pw then
    diff := diff || jsonb_build_object('password',
      case when n_pw is null then 'cleared' when o_pw is null then 'set' else 'changed' end);
  end if;
  if diff = '{}'::jsonb then
    return null;
  end if;
  insert into public.audit_log (mosque_id, table_name, row_id, action, actor, diff)
  values (coalesce(new.mosque_id, old.mosque_id), 'mosque_network', coalesce(new.mosque_id, old.mosque_id)::text, tg_op, auth.uid(), diff);
  return null;
end
$$;
revoke execute on function public.audit_network_change() from public, anon, authenticated;

create trigger audit_network_change after insert or update or delete on public.mosque_network
  for each row execute function public.audit_network_change();
