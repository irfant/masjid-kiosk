-- One row per file per owner; reorder_media is atomic, scoped by RLS, and keeps unlisted media after.
begin;
create extension if not exists pgtap with schema extensions;
select plan(12);

insert into auth.users (instance_id, id, aud, role, email) values
  ('00000000-0000-0000-0000-000000000000', 'a1a1a1a1-0000-4000-8000-0000000000e1', 'authenticated', 'authenticated', 'editor-a@media.test'),
  ('00000000-0000-0000-0000-000000000000', 'b1b1b1b1-0000-4000-8000-0000000000e1', 'authenticated', 'authenticated', 'owner-b@media.test');
insert into public.themes (id, data) values ('media-test-theme', '{}') on conflict (id) do nothing;
insert into public.mosques (id, name, place, lat, lng, timezone, theme_id) values
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'Masjid A', 'Jakarta', -6.2, 106.8, 'Asia/Jakarta', 'media-test-theme'),
  ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', 'Masjid B', 'Makassar', -5.1, 119.4, 'Asia/Makassar', 'media-test-theme');
insert into public.mosque_members (mosque_id, user_id, role) values
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'a1a1a1a1-0000-4000-8000-0000000000e1', 'editor'),
  ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', 'b1b1b1b1-0000-4000-8000-0000000000e1', 'owner');
insert into public.media (id, mosque_id, kind, sha256, ext, bytes, name, sort) values
  ('e4000000-0000-4000-8000-000000000001', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'image', repeat('1', 64), 'jpg', 10, 'a1', 0),
  ('e4000000-0000-4000-8000-000000000002', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'image', repeat('2', 64), 'jpg', 10, 'a2', 1),
  ('e4000000-0000-4000-8000-000000000003', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'image', repeat('3', 64), 'jpg', 10, 'a3', 2),
  ('e4000000-0000-4000-8000-0000000000b1', 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', 'image', repeat('1', 64), 'jpg', 10, 'b1', 0),
  ('e4000000-0000-4000-8000-0000000000b2', 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', 'image', repeat('2', 64), 'jpg', 10, 'b2', 1);

-- the same file may belong to two mosques, but only once to one owner
select throws_ok($$insert into public.media (mosque_id, kind, sha256, ext, bytes, name) values ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'image', repeat('1', 64), 'jpg', 10, 'dup')$$, '23505', null, 'a mosque cannot hold the same file twice');
select throws_ok($$insert into public.media (mosque_id, kind, sha256, ext, bytes, name) values (null, 'image', repeat('7', 64), 'jpg', 10, 'p1'), (null, 'image', repeat('7', 64), 'jpg', 10, 'p2')$$, '23505', null, 'nor can the platform (null owner)');

set local role authenticated;
set local request.jwt.claims to '{"sub":"a1a1a1a1-0000-4000-8000-0000000000e1","role":"authenticated"}';

select is(public.reorder_media('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', array['e4000000-0000-4000-8000-000000000003','e4000000-0000-4000-8000-000000000001']::uuid[]), 2, 'reorder reports the listed rows found');
select results_eq(
  $$select name from public.media where mosque_id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa' order by sort$$,
  $$values ('a3'), ('a1'), ('a2')$$,
  'listed ids first in the given order, unlisted after');
select results_eq(
  $$select array_agg(sort order by sort) from public.media where mosque_id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'$$,
  $$values (array[0,1,2])$$,
  'sort is gapless from 0');

-- a mix of known and unknown ids changes nothing
select is(public.reorder_media('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', array['e4000000-0000-4000-8000-000000000001','e4000000-0000-4000-8000-0000000000b1','e4000000-0000-4000-8000-000000000003']::uuid[]), 2, 'mixed ids: only 2 of 3 found');
select results_eq(
  $$select name from public.media where mosque_id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa' order by sort$$,
  $$values ('a3'), ('a1'), ('a2')$$,
  'mixed ids leave A order unchanged');

-- another mosque's rows: nothing found, nothing changed
select is(public.reorder_media('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', array['e4000000-0000-4000-8000-0000000000b2','e4000000-0000-4000-8000-0000000000b1']::uuid[]), 0, 'editor A reorders nothing in B');
select is((select count(*)::int from public.media where mosque_id = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'), 0, 'B media is invisible to A');
-- ids of B listed for A's mosque match nothing in A
select is(public.reorder_media('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', array['e4000000-0000-4000-8000-0000000000b1']::uuid[]), 0, 'a foreign id listed for A is not found');

reset role;
select results_eq(
  $$select name from public.media where mosque_id = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb' order by sort$$,
  $$values ('b1'), ('b2')$$,
  'B order is unchanged');

set local role anon;
select throws_ok($$select public.reorder_media('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', array[]::uuid[])$$, '42501', null, 'anon cannot call reorder_media');

select * from finish();
rollback;
