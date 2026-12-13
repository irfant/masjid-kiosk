-- Recordings, phone video variants and the owner-only hotspot settings.
begin;
create extension if not exists pgtap with schema extensions;
select plan(32);

insert into auth.users (instance_id, id, aud, role, email) values
  ('00000000-0000-0000-0000-000000000000', 'a1a1a1a1-0000-4000-8000-0000000000f1', 'authenticated', 'authenticated', 'editor-a@phone.test'),
  ('00000000-0000-0000-0000-000000000000', 'a2a2a2a2-0000-4000-8000-0000000000f1', 'authenticated', 'authenticated', 'owner-a@phone.test'),
  ('00000000-0000-0000-0000-000000000000', 'b1b1b1b1-0000-4000-8000-0000000000f1', 'authenticated', 'authenticated', 'owner-b@phone.test');
insert into public.themes (id, data) values ('phone-test-theme', '{}') on conflict (id) do nothing;
insert into public.mosques (id, name, place, lat, lng, timezone, theme_id) values
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'Masjid A', 'Jakarta', -6.2, 106.8, 'Asia/Jakarta', 'phone-test-theme'),
  ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', 'Masjid B', 'Makassar', -5.1, 119.4, 'Asia/Makassar', 'phone-test-theme');
insert into public.mosque_members (mosque_id, user_id, role) values
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'a1a1a1a1-0000-4000-8000-0000000000f1', 'editor'),
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'a2a2a2a2-0000-4000-8000-0000000000f1', 'owner'),
  ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', 'b1b1b1b1-0000-4000-8000-0000000000f1', 'owner');
insert into public.media (id, mosque_id, kind, sha256, ext, bytes, name, in_rotation) values
  ('e5000000-0000-4000-8000-000000000001', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'audio', repeat('1', 64), 'mp3', 10, 'kajian', false),
  ('e5000000-0000-4000-8000-000000000002', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'video', repeat('2', 64), 'mp4', 10, 'video a', true),
  ('e5000000-0000-4000-8000-0000000000b1', 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', 'audio', repeat('1', 64), 'mp3', 10, 'kajian b', false),
  ('e5000000-0000-4000-8000-0000000000b2', 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', 'video', repeat('2', 64), 'mp4', 10, 'video b', true),
  ('e5000000-0000-4000-8000-0000000000c1', null, 'video', repeat('3', 64), 'mp4', 10, 'platform video', true),
  ('e5000000-0000-4000-8000-000000000004', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'video', repeat('9', 64), 'mp4', 10, 'video a2', true),
  ('e5000000-0000-4000-8000-0000000000c2', null, 'image', repeat('4', 64), 'jpg', 10, 'platform image', true);
insert into public.audio_items (id, mosque_id, media_id, kind, title_id) values
  ('e6000000-0000-4000-8000-000000000001', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'e5000000-0000-4000-8000-000000000001', 'class', 'Kajian A');
insert into public.mosque_network (mosque_id, network) values
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', '{"ssid":"Masjid A","password":"rahasia-wifi-123"}');

-- ---------------------------------------------------- another mosque
set local role authenticated;
set local request.jwt.claims to '{"sub":"b1b1b1b1-0000-4000-8000-0000000000f1","role":"authenticated"}';
select is((select count(*)::int from public.audio_items), 0, 'another mosque cannot read audio_items');
select throws_ok($$insert into public.audio_items (mosque_id, media_id, kind, title_id) values ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'e5000000-0000-4000-8000-0000000000b1', 'class', 'x')$$, '42501', null, 'another mosque cannot write audio_items');
select is((select count(*)::int from public.mosque_network where mosque_id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'), 0, 'another mosque cannot read A''s network settings');
-- a mosque cannot point its recording at another mosque's file
select throws_ok($$insert into public.audio_items (mosque_id, media_id, kind, title_id) values ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', 'e5000000-0000-4000-8000-000000000001', 'class', 'x')$$, '23514', null, 'an audio item cannot use another mosque''s file');

-- ---------------------------------------------------- editor of A
set local request.jwt.claims to '{"sub":"a1a1a1a1-0000-4000-8000-0000000000f1","role":"authenticated"}';
select is((select count(*)::int from public.audio_items), 1, 'an editor reads and manages the mosque''s audio_items');
select is((select count(*)::int from public.mosque_network), 0, 'editor cannot read mosque_network (the hotspot password)');
select throws_ok($$insert into public.mosque_network (mosque_id, network) values ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', '{}')$$, '42501', null, 'editor cannot write mosque_network either');
select is((select count(*)::int from public.mosque_settings where mosque_id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'), 1, 'editor still reads mosque_settings');

-- ---------------------------------------------------- owner of A
set local request.jwt.claims to '{"sub":"a2a2a2a2-0000-4000-8000-0000000000f1","role":"authenticated"}';
select is((select network ->> 'ssid' from public.mosque_network), 'Masjid A', 'an owner reads the network settings');
select throws_ok($$update public.mosque_network set network = '{"password":"short"}'$$, '23514', null, 'a password outside 8-63 characters is refused');
select throws_ok($$update public.mosque_network set network = '{"password":" leading-space1"}'$$, '23514', null, 'a password with a leading space is refused');
select throws_ok($$update public.mosque_network set network = '{"password":"trailing-space1 "}'$$, '23514', null, 'a password with a trailing space is refused');
select throws_ok($$update public.mosque_network set network = jsonb_build_object('password', repeat('x', 64))$$, '23514', null, 'a 64-character password is refused');
select throws_ok($$update public.mosque_network set network = '{"password":"pässword123"}'$$, '23514', null, 'a password with non-ASCII characters is refused');
select throws_ok($$update public.mosque_network set network = jsonb_build_object('ssid', 'bell' || chr(7))$$, '23514', null, 'an SSID with a C0 control character is refused');
select throws_ok($$update public.mosque_network set network = jsonb_build_object('ssid', 'c1' || chr(133) || 'x')$$, '23514', null, 'an SSID with a C1 control character (U+0085) is refused');
update public.mosque_network set network = '{"ssid":"Jamaah Baru","password":"sandi-baru-9999"}';
select is((select count(*)::int from public.audit_log where table_name = 'mosque_network' and actor = 'a2a2a2a2-0000-4000-8000-0000000000f1'), 1, 'the owner''s network change is audited with the actor');
select is((select diff from public.audit_log where table_name = 'mosque_network' and actor is not null),
  '{"ssid":{"old":"Masjid A","new":"Jamaah Baru"},"password":"changed"}'::jsonb, 'the audit diff names the SSID change and only says the password changed');
update public.mosque_network set network = '{"ssid":"Jamaah Baru","password":"ka\"ta\\ban 12"}';
select is((select network ->> 'password' from public.mosque_network), 'ka"ta\ban 12', 'quotes, backslashes and inner spaces are allowed in a password');
select lives_ok($$update public.mosque_network set network = jsonb_build_object('ssid', 'Masjid ' || chr(8211) || ' Nur')$$, 'an SSID with an en dash is accepted');

-- variants and audio: constraints hold for everyone (checked as the owner, RLS passes)
select throws_ok($$insert into public.media (mosque_id, kind, sha256, ext, bytes, name, in_rotation, variant_of) values ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'video', repeat('5', 64), 'mp4', 5, 'v', false, 'e5000000-0000-4000-8000-0000000000b2')$$, '23514', null, 'variant must be same owner and video: another mosque''s original is refused');
select throws_ok($$insert into public.media (mosque_id, kind, sha256, ext, bytes, name, in_rotation, variant_of) values ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'video', repeat('6', 64), 'mp4', 5, 'v', false, 'e5000000-0000-4000-8000-000000000001')$$, '23514', null, 'variant must be same owner and video: an audio original is refused');
select lives_ok($$insert into public.media (mosque_id, kind, sha256, ext, bytes, name, in_rotation, variant_of) values ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'video', repeat('7', 64), 'mp4', 5, 'phone', false, 'e5000000-0000-4000-8000-000000000002')$$, 'a same-owner video variant is accepted');
select throws_ok($$insert into public.media (mosque_id, kind, sha256, ext, bytes, name, variant_of) values ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'audio', repeat('a', 64), 'mp3', 5, 'a', 'e5000000-0000-4000-8000-000000000002')$$, '23514', null, 'an audio row cannot be a variant');
select throws_ok($$insert into public.media (mosque_id, kind, sha256, ext, bytes, name, variant_of) values ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'video', repeat('b', 64), 'mp4', 5, 'v2', (select id from public.media where sha256 = repeat('7', 64) and mosque_id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'))$$, '23514', null, 'a variant of a variant is refused');
select throws_ok($$insert into public.media (mosque_id, kind, sha256, ext, bytes, name, variant_of) values ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'video', repeat('c', 64), 'mp4', 5, 'v3', 'e5000000-0000-4000-8000-000000000002')$$, '23505', null, 'a second variant of the same original is refused');
select throws_ok($$update public.media set variant_of = 'e5000000-0000-4000-8000-000000000004' where id = 'e5000000-0000-4000-8000-000000000002'$$, '23514', null, 'an original that has a variant cannot become a variant (no chains through an update)');
select throws_ok($$insert into public.media (mosque_id, kind, sha256, ext, bytes, name) values ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'audio', repeat('8', 64), 'jpg', 5, 'a')$$, '23514', null, 'audio media requires mp3 or m4a');
insert into public.media (id, mosque_id, kind, sha256, ext, bytes, name) values ('e5000000-0000-4000-8000-0000000000d1', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'audio', repeat('d', 64), 'm4a', 5, 'omits in_rotation');
select is((select in_rotation from public.media where id = 'e5000000-0000-4000-8000-0000000000d1'), false, 'audio inserted without in_rotation succeeds and is stored out of rotation');

-- the editor can read the audit row and sees no password
set local request.jwt.claims to '{"sub":"a1a1a1a1-0000-4000-8000-0000000000f1","role":"authenticated"}';
select ok((select count(*) from public.audit_log where table_name = 'mosque_network') >= 1
  and not exists (select 1 from public.audit_log where table_name = 'mosque_network' and diff::text ~ 'sandi|rahasia'), 'an editor reads the network audit row and it carries no password');

-- service role / SQL: the owner comparison itself raises, no RLS involved
reset role;
select throws_ok($$insert into public.media (mosque_id, kind, sha256, ext, bytes, name, variant_of) values ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'video', repeat('e', 64), 'mp4', 5, 'x', 'e5000000-0000-4000-8000-0000000000b2')$$, '23514', null, 'with RLS out of the way a variant of another owner''s video is still refused');
select is((select count(*)::int from public.audit_log where table_name = 'mosque_network' and diff::text ~ 'sandi|rahasia'), 0, 'the network password never reaches audit_log');

select * from finish();
rollback;
