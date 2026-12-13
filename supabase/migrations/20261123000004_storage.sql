-- Storage buckets.
--   masjid-public  (public)  v/<public_key>.json version files that hubs poll without auth.
--   masjid-private (private) snapshots/<mosque_id>/<version>.json and media/<mosque_id|platform>/<sha256>.<ext>.
--
-- No storage.objects policies are created for anon or authenticated: the API never lists or
-- serves objects to them. Public reads of masjid-public go through its public URL; uploads and
-- private reads go through URLs signed server-side with the service role (15-minute lifetime).

insert into storage.buckets (id, name, public, file_size_limit)
values
  ('masjid-public', 'masjid-public', true, 1048576),        -- 1 MiB: tiny JSON files only
  ('masjid-private', 'masjid-private', false, 209715200)    -- 200 MiB: video limit
on conflict (id) do update
  set public = excluded.public,
      file_size_limit = excluded.file_size_limit;
