-- A mosque always keeps at least one owner (ruling P2-R3), whoever makes the change.
begin;
create extension if not exists pgtap with schema extensions;
select plan(12);

insert into auth.users (instance_id, id, aud, role, email) values
  ('00000000-0000-0000-0000-000000000000', 'a1a1a1a1-0000-4000-8000-000000000001', 'authenticated', 'authenticated', 'owner-a@owner.test'),
  ('00000000-0000-0000-0000-000000000000', 'a1a1a1a1-0000-4000-8000-000000000002', 'authenticated', 'authenticated', 'editor-a@owner.test'),
  ('00000000-0000-0000-0000-000000000000', 'a1a1a1a1-0000-4000-8000-000000000003', 'authenticated', 'authenticated', 'owner2-a@owner.test'),
  ('00000000-0000-0000-0000-000000000000', 'adadadad-0000-4000-8000-000000000001', 'authenticated', 'authenticated', 'admin@owner.test');
insert into public.platform_admins (user_id) values ('adadadad-0000-4000-8000-000000000001');
insert into public.mosques (id, name, place, lat, lng, timezone) values
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'Masjid A', 'Jakarta', -6.2, 106.8, 'Asia/Jakarta');
insert into public.mosque_members (mosque_id, user_id, role) values
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'a1a1a1a1-0000-4000-8000-000000000001', 'owner'),
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'a1a1a1a1-0000-4000-8000-000000000002', 'editor');

-- ------------------------------------------------- sole owner of A
set local role authenticated;
set local request.jwt.claims to '{"sub":"a1a1a1a1-0000-4000-8000-000000000001","role":"authenticated"}';
select throws_ok($$delete from public.mosque_members where user_id = 'a1a1a1a1-0000-4000-8000-000000000001'$$,
  '23514', 'a mosque must keep at least one owner', 'the last owner cannot remove itself');
select throws_ok($$update public.mosque_members set role = 'editor' where user_id = 'a1a1a1a1-0000-4000-8000-000000000001'$$,
  '23514', 'a mosque must keep at least one owner', 'the last owner cannot demote itself');
select lives_ok($$update public.mosque_members set role = 'owner' where user_id = 'a1a1a1a1-0000-4000-8000-000000000001'$$,
  'an owner -> owner update is allowed');
select lives_ok($$delete from public.mosque_members where user_id = 'a1a1a1a1-0000-4000-8000-000000000002'$$,
  'removing an editor is unaffected');

-- ------------------------------------------------- platform admin
set local request.jwt.claims to '{"sub":"adadadad-0000-4000-8000-000000000001","role":"authenticated"}';
select throws_ok($$delete from public.mosque_members where mosque_id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'$$,
  '23514', 'a mosque must keep at least one owner', 'not even a platform admin can remove the last owner');

-- ------------------------------------------------- two owners
set local request.jwt.claims to '{"sub":"a1a1a1a1-0000-4000-8000-000000000001","role":"authenticated"}';
select lives_ok($$insert into public.mosque_members (mosque_id, user_id, role) values ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'a1a1a1a1-0000-4000-8000-000000000003', 'owner')$$,
  'owner adds a second owner');
select lives_ok($$update public.mosque_members set role = 'editor' where user_id = 'a1a1a1a1-0000-4000-8000-000000000003'$$,
  'one of two owners can be demoted');
select lives_ok($$update public.mosque_members set role = 'owner' where user_id = 'a1a1a1a1-0000-4000-8000-000000000003'$$,
  'and promoted again');
select lives_ok($$delete from public.mosque_members where user_id = 'a1a1a1a1-0000-4000-8000-000000000001'$$,
  'one of two owners can remove itself');

reset role;
select is(
  (select array_agg(user_id::text) from public.mosque_members where mosque_id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa' and role = 'owner'),
  array['a1a1a1a1-0000-4000-8000-000000000003'], 'exactly the remaining owner is left');

-- ------------------------------------------------- deleting the mosque still cascades
select lives_ok($$delete from public.mosques where id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'$$,
  'deleting the mosque is not blocked by its last owner');
select is((select count(*)::int from public.mosque_members where mosque_id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'), 0,
  'its memberships are gone');

select * from finish();
rollback;
