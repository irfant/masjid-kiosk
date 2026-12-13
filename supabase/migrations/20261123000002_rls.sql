-- Row-level security: the boundary between mosques.
--   member  = any role in mosque_members for that mosque (owner or editor)
--   owner   = role 'owner' for that mosque
--   admin   = row in platform_admins (sees and changes everything)
-- Every policy applies to `authenticated` only; anon has no grants (20261123000001_core.sql).
-- The service role bypasses RLS and is used only by server-only code.

alter table public.platform_admins       enable row level security;
alter table public.themes                enable row level security;
alter table public.mosques               enable row level security;
alter table public.mosque_members        enable row level security;
alter table public.mosque_settings       enable row level security;
alter table public.screens               enable row level security;
alter table public.devices               enable row level security;
alter table public.pairings              enable row level security; -- no policies: service role only
alter table public.sermons               enable row level security;
alter table public.classes               enable row level security;
alter table public.events                enable row level security;
alter table public.announcements         enable row level security;
alter table public.quotes                enable row level security;
alter table public.news                  enable row level security;
alter table public.media                 enable row level security;
alter table public.hidden_platform_items enable row level security;
alter table public.content_versions      enable row level security;
alter table public.audit_log             enable row level security;

-- ------------------------------------------------------------- platform_admins
-- Users can see whether they themselves are admins; admins see the list. Writes: SQL/service only.
create policy platform_admins_select on public.platform_admins for select to authenticated
  using (user_id = (select auth.uid()) or (select public.is_platform_admin()));

-- ---------------------------------------------------------------------- themes
create policy themes_select on public.themes for select to authenticated
  using (true);
create policy themes_insert on public.themes for insert to authenticated
  with check ((select public.is_platform_admin()));
create policy themes_update on public.themes for update to authenticated
  using ((select public.is_platform_admin())) with check ((select public.is_platform_admin()));
create policy themes_delete on public.themes for delete to authenticated
  using ((select public.is_platform_admin()));

-- --------------------------------------------------------------------- mosques
-- Members read their mosque; owners edit its profile; only admins create or delete mosques.
create policy mosques_select on public.mosques for select to authenticated
  using (public.is_member(id) or (select public.is_platform_admin()));
create policy mosques_insert on public.mosques for insert to authenticated
  with check ((select public.is_platform_admin()));
create policy mosques_update on public.mosques for update to authenticated
  using (public.is_owner(id) or (select public.is_platform_admin()))
  with check (public.is_owner(id) or (select public.is_platform_admin()));
create policy mosques_delete on public.mosques for delete to authenticated
  using ((select public.is_platform_admin()));

-- -------------------------------------------------------------- mosque_members
-- Members see their team; only owners (or admins) add, change or remove members.
create policy mosque_members_select on public.mosque_members for select to authenticated
  using (public.is_member(mosque_id) or (select public.is_platform_admin()));
create policy mosque_members_insert on public.mosque_members for insert to authenticated
  with check (public.is_owner(mosque_id) or (select public.is_platform_admin()));
create policy mosque_members_update on public.mosque_members for update to authenticated
  using (public.is_owner(mosque_id) or (select public.is_platform_admin()))
  with check (public.is_owner(mosque_id) or (select public.is_platform_admin()));
create policy mosque_members_delete on public.mosque_members for delete to authenticated
  using (public.is_owner(mosque_id) or (select public.is_platform_admin()));

-- ------------------------------------------------------------- mosque_settings
-- Prayer, iqamah, Jumu'ah and quiet settings: any member.
create policy mosque_settings_select on public.mosque_settings for select to authenticated
  using (public.is_member(mosque_id) or (select public.is_platform_admin()));
create policy mosque_settings_insert on public.mosque_settings for insert to authenticated
  with check (public.is_member(mosque_id) or (select public.is_platform_admin()));
create policy mosque_settings_update on public.mosque_settings for update to authenticated
  using (public.is_member(mosque_id) or (select public.is_platform_admin()))
  with check (public.is_member(mosque_id) or (select public.is_platform_admin()));

-- --------------------------------------------------------------------- screens
-- Members see screens; owners manage them.
create policy screens_select on public.screens for select to authenticated
  using (public.is_member(mosque_id) or (select public.is_platform_admin()));
create policy screens_insert on public.screens for insert to authenticated
  with check (public.is_owner(mosque_id) or (select public.is_platform_admin()));
create policy screens_update on public.screens for update to authenticated
  using (public.is_owner(mosque_id) or (select public.is_platform_admin()))
  with check (public.is_owner(mosque_id) or (select public.is_platform_admin()));
create policy screens_delete on public.screens for delete to authenticated
  using (public.is_owner(mosque_id) or (select public.is_platform_admin()));

-- --------------------------------------------------------------------- devices
-- Members see their paired devices (never token_hash: column grant); owners rename or
-- move them between their screens. Unpaired devices (mosque_id null) are invisible.
create policy devices_select on public.devices for select to authenticated
  using ((mosque_id is not null and public.is_member(mosque_id)) or (select public.is_platform_admin()));
create policy devices_update on public.devices for update to authenticated
  using ((mosque_id is not null and public.is_owner(mosque_id)) or (select public.is_platform_admin()))
  with check ((mosque_id is not null and public.is_owner(mosque_id)) or (select public.is_platform_admin()));

-- ------------------------------------------- mosque content: any member, full CRUD
create policy sermons_all on public.sermons for all to authenticated
  using (public.is_member(mosque_id) or (select public.is_platform_admin()))
  with check (public.is_member(mosque_id) or (select public.is_platform_admin()));
create policy classes_all on public.classes for all to authenticated
  using (public.is_member(mosque_id) or (select public.is_platform_admin()))
  with check (public.is_member(mosque_id) or (select public.is_platform_admin()));
create policy events_all on public.events for all to authenticated
  using (public.is_member(mosque_id) or (select public.is_platform_admin()))
  with check (public.is_member(mosque_id) or (select public.is_platform_admin()));
create policy announcements_all on public.announcements for all to authenticated
  using (public.is_member(mosque_id) or (select public.is_platform_admin()))
  with check (public.is_member(mosque_id) or (select public.is_platform_admin()));
create policy hidden_platform_items_all on public.hidden_platform_items for all to authenticated
  using (public.is_member(mosque_id) or (select public.is_platform_admin()))
  with check (public.is_member(mosque_id) or (select public.is_platform_admin()));

-- --------------------------- quotes and media: mosque-owned or platform (mosque_id null)
-- Everyone signed in reads platform rows; members write their mosque's rows; only
-- admins write platform rows (a member can never move a row to or from the platform).
create policy quotes_select on public.quotes for select to authenticated
  using (mosque_id is null or public.is_member(mosque_id) or (select public.is_platform_admin()));
create policy quotes_insert on public.quotes for insert to authenticated
  with check ((mosque_id is not null and public.is_member(mosque_id)) or (select public.is_platform_admin()));
create policy quotes_update on public.quotes for update to authenticated
  using ((mosque_id is not null and public.is_member(mosque_id)) or (select public.is_platform_admin()))
  with check ((mosque_id is not null and public.is_member(mosque_id)) or (select public.is_platform_admin()));
create policy quotes_delete on public.quotes for delete to authenticated
  using ((mosque_id is not null and public.is_member(mosque_id)) or (select public.is_platform_admin()));

create policy media_select on public.media for select to authenticated
  using (mosque_id is null or public.is_member(mosque_id) or (select public.is_platform_admin()));
create policy media_insert on public.media for insert to authenticated
  with check ((mosque_id is not null and public.is_member(mosque_id)) or (select public.is_platform_admin()));
create policy media_update on public.media for update to authenticated
  using ((mosque_id is not null and public.is_member(mosque_id)) or (select public.is_platform_admin()))
  with check ((mosque_id is not null and public.is_member(mosque_id)) or (select public.is_platform_admin()));
create policy media_delete on public.media for delete to authenticated
  using ((mosque_id is not null and public.is_member(mosque_id)) or (select public.is_platform_admin()));

-- ------------------------------------------------------------ news (platform only)
create policy news_select on public.news for select to authenticated
  using (true);
create policy news_insert on public.news for insert to authenticated
  with check ((select public.is_platform_admin()));
create policy news_update on public.news for update to authenticated
  using ((select public.is_platform_admin())) with check ((select public.is_platform_admin()));
create policy news_delete on public.news for delete to authenticated
  using ((select public.is_platform_admin()));

-- --------------------------------------------- publish state and audit: read-only
create policy content_versions_select on public.content_versions for select to authenticated
  using (public.is_member(mosque_id) or (select public.is_platform_admin()));
create policy audit_log_select on public.audit_log for select to authenticated
  using ((mosque_id is not null and public.is_member(mosque_id)) or (select public.is_platform_admin()));
