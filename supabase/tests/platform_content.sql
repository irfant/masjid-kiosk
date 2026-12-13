-- Platform content (quotes, news, media with mosque_id null, themes) is readable by every
-- signed-in user, writable only by platform admins; hidden_platform_items stay per mosque.
begin;
create extension if not exists pgtap with schema extensions;
select plan(24);

insert into auth.users (instance_id, id, aud, role, email) values
  ('00000000-0000-0000-0000-000000000000', 'a1a1a1a1-0000-4000-8000-000000000002', 'authenticated', 'authenticated', 'editor-a@plat.test'),
  ('00000000-0000-0000-0000-000000000000', 'b1b1b1b1-0000-4000-8000-000000000001', 'authenticated', 'authenticated', 'owner-b@plat.test'),
  ('00000000-0000-0000-0000-000000000000', 'adadadad-0000-4000-8000-000000000001', 'authenticated', 'authenticated', 'admin@plat.test');
insert into public.platform_admins (user_id) values ('adadadad-0000-4000-8000-000000000001');
insert into public.themes (id, data) values ('plat-test-theme', '{}') on conflict (id) do nothing;
insert into public.mosques (id, name, place, lat, lng, timezone, theme_id) values
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'Masjid A', 'Jakarta', -6.2, 106.8, 'Asia/Jakarta', 'plat-test-theme'),
  ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', 'Masjid B', 'Makassar', -5.1, 119.4, 'Asia/Makassar', 'plat-test-theme');
insert into public.mosque_members (mosque_id, user_id, role) values
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'a1a1a1a1-0000-4000-8000-000000000002', 'editor'),
  ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', 'b1b1b1b1-0000-4000-8000-000000000001', 'owner');
insert into public.quotes (id, mosque_id, kind, ar, text_id, text_en, ref_id, ref_en) values
  ('e1000000-0000-4000-8000-000000000001', null, 'hadith', 'خ', 'Kutipan platform', 'Platform quote', 'HR. Uji', 'Test'),
  ('e1000000-0000-4000-8000-00000000000a', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'verse', 'ا', 'Kutipan A', 'Quote A', 'QS. A', 'A');
insert into public.news (id, text_id, text_en) values
  ('e2000000-0000-4000-8000-000000000001', 'Berita platform', 'Platform news');
insert into public.media (id, mosque_id, kind, sha256, ext, bytes, name, credit, licence) values
  ('e3000000-0000-4000-8000-000000000001', null, 'image', repeat('9', 64), 'jpg', 1000, 'Masjid Istiqlal', 'P. Hughes', 'CC BY 4.0');

-- ----------------------------------------------------------- editor of A
set local role authenticated;
set local request.jwt.claims to '{"sub":"a1a1a1a1-0000-4000-8000-000000000002","role":"authenticated"}';
select is((select count(*)::int from public.quotes where id = 'e1000000-0000-4000-8000-000000000001'), 1, 'editor A reads platform quotes');
select is((select count(*)::int from public.news where id = 'e2000000-0000-4000-8000-000000000001'), 1, 'editor A reads platform news');
select is((select count(*)::int from public.media where id = 'e3000000-0000-4000-8000-000000000001'), 1, 'editor A reads platform media');
select is((select count(*)::int from public.themes where id = 'plat-test-theme'), 1, 'editor A reads themes');

select throws_ok($$insert into public.quotes (mosque_id, kind, ar, text_id, ref_id) values (null, 'verse', 'x', 'x', 'x')$$, '42501', null, 'editor cannot add a platform quote');
select throws_ok($$insert into public.news (text_id) values ('x')$$, '42501', null, 'editor cannot add news');
select throws_ok($$insert into public.media (mosque_id, kind, sha256, ext, bytes, name) values (null, 'image', repeat('8', 64), 'jpg', 1, 'x')$$, '42501', null, 'editor cannot add platform media');
select throws_ok($$insert into public.themes (id, data) values ('x', '{}')$$, '42501', null, 'editor cannot add themes');
select throws_ok($$update public.quotes set mosque_id = null where mosque_id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'$$, '42501', null, 'editor cannot turn a mosque quote into a platform quote');
update public.quotes set text_id = 'HACK' where id = 'e1000000-0000-4000-8000-000000000001';
update public.news set text_id = 'HACK' where id = 'e2000000-0000-4000-8000-000000000001';
update public.media set in_rotation = false where id = 'e3000000-0000-4000-8000-000000000001';
delete from public.quotes where id = 'e1000000-0000-4000-8000-000000000001';
delete from public.news where id = 'e2000000-0000-4000-8000-000000000001';
delete from public.media where id = 'e3000000-0000-4000-8000-000000000001';

-- hiding platform items is per mosque
select lives_ok($$insert into public.hidden_platform_items (mosque_id, item_type, item_id) values ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'quote', 'e1000000-0000-4000-8000-000000000001')$$, 'editor A hides a platform quote for A');
select throws_ok($$insert into public.hidden_platform_items (mosque_id, item_type, item_id) values ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', 'quote', 'e1000000-0000-4000-8000-000000000001')$$, '42501', null, 'editor A cannot hide items for B');
select throws_ok($$insert into public.hidden_platform_items (mosque_id, item_type, item_id) values ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'sermon', 'e1000000-0000-4000-8000-000000000001')$$, '23514', null, 'item_type is limited to quote, news, media');
select is((select count(*)::int from public.hidden_platform_items where mosque_id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'), 1, 'editor A sees A''s hidden item');

-- ------------------------------------------------------------ owner of B
set local request.jwt.claims to '{"sub":"b1b1b1b1-0000-4000-8000-000000000001","role":"authenticated"}';
select is((select count(*)::int from public.hidden_platform_items), 0, 'owner B does not see A''s hidden items');
select is((select count(*)::int from public.quotes where id = 'e1000000-0000-4000-8000-000000000001'), 1, 'owner B still reads the platform quote A hid');
delete from public.hidden_platform_items where mosque_id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';

-- -------------------------------------------------------- platform admin
set local request.jwt.claims to '{"sub":"adadadad-0000-4000-8000-000000000001","role":"authenticated"}';
select is((select text_id from public.quotes where id = 'e1000000-0000-4000-8000-000000000001'), 'Kutipan platform', 'platform quote unchanged by editor');
select is((select text_id from public.news where id = 'e2000000-0000-4000-8000-000000000001'), 'Berita platform', 'news unchanged by editor');
select is((select in_rotation from public.media where id = 'e3000000-0000-4000-8000-000000000001'), true, 'platform media unchanged by editor');
select is((select count(*)::int from public.hidden_platform_items where mosque_id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'), 1, 'owner B could not unhide A''s item');
select lives_ok($$insert into public.quotes (mosque_id, kind, ar, text_id, ref_id) values (null, 'verse', 'ق', 'Baru', 'QS. Uji')$$, 'admin adds a platform quote');
select lives_ok($$insert into public.news (text_id, text_en, publish_from, publish_until) values ('Berita baru', 'New', now(), now() + interval '7 days')$$, 'admin adds news');
select lives_ok($$update public.news set text_en = 'Platform news (edited)' where id = 'e2000000-0000-4000-8000-000000000001'$$, 'admin edits news');
select lives_ok($$delete from public.quotes where id = 'e1000000-0000-4000-8000-000000000001'$$, 'admin deletes a platform quote');
select is((select count(*)::int from public.quotes where id = 'e1000000-0000-4000-8000-000000000001'), 0, 'platform quote is gone');

select * from finish();
rollback;
