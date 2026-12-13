-- Device token hashes, pairings and publish state are not readable from the dashboard's
-- user session beyond what each role needs (service role only for secrets).
begin;
create extension if not exists pgtap with schema extensions;
select plan(19);

insert into auth.users (instance_id, id, aud, role, email) values
  ('00000000-0000-0000-0000-000000000000', 'a1a1a1a1-0000-4000-8000-000000000001', 'authenticated', 'authenticated', 'owner-a@dev.test'),
  ('00000000-0000-0000-0000-000000000000', 'b1b1b1b1-0000-4000-8000-000000000001', 'authenticated', 'authenticated', 'owner-b@dev.test'),
  ('00000000-0000-0000-0000-000000000000', 'adadadad-0000-4000-8000-000000000001', 'authenticated', 'authenticated', 'admin@dev.test');
insert into public.platform_admins (user_id) values ('adadadad-0000-4000-8000-000000000001');
insert into public.themes (id, data) values ('dev-test-theme', '{}') on conflict (id) do nothing;
insert into public.mosques (id, name, place, lat, lng, timezone, theme_id) values
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'Masjid A', 'Jakarta', -6.2, 106.8, 'Asia/Jakarta', 'dev-test-theme'),
  ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', 'Masjid B', 'Makassar', -5.1, 119.4, 'Asia/Makassar', 'dev-test-theme');
insert into public.mosque_members (mosque_id, user_id, role) values
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'a1a1a1a1-0000-4000-8000-000000000001', 'owner'),
  ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', 'b1b1b1b1-0000-4000-8000-000000000001', 'owner');
insert into public.devices (id, mosque_id, role, name, token_hash) values
  ('a4000000-0000-4000-8000-000000000001', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'hub', 'Hub A', repeat('a', 64)),
  ('c4000000-0000-4000-8000-000000000001', null, 'hub', 'Unpaired hub', null);
insert into public.pairings (code, device_id, secret_hash, expires_at) values
  ('ABC234', 'c4000000-0000-4000-8000-000000000001', repeat('c', 64), now() + interval '15 minutes');
insert into public.content_versions (mosque_id, version, last_error) values
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 3, 'Jam iqamah Isya tidak valid')
  on conflict (mosque_id) do update set version = excluded.version, last_error = excluded.last_error;

-- ----------------------------------------------------------- owner of A
set local role authenticated;
set local request.jwt.claims to '{"sub":"a1a1a1a1-0000-4000-8000-000000000001","role":"authenticated"}';

select throws_ok($$select token_hash from public.devices$$, '42501', null, 'token_hash is not selectable by authenticated');
select throws_ok($$select * from public.devices$$, '42501', null, 'select * on devices is denied (it includes token_hash)');
select lives_ok($$select id, mosque_id, role, screen_id, name, paired_at, last_heartbeat_at, last_version, software_version, health, revoked_at from public.devices$$, 'every other device column is selectable');
select is((select name from public.devices where id = 'a4000000-0000-4000-8000-000000000001'), 'Hub A', 'owner A sees its device');
select is((select count(*)::int from public.devices where mosque_id is null), 0, 'unpaired devices are invisible');
select throws_ok($$update public.devices set token_hash = repeat('f', 64) where id = 'a4000000-0000-4000-8000-000000000001'$$, '42501', null, 'token_hash cannot be written');
select throws_ok($$update public.devices set revoked_at = null where id = 'a4000000-0000-4000-8000-000000000001'$$, '42501', null, 'revoked_at cannot be cleared from the dashboard session');
select throws_ok($$insert into public.devices (mosque_id, role, name) values ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'hub', 'x')$$, '42501', null, 'devices cannot be inserted');
select lives_ok($$update public.devices set name = 'Hub aula' where id = 'a4000000-0000-4000-8000-000000000001'$$, 'owner can rename its device');

select throws_ok($$select * from public.pairings$$, '42501', null, 'pairings are denied to authenticated');
select throws_ok($$update public.pairings set claimed_mosque_id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'$$, '42501', null, 'pairings cannot be claimed from the dashboard session');

select is((select last_error from public.content_versions where mosque_id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'), 'Jam iqamah Isya tidak valid', 'member reads its own last_error');
select throws_ok($$update public.content_versions set version = 99 where mosque_id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'$$, '42501', null, 'members cannot bump the version');

-- ----------------------------------------------------------- owner of B
set local request.jwt.claims to '{"sub":"b1b1b1b1-0000-4000-8000-000000000001","role":"authenticated"}';
select is((select count(*)::int from public.content_versions where mosque_id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'), 0, 'owner B cannot read A''s publish state');
update public.devices set name = 'HACK' where id = 'a4000000-0000-4000-8000-000000000001';

-- ------------------------------------------------------- platform admin
set local request.jwt.claims to '{"sub":"adadadad-0000-4000-8000-000000000001","role":"authenticated"}';
select throws_ok($$select token_hash from public.devices$$, '42501', null, 'not even a platform admin can read token_hash');
select throws_ok($$select code from public.pairings$$, '42501', null, 'not even a platform admin can read pairings');

-- ---------------------------------------------------------------- anon
set local role anon;
set local request.jwt.claims to '{"role":"anon"}';
select throws_ok($$select code from public.pairings$$, '42501', null, 'anon cannot read pairings');

reset role;
select is((select name from public.devices where id = 'a4000000-0000-4000-8000-000000000001'), 'Hub aula', 'owner B could not rename A''s device');
select is((select token_hash from public.devices where id = 'a4000000-0000-4000-8000-000000000001'), repeat('a', 64), 'token_hash unchanged');

select * from finish();
rollback;
