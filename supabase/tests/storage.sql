-- Storage buckets: masjid-public is public (version files), masjid-private is not.
-- No storage.objects policies exist for anon/authenticated: uploads and private reads go
-- through URLs signed with the service role, so the API never lists or serves private objects.
begin;
create extension if not exists pgtap with schema extensions;
select plan(7);

select is((select public from storage.buckets where id = 'masjid-public'), true, 'masjid-public bucket exists and is public');
select is((select public from storage.buckets where id = 'masjid-private'), false, 'masjid-private bucket exists and is private');
select is(
  (select count(*)::int from pg_policies where schemaname = 'storage' and tablename = 'objects'
     and (roles && array['anon', 'authenticated', 'public']::name[])),
  0, 'no storage.objects policy grants anon/authenticated anything');

insert into storage.objects (bucket_id, name) values
  ('masjid-public', 'v/test-public-key.json'),
  ('masjid-private', 'snapshots/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa/1.json');

set local role anon;
set local request.jwt.claims to '{"role":"anon"}';
select is((select count(*)::int from storage.objects where bucket_id = 'masjid-private'), 0, 'anon cannot see private objects');
select is((select count(*)::int from storage.objects where bucket_id = 'masjid-public'), 0, 'anon cannot list public objects (only fetch by public URL)');

set local role authenticated;
set local request.jwt.claims to '{"sub":"a1a1a1a1-0000-4000-8000-000000000001","role":"authenticated"}';
select is((select count(*)::int from storage.objects where bucket_id = 'masjid-private'), 0, 'authenticated cannot see private objects');
select throws_ok(
  $$insert into storage.objects (bucket_id, name) values ('masjid-private', 'media/evil.jpg')$$,
  '42501', null, 'authenticated cannot write objects directly');

select * from finish();
rollback;
