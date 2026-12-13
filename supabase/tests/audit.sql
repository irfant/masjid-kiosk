-- Every content change is written to audit_log with the acting user (spec 7.6).
begin;
create extension if not exists pgtap with schema extensions;
select plan(16);

insert into auth.users (instance_id, id, aud, role, email) values
  ('00000000-0000-0000-0000-000000000000', 'a1a1a1a1-0000-4000-8000-000000000002', 'authenticated', 'authenticated', 'editor-a@audit.test'),
  ('00000000-0000-0000-0000-000000000000', 'b1b1b1b1-0000-4000-8000-000000000001', 'authenticated', 'authenticated', 'owner-b@audit.test');
insert into public.themes (id, data) values ('audit-test-theme', '{}') on conflict (id) do nothing;
insert into public.mosques (id, name, place, lat, lng, timezone, theme_id) values
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'Masjid A', 'Jakarta', -6.2, 106.8, 'Asia/Jakarta', 'audit-test-theme'),
  ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', 'Masjid B', 'Makassar', -5.1, 119.4, 'Asia/Makassar', 'audit-test-theme');
insert into public.mosque_members (mosque_id, user_id, role) values
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'a1a1a1a1-0000-4000-8000-000000000002', 'editor'),
  ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', 'b1b1b1b1-0000-4000-8000-000000000001', 'owner');
insert into public.sermons (id, mosque_id, date, title_id, title_en, khatib, imam) values
  ('a5000000-0000-4000-8000-000000000001', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', '2026-11-27', 'Judul lama', 'Old title', 'Ust. A', 'Ust. A');

-- ---------------------------------------------------- editor of A edits
set local role authenticated;
set local request.jwt.claims to '{"sub":"a1a1a1a1-0000-4000-8000-000000000002","role":"authenticated"}';
update public.sermons set title_id = 'Menjaga amanah' where id = 'a5000000-0000-4000-8000-000000000001';
insert into public.events (id, mosque_id, starts_at, title_id) values
  ('a6000000-0000-4000-8000-000000000001', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', '2026-12-06T08:00:00+07:00', 'Santunan');
delete from public.events where id = 'a6000000-0000-4000-8000-000000000001';

select throws_ok($$insert into public.audit_log (mosque_id, table_name, row_id, action) values ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'sermons', 'x', 'UPDATE')$$, '42501', null, 'audit_log cannot be written directly');
select is((select count(*)::int from public.audit_log where table_name = 'sermons' and row_id = 'a5000000-0000-4000-8000-000000000001' and action = 'UPDATE'), 1, 'editor A reads A''s audit entry');

-- ------------------------------------------------- owner of B looks in
set local request.jwt.claims to '{"sub":"b1b1b1b1-0000-4000-8000-000000000001","role":"authenticated"}';
select is((select count(*)::int from public.audit_log where mosque_id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'), 0, 'owner B cannot read A''s audit log');
select throws_ok($$update public.audit_log set actor = null$$, '42501', null, 'audit_log cannot be edited');
select throws_ok($$delete from public.audit_log$$, '42501', null, 'audit_log cannot be deleted from');

reset role;
select is(
  (select count(*)::int from public.audit_log
    where table_name = 'sermons' and row_id = 'a5000000-0000-4000-8000-000000000001' and action = 'UPDATE'),
  1, 'sermon update wrote one audit row');
select is(
  (select actor from public.audit_log
    where table_name = 'sermons' and row_id = 'a5000000-0000-4000-8000-000000000001' and action = 'UPDATE'),
  'a1a1a1a1-0000-4000-8000-000000000002'::uuid, 'actor is auth.uid() of the editor');
select is(
  (select mosque_id from public.audit_log
    where table_name = 'sermons' and row_id = 'a5000000-0000-4000-8000-000000000001' and action = 'UPDATE'),
  'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'::uuid, 'audit row carries the mosque');
select is(
  (select diff -> 'title_id' from public.audit_log
    where table_name = 'sermons' and row_id = 'a5000000-0000-4000-8000-000000000001' and action = 'UPDATE'),
  '{"old": "Judul lama", "new": "Menjaga amanah"}'::jsonb, 'diff records old and new title');
select is(
  (select diff ? 'khatib' from public.audit_log
    where table_name = 'sermons' and row_id = 'a5000000-0000-4000-8000-000000000001' and action = 'UPDATE'),
  false, 'diff holds only the changed columns');
select ok(
  (select at > now() - interval '1 minute' from public.audit_log
    where table_name = 'sermons' and row_id = 'a5000000-0000-4000-8000-000000000001' and action = 'UPDATE'),
  'audit row is timestamped');
select is(
  (select count(*)::int from public.audit_log
    where table_name = 'events' and row_id = 'a6000000-0000-4000-8000-000000000001' and action = 'INSERT'
      and actor = 'a1a1a1a1-0000-4000-8000-000000000002'),
  1, 'insert is audited with the actor');
select is(
  (select count(*)::int from public.audit_log
    where table_name = 'events' and row_id = 'a6000000-0000-4000-8000-000000000001' and action = 'DELETE'
      and actor = 'a1a1a1a1-0000-4000-8000-000000000002'),
  1, 'delete is audited with the actor');
select is(
  (select count(*)::int from public.audit_log where mosque_id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa' and actor is null and action <> 'INSERT'),
  0, 'owner B could not blank the actor');
select ok(
  (select count(*) from public.audit_log where mosque_id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa') >= 3,
  'owner B could not delete A''s audit rows');
select is(
  (select count(*)::int from pg_trigger t join pg_class c on c.oid = t.tgrelid
    where c.relnamespace = 'public'::regnamespace and t.tgname = 'audit_row_change'
      and c.relname in ('mosques', 'mosque_settings', 'mosque_members', 'screens', 'sermons', 'classes', 'events',
                        'announcements', 'quotes', 'news', 'media', 'hidden_platform_items', 'themes')),
  13, 'every content table carries the audit trigger');

select * from finish();
rollback;
