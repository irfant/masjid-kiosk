-- One mosque must never read or change another mosque's data (Review Focus 1).
-- Self-contained: creates its own users, two mosques (A, B) and content in both,
-- then checks what each role can see and change. Everything is rolled back.
begin;
create extension if not exists pgtap with schema extensions;
select plan(78);

-- ---------------------------------------------------------------- fixtures
insert into auth.users (instance_id, id, aud, role, email) values
  ('00000000-0000-0000-0000-000000000000', 'a1a1a1a1-0000-4000-8000-000000000001', 'authenticated', 'authenticated', 'owner-a@rls.test'),
  ('00000000-0000-0000-0000-000000000000', 'a1a1a1a1-0000-4000-8000-000000000002', 'authenticated', 'authenticated', 'editor-a@rls.test'),
  ('00000000-0000-0000-0000-000000000000', 'b1b1b1b1-0000-4000-8000-000000000001', 'authenticated', 'authenticated', 'owner-b@rls.test'),
  ('00000000-0000-0000-0000-000000000000', 'adadadad-0000-4000-8000-000000000001', 'authenticated', 'authenticated', 'admin@rls.test'),
  ('00000000-0000-0000-0000-000000000000', 'c1c1c1c1-0000-4000-8000-000000000001', 'authenticated', 'authenticated', 'nobody@rls.test');

insert into public.themes (id, data) values ('rls-test-theme', '{}') on conflict (id) do nothing;
insert into public.platform_admins (user_id) values ('adadadad-0000-4000-8000-000000000001');

insert into public.mosques (id, name, place, lat, lng, timezone, theme_id) values
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'Masjid A', 'Jakarta', -6.2, 106.8, 'Asia/Jakarta', 'rls-test-theme'),
  ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', 'Masjid B', 'Makassar', -5.1, 119.4, 'Asia/Makassar', 'rls-test-theme');

insert into public.mosque_members (mosque_id, user_id, role) values
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'a1a1a1a1-0000-4000-8000-000000000001', 'owner'),
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'a1a1a1a1-0000-4000-8000-000000000002', 'editor'),
  ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', 'b1b1b1b1-0000-4000-8000-000000000001', 'owner');

insert into public.mosque_settings (mosque_id) values
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'), ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb')
  on conflict (mosque_id) do nothing;
insert into public.content_versions (mosque_id) values
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'), ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb')
  on conflict (mosque_id) do nothing;

insert into public.screens (id, mosque_id, key, name_id, name_en) values
  ('a2000000-0000-4000-8000-000000000001', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'main', 'Aula utama', 'Main hall'),
  ('b2000000-0000-4000-8000-000000000001', 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', 'main', 'Aula utama', 'Main hall');
insert into public.devices (mosque_id, role, screen_id, name, token_hash) values
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'hub', 'a2000000-0000-4000-8000-000000000001', 'Hub A', repeat('a', 64)),
  ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', 'hub', 'b2000000-0000-4000-8000-000000000001', 'Hub B', repeat('b', 64));
insert into public.sermons (mosque_id, date, title_id, title_en, khatib, imam) values
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', '2026-11-27', 'Khutbah A', 'Sermon A', 'Ust. A', 'Ust. A'),
  ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', '2026-11-27', 'Khutbah B', 'Sermon B', 'Ust. B', 'Ust. B');
insert into public.classes (mosque_id, day, slot_id, slot_en, title_id, title_en, teacher) values
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 1, 'Ba''da Maghrib', 'After Maghrib', 'Kajian A', 'Class A', 'Ust. A'),
  ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', 1, 'Ba''da Maghrib', 'After Maghrib', 'Kajian B', 'Class B', 'Ust. B');
insert into public.events (mosque_id, starts_at, title_id, title_en, place_id, place_en) values
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', '2026-12-06T08:00:00+07:00', 'Acara A', 'Event A', 'Aula', 'Hall'),
  ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', '2026-12-06T08:00:00+08:00', 'Acara B', 'Event B', 'Aula', 'Hall');
insert into public.announcements (mosque_id, text_id, text_en) values
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'Pengumuman A', 'Notice A'),
  ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', 'Pengumuman B', 'Notice B');
insert into public.quotes (mosque_id, kind, ar, text_id, text_en, ref_id, ref_en) values
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'verse', 'ا', 'Kutipan A', 'Quote A', 'QS A', 'A'),
  ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', 'verse', 'ب', 'Kutipan B', 'Quote B', 'QS B', 'B');
insert into public.media (id, mosque_id, kind, sha256, ext, bytes, name, credit, licence) values
  ('a3000000-0000-4000-8000-000000000001', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'image', repeat('1', 64), 'jpg', 1000, 'Foto A', 'A', 'CC BY 4.0'),
  ('b3000000-0000-4000-8000-000000000001', 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', 'image', repeat('2', 64), 'jpg', 1000, 'Foto B', 'B', 'CC BY 4.0');
insert into public.hidden_platform_items (mosque_id, item_type, item_id) values
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'news', 'f0000000-0000-4000-8000-000000000001'),
  ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', 'news', 'f0000000-0000-4000-8000-000000000001');

-- ------------------------------------------------------------ structure
select is(
  (select count(*)::int from pg_class c join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relkind in ('r', 'p') and not c.relrowsecurity),
  0, 'every public table has row-level security enabled');
select is(
  (select count(*)::int from pg_class c join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relkind in ('r', 'p')
      and (has_table_privilege('anon', c.oid, 'SELECT, INSERT, UPDATE, DELETE')
           or has_any_column_privilege('anon', c.oid, 'SELECT, INSERT, UPDATE'))),
  0, 'anon holds no privilege on any public table');

-- ------------------------------------------- A's editor reads nothing of B
set local role authenticated;
set local request.jwt.claims to '{"sub":"a1a1a1a1-0000-4000-8000-000000000002","role":"authenticated"}';

select is((select count(*)::int from public.mosques where id = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'), 0, 'editor A: mosque B invisible');
select is((select count(*)::int from public.mosque_settings where mosque_id = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'), 0, 'editor A: settings B invisible');
select is((select count(*)::int from public.mosque_members where mosque_id = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'), 0, 'editor A: members B invisible');
select is((select count(*)::int from public.screens where mosque_id = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'), 0, 'editor A: screens B invisible');
select is((select count(*)::int from public.devices where mosque_id = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'), 0, 'editor A: devices B invisible');
select is((select count(*)::int from public.sermons where mosque_id = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'), 0, 'editor A: sermons B invisible');
select is((select count(*)::int from public.classes where mosque_id = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'), 0, 'editor A: classes B invisible');
select is((select count(*)::int from public.events where mosque_id = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'), 0, 'editor A: events B invisible');
select is((select count(*)::int from public.announcements where mosque_id = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'), 0, 'editor A: announcements B invisible');
select is((select count(*)::int from public.quotes where mosque_id = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'), 0, 'editor A: quotes B invisible');
select is((select count(*)::int from public.media where mosque_id = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'), 0, 'editor A: media B invisible');
select is((select count(*)::int from public.hidden_platform_items where mosque_id = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'), 0, 'editor A: hidden items B invisible');
select is((select count(*)::int from public.content_versions where mosque_id = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'), 0, 'editor A: content version B invisible');
select is((select count(*)::int from public.audit_log where mosque_id = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'), 0, 'editor A: audit log B invisible');

-- ...while A's own rows are visible (so the zeros above are not vacuous)
select is((select count(*)::int from public.mosques where id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'), 1, 'editor A: mosque A visible');
select is((select count(*)::int from public.mosque_settings where mosque_id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'), 1, 'editor A: settings A visible');
select is((select count(*)::int from public.mosque_members where mosque_id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'), 2, 'editor A: members A visible');
select is((select count(*)::int from public.screens where mosque_id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'), 1, 'editor A: screens A visible');
select is((select count(*)::int from public.devices where mosque_id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'), 1, 'editor A: devices A visible');
select is((select count(*)::int from public.sermons where mosque_id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'), 1, 'editor A: sermons A visible');
select is((select count(*)::int from public.classes where mosque_id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'), 1, 'editor A: classes A visible');
select is((select count(*)::int from public.events where mosque_id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'), 1, 'editor A: events A visible');
select is((select count(*)::int from public.announcements where mosque_id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'), 1, 'editor A: announcements A visible');
select is((select count(*)::int from public.quotes where mosque_id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'), 1, 'editor A: quotes A visible');
select is((select count(*)::int from public.media where mosque_id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'), 1, 'editor A: media A visible');
select is((select count(*)::int from public.hidden_platform_items where mosque_id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'), 1, 'editor A: hidden items A visible');
select is((select count(*)::int from public.content_versions where mosque_id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'), 1, 'editor A: content version A visible');

-- ------------------------------------------- A's editor cannot write into B
select throws_ok($$insert into public.sermons (mosque_id, date, title_id) values ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', '2026-12-04', 'x')$$, '42501', null, 'editor A: insert sermon into B denied');
select throws_ok($$insert into public.classes (mosque_id, day, slot_id, title_id) values ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', 2, 'x', 'x')$$, '42501', null, 'editor A: insert class into B denied');
select throws_ok($$insert into public.events (mosque_id, starts_at, title_id) values ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', now(), 'x')$$, '42501', null, 'editor A: insert event into B denied');
select throws_ok($$insert into public.announcements (mosque_id, text_id) values ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', 'x')$$, '42501', null, 'editor A: insert announcement into B denied');
select throws_ok($$insert into public.quotes (mosque_id, kind, ar, text_id, ref_id) values ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', 'verse', 'x', 'x', 'x')$$, '42501', null, 'editor A: insert quote into B denied');
select throws_ok($$insert into public.media (mosque_id, kind, sha256, ext, bytes, name) values ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', 'image', repeat('3', 64), 'jpg', 1, 'x')$$, '42501', null, 'editor A: insert media into B denied');
select throws_ok($$insert into public.screens (mosque_id, key, name_id) values ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', 'x', 'x')$$, '42501', null, 'editor A: insert screen into B denied');
select throws_ok($$insert into public.hidden_platform_items (mosque_id, item_type, item_id) values ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', 'quote', gen_random_uuid())$$, '42501', null, 'editor A: insert hidden item into B denied');
select throws_ok($$insert into public.mosque_settings (mosque_id) values ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb')$$, '42501', null, 'editor A: insert settings for B denied');
select throws_ok($$update public.sermons set mosque_id = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb' where mosque_id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'$$, '42501', null, 'editor A: moving a sermon into B denied');

-- Updates and deletes aimed at B silently match nothing; checked below as postgres.
update public.sermons set title_id = 'HACK' where mosque_id = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
update public.announcements set text_id = 'HACK' where mosque_id = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
update public.mosque_settings set jumuah = '{"time":"13:00"}' where mosque_id = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
update public.devices set name = 'HACK' where mosque_id = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
delete from public.classes where mosque_id = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
delete from public.events where mosque_id = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
delete from public.media where mosque_id = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
delete from public.screens where mosque_id = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
delete from public.mosque_members where mosque_id = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
delete from public.mosques where id = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';

-- ------------------------------------------------- membership is owner-only
select throws_ok($$insert into public.mosque_members (mosque_id, user_id, role) values ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'c1c1c1c1-0000-4000-8000-000000000001', 'editor')$$, '42501', null, 'editor A: cannot add members to own mosque');
update public.mosque_members set role = 'owner' where user_id = 'a1a1a1a1-0000-4000-8000-000000000002';
update public.mosques set name = 'HACK' where id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
-- Screens and devices are owner-only, even in the editor's own mosque.
select throws_ok($$insert into public.screens (mosque_id, key, name_id) values ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'lobby', 'Lobi')$$, '42501', null, 'editor A: cannot add a screen to own mosque');
update public.screens set name_id = 'HACK' where mosque_id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
delete from public.screens where mosque_id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
update public.devices set name = 'HACK' where mosque_id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
-- Editors keep content rights in their own mosque.
select lives_ok($$insert into public.sermons (mosque_id, date, title_id) values ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', '2026-12-04', 'Khutbah baru')$$, 'editor A: insert sermon into A allowed');
select lives_ok($$update public.mosque_settings set jumuah = '{"time":"12:15"}' where mosque_id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'$$, 'editor A: update settings of A allowed');

reset role;
select is((select title_id from public.sermons where mosque_id = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'), 'Khutbah B', 'sermon B unchanged after editor A update');
select is((select text_id from public.announcements where mosque_id = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'), 'Pengumuman B', 'announcement B unchanged');
select is((select jumuah->>'time' from public.mosque_settings where mosque_id = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'), '12:00', 'settings B unchanged');
select is((select name from public.devices where mosque_id = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'), 'Hub B', 'device B unchanged');
select is((select count(*)::int from public.classes where mosque_id = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'), 1, 'class B survived editor A delete');
select is((select count(*)::int from public.events where mosque_id = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'), 1, 'event B survived');
select is((select count(*)::int from public.media where mosque_id = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'), 1, 'media B survived');
select is((select count(*)::int from public.screens where mosque_id = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'), 1, 'screen B survived');
select is((select count(*)::int from public.mosque_members where mosque_id = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'), 1, 'members B survived');
select is((select count(*)::int from public.mosques where id = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'), 1, 'mosque B survived');
select is((select role from public.mosque_members where user_id = 'a1a1a1a1-0000-4000-8000-000000000002'), 'editor', 'editor A could not promote itself to owner');
select is((select name from public.mosques where id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'), 'Masjid A', 'editor A could not rename the mosque (owner only)');
select is((select name_id from public.screens where id = 'a2000000-0000-4000-8000-000000000001'), 'Aula utama', 'editor A could not rename or delete its own screen (owner only)');
select is((select name from public.devices where mosque_id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'), 'Hub A', 'editor A could not rename its own device (owner only)');

-- -------------------------------------------------------------- owner of A
set local role authenticated;
set local request.jwt.claims to '{"sub":"a1a1a1a1-0000-4000-8000-000000000001","role":"authenticated"}';
select lives_ok($$insert into public.mosque_members (mosque_id, user_id, role) values ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'c1c1c1c1-0000-4000-8000-000000000001', 'editor')$$, 'owner A: can add a member to A');
select throws_ok($$insert into public.mosque_members (mosque_id, user_id, role) values ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', 'a1a1a1a1-0000-4000-8000-000000000001', 'owner')$$, '42501', null, 'owner A: cannot add itself to B');
select lives_ok($$update public.mosques set name = 'Masjid A Baru' where id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'$$, 'owner A: can edit the mosque profile');
select throws_ok($$update public.mosques set public_key = 'stolen' where id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'$$, '42501', null, 'owner A: cannot change public_key');
select throws_ok($$insert into public.mosques (name, place, lat, lng, timezone, theme_id) values ('Baru', 'x', 0, 0, 'Asia/Jakarta', 'rls-test-theme')$$, '42501', null, 'owner A: cannot create mosques');
select throws_ok($$insert into public.platform_admins (user_id) values ('a1a1a1a1-0000-4000-8000-000000000001')$$, '42501', null, 'owner A: cannot make itself platform admin');
update public.mosques set name = 'HACK' where id = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
select is((select count(*)::int from public.mosque_members where mosque_id = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'), 0, 'owner A: members B invisible');
select is(public.is_owner('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'), true, 'is_owner(A) true for owner A');
select is(public.is_member('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'), false, 'is_member(B) false for owner A');

-- ------------------------------------------- authenticated, no membership
set local request.jwt.claims to '{"sub":"b1b1b1b1-0000-4000-8000-000000000001","role":"authenticated"}';
select is((select count(*)::int from public.sermons where mosque_id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'), 0, 'owner B: sermons A invisible');
select is((select count(*)::int from public.devices where mosque_id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'), 0, 'owner B: devices A invisible');
select is((select name from public.mosques where id = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'), 'Masjid B', 'owner A could not rename mosque B');

-- ---------------------------------------------------------- platform admin
set local request.jwt.claims to '{"sub":"adadadad-0000-4000-8000-000000000001","role":"authenticated"}';
select is((select count(*)::int from public.mosques where id in ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb')), 2, 'admin: sees both mosques');
select is((select count(*)::int from public.sermons where mosque_id in ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb')), 3, 'admin: sees sermons of both mosques');
select is((select count(*)::int from public.devices where mosque_id in ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb')), 2, 'admin: sees devices of both mosques');
select is(public.is_platform_admin(), true, 'is_platform_admin() true for admin');

-- -------------------------------------------------------------------- anon
set local role anon;
set local request.jwt.claims to '{"role":"anon"}';
select throws_ok($$select count(*) from public.mosques$$, '42501', null, 'anon: mosques denied');
select throws_ok($$select count(*) from public.sermons$$, '42501', null, 'anon: sermons denied');
select throws_ok($$select count(*) from public.quotes$$, '42501', null, 'anon: quotes denied');
select throws_ok($$select count(*) from public.devices$$, '42501', null, 'anon: devices denied');
select throws_ok($$insert into public.sermons (mosque_id, date, title_id) values ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', '2026-12-04', 'x')$$, '42501', null, 'anon: insert denied');

select * from finish();
rollback;
