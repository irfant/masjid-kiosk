-- The dev seed (supabase/seed.sql) loads after `supabase db reset`: four dev users,
-- two mosques, sample content mirroring fixtures/sample-snapshot.json, and three themes.
begin;
create extension if not exists pgtap with schema extensions;
select plan(20);

select is(
  (select count(*)::int from auth.users
    where email in ('admin@masjid.test', 'pengurus@masjid.test', 'editor@masjid.test', 'lain@masjid.test')
      and encrypted_password like '$2%' and email_confirmed_at is not null),
  4, 'four confirmed dev users with bcrypt passwords');
select is(
  (select count(*)::int from auth.identities i join auth.users u on u.id = i.user_id
    where i.provider = 'email' and i.provider_id = u.id::text
      and u.email in ('admin@masjid.test', 'pengurus@masjid.test', 'editor@masjid.test', 'lain@masjid.test')),
  4, 'each dev user has an email identity');
select is(
  (select array_agg(u.email order by u.email) from public.platform_admins p join auth.users u on u.id = p.user_id),
  array['admin@masjid.test']::varchar[], 'only admin@masjid.test is a platform admin');

select is(
  (select m.role from public.mosque_members m join auth.users u on u.id = m.user_id
    where u.email = 'pengurus@masjid.test' and m.mosque_id = '11111111-1111-4111-8111-111111111111'),
  'owner', 'pengurus owns Masjid Al-Ikhlas');
select is(
  (select m.role from public.mosque_members m join auth.users u on u.id = m.user_id
    where u.email = 'editor@masjid.test' and m.mosque_id = '11111111-1111-4111-8111-111111111111'),
  'editor', 'editor edits Masjid Al-Ikhlas');
select is(
  (select m.role from public.mosque_members m join auth.users u on u.id = m.user_id
    where u.email = 'lain@masjid.test' and m.mosque_id = '22222222-2222-4222-8222-222222222222'),
  'owner', 'lain owns Masjid Nurul Huda');
select is(
  (select count(*)::int from public.mosque_members m join auth.users u on u.id = m.user_id
    where u.email = 'lain@masjid.test' and m.mosque_id = '11111111-1111-4111-8111-111111111111'),
  0, 'lain is not a member of Al-Ikhlas');

select is(
  (select name || ' / ' || timezone from public.mosques where id = '11111111-1111-4111-8111-111111111111'),
  'Masjid Al-Ikhlas / Asia/Jakarta', 'Al-Ikhlas is in Jakarta');
select is(
  (select name || ' / ' || timezone from public.mosques where id = '22222222-2222-4222-8222-222222222222'),
  'Masjid Nurul Huda / Asia/Makassar', 'Nurul Huda is in Makassar');
select is(
  (select count(distinct public_key)::int from public.mosques where length(public_key) >= 32),
  2, 'each mosque has its own long public key');

select is(
  (select array_agg(id order by id) from public.themes where data ->> 'id' = id),
  array['langit-nusantara', 'ramadan', 'teduh'], 'the three shipped themes are loaded');

select is((select count(*)::int from public.mosque_settings), 2, 'both mosques have settings');
select is((select count(*)::int from public.content_versions where version = 0), 2, 'both mosques start at version 0');
select is(
  (select iqamah -> 'maghrib' from public.mosque_settings where mosque_id = '11111111-1111-4111-8111-111111111111'),
  '{"mode": "after", "minutes": 5}'::jsonb, 'Al-Ikhlas iqamah mirrors the sample snapshot');

select is(
  (select array_agg(key order by key) from public.screens where mosque_id = '11111111-1111-4111-8111-111111111111'),
  array['main', 'women'], 'Al-Ikhlas has the main and women screens');
select is(
  (select title_id from public.sermons where mosque_id = '11111111-1111-4111-8111-111111111111' and date = ((now() at time zone 'Asia/Jakarta')::date + ((12 - extract(dow from (now() at time zone 'Asia/Jakarta')::date)::int) % 7))),
  'Menjaga lisan di era media sosial', 'Al-Ikhlas sermon mirrors the sample');
select is(
  (select (select count(*) from public.classes c where c.mosque_id = m.id)::text || '/'
       || (select count(*) from public.events e where e.mosque_id = m.id)::text || '/'
       || (select count(*) from public.announcements a where a.mosque_id = m.id)::text
     from public.mosques m where m.id = '11111111-1111-4111-8111-111111111111'),
  '3/3/2', 'Al-Ikhlas has 3 classes, 3 events, 2 announcements');
select is(
  (select count(*)::int from public.quotes where mosque_id is null and active), 2, 'two platform quotes');
select is((select count(*)::int from public.news), 3, 'three platform news items');
select ok(
  (select count(*) from public.sermons where mosque_id = '22222222-2222-4222-8222-222222222222') >= 1
  and (select count(*) from public.screens where mosque_id = '22222222-2222-4222-8222-222222222222') >= 1,
  'Nurul Huda has its own screen and sermon');

select * from finish();
rollback;
