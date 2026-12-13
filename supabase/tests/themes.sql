-- The three shipped themes are installed by migration 20261123000005_themes.sql (seed.sql
-- no longer touches themes), so a fresh production project has them after `db push`.
begin;
create extension if not exists pgtap with schema extensions;
select plan(4);

select is(
  (select array_agg(id order by id) from public.themes where data ->> 'id' = id),
  array['langit-nusantara', 'ramadan', 'teduh'], 'the three shipped themes exist');
select is(
  (select count(*)::int from public.themes
    where id in ('langit-nusantara', 'ramadan', 'teduh')
      and data ?& array['name', 'fonts', 'sky', 'roles', 'pattern', 'shape', 'sun']),
  3, 'each theme carries the full ThemeSchema shape');
select is(
  (select count(*)::int from supabase_migrations.schema_migrations
    where version = '20261123000005' and array_to_string(statements, ' ') like '%insert into public.themes%'),
  1, 'the themes come from a migration');
select lives_ok(
  $$insert into public.mosques (name, lat, lng, timezone) values ('Masjid Baru', -6.2, 106.8, 'Asia/Jakarta')$$,
  'a mosque with the default theme can be created');

select * from finish();
rollback;
