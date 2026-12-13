-- Local development seed. Runs after the migrations on `supabase db reset`.
-- Safe to run again: every insert uses fixed ids and ON CONFLICT.
--
-- DEV ONLY. The four dev accounts share one password, defined once below (dev_password)
-- and documented in supabase/README.md. Never use these accounts or this password anywhere
-- but a local stack.
--
--   admin@masjid.test     platform admin
--   pengurus@masjid.test  owner of Masjid Al-Ikhlas
--   editor@masjid.test    editor of Masjid Al-Ikhlas
--   lain@masjid.test      owner of Masjid Nurul Huda (second mosque, for isolation checks)
--
-- Content for Masjid Al-Ikhlas mirrors fixtures/sample-snapshot.json. Media rows are not
-- seeded here: scripts/seed-media.mjs uploads the fixture photos and creates them (and Al-Ikhlas's
-- two silent sample recordings with their audio_items).
-- Themes come from migration 20261123000005_themes.sql, not from this seed.

-- ----------------------------------------------------------------- dev users
do $seed$
declare
  dev_password constant text := 'Jamaah-Lokal-48271';
  u record;
begin
  for u in
    select * from (values
      ('00000000-0000-4000-8000-0000000000a1'::uuid, 'admin@masjid.test',    'Admin Platform'),
      ('00000000-0000-4000-8000-0000000000a2'::uuid, 'pengurus@masjid.test', 'Pengurus Al-Ikhlas'),
      ('00000000-0000-4000-8000-0000000000a3'::uuid, 'editor@masjid.test',   'Editor Al-Ikhlas'),
      ('00000000-0000-4000-8000-0000000000a4'::uuid, 'lain@masjid.test',     'Pengurus Nurul Huda')
    ) as t (id, email, full_name)
  loop
    insert into auth.users (
      instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
      raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
      confirmation_token, recovery_token, email_change_token_new, email_change,
      email_change_token_current, phone_change, phone_change_token, reauthentication_token
    ) values (
      '00000000-0000-0000-0000-000000000000', u.id, 'authenticated', 'authenticated', u.email,
      extensions.crypt(dev_password, extensions.gen_salt('bf')), now(),
      '{"provider":"email","providers":["email"]}'::jsonb,
      jsonb_build_object('full_name', u.full_name), now(), now(),
      '', '', '', '', '', '', '', ''
    )
    on conflict (id) do nothing;

    insert into auth.identities (id, user_id, provider_id, provider, identity_data, last_sign_in_at, created_at, updated_at)
    values (
      u.id, u.id, u.id::text, 'email',
      jsonb_build_object('sub', u.id::text, 'email', u.email, 'email_verified', true),
      now(), now(), now()
    )
    on conflict (provider_id, provider) do nothing;
  end loop;
end
$seed$;

insert into public.platform_admins (user_id)
values ('00000000-0000-4000-8000-0000000000a1')
on conflict (user_id) do nothing;

-- ------------------------------------------------------------------- mosques
-- The mosques_init trigger creates each mosque's settings (defaults = the sample
-- snapshot) and its content_versions row at version 0.
insert into public.mosques (id, name, place, lat, lng, timezone, lang_primary, lang_secondary, theme_id)
values
  ('11111111-1111-4111-8111-111111111111', 'Masjid Al-Ikhlas', 'Kebayoran Baru, Jakarta Selatan',
   -6.2441, 106.7991, 'Asia/Jakarta', 'id', 'en', 'langit-nusantara'),
  ('22222222-2222-4222-8222-222222222222', 'Masjid Nurul Huda', 'Panakkukang, Makassar',
   -5.1477, 119.4327, 'Asia/Makassar', 'id', 'en', 'teduh')
on conflict (id) do nothing;

insert into public.mosque_members (mosque_id, user_id, role)
values
  ('11111111-1111-4111-8111-111111111111', '00000000-0000-4000-8000-0000000000a2', 'owner'),
  ('11111111-1111-4111-8111-111111111111', '00000000-0000-4000-8000-0000000000a3', 'editor'),
  ('22222222-2222-4222-8222-222222222222', '00000000-0000-4000-8000-0000000000a4', 'owner')
on conflict (mosque_id, user_id) do nothing;

-- Al-Ikhlas settings, spelled out to mirror fixtures/sample-snapshot.json.
insert into public.mosque_settings (mosque_id, prayer, iqamah, jumuah, quiet)
values (
  '11111111-1111-4111-8111-111111111111',
  '{"method":"kemenag","adjustments":{},"overrides":[],"hijriOffset":0}',
  '{"subuh":{"mode":"after","minutes":10},"dzuhur":{"mode":"after","minutes":10},"ashar":{"mode":"after","minutes":10},"maghrib":{"mode":"after","minutes":5},"isya":{"mode":"after","minutes":10}}',
  '{"time":"12:00"}',
  '{"dailyMinutes":8,"jumuahMinutes":40,"tarawihMinutes":75,"special":[]}'
)
on conflict (mosque_id) do update
  set prayer = excluded.prayer, iqamah = excluded.iqamah, jumuah = excluded.jumuah, quiet = excluded.quiet;

-- Nurul Huda: Jumu'ah a little later, otherwise the defaults.
update public.mosque_settings set jumuah = '{"time":"12:15"}'
 where mosque_id = '22222222-2222-4222-8222-222222222222';

-- Hotspot name for Al-Ikhlas (owner-only table; no password in the seed: an open dev network).
insert into public.mosque_network (mosque_id, network)
values ('11111111-1111-4111-8111-111111111111', '{"ssid":"Masjid Al-Ikhlas – Info"}')
on conflict (mosque_id) do update set network = excluded.network;

-- ------------------------------------------------------------------- screens
insert into public.screens (id, mosque_id, key, name_id, name_en)
values
  ('11111111-0001-4000-8000-000000000001', '11111111-1111-4111-8111-111111111111', 'main',  'Aula utama',     'Main hall'),
  ('11111111-0001-4000-8000-000000000002', '11111111-1111-4111-8111-111111111111', 'women', 'Ruang muslimah', 'Women''s hall'),
  ('22222222-0001-4000-8000-000000000001', '22222222-2222-4222-8222-222222222222', 'main',  'Ruang utama',    'Main hall')
on conflict (id) do nothing;

-- Dates below are relative to today (Jakarta): the seed sermon is the next Friday on or after today,
-- the events and the renovation notice's end are 6 to 21 days ahead, so the dev data is never stale.
-- ------------------------------------------------------------------- sermons
insert into public.sermons (id, mosque_id, date, title_id, title_en, khatib, imam)
values
  ('11111111-0002-4000-8000-000000000001', '11111111-1111-4111-8111-111111111111', ((now() at time zone 'Asia/Jakarta')::date + ((12 - extract(dow from (now() at time zone 'Asia/Jakarta')::date)::int) % 7)),
   'Menjaga lisan di era media sosial', 'Guarding the tongue in the age of social media',
   'Ust. Ahmad Fauzi, Lc.', 'Ust. Rizky Hidayat'),
  ('22222222-0002-4000-8000-000000000001', '22222222-2222-4222-8222-222222222222', ((now() at time zone 'Asia/Jakarta')::date + ((12 - extract(dow from (now() at time zone 'Asia/Jakarta')::date)::int) % 7)),
   'Syukur atas nikmat sehat', 'Gratitude for good health',
   'Ust. Muhammad Arif', 'Ust. Syamsul Bahri')
on conflict (id) do nothing;

-- ------------------------------------------------------------------- classes
insert into public.classes (id, mosque_id, day, slot_id, slot_en, title_id, title_en, teacher)
values
  ('11111111-0003-4000-8000-000000000001', '11111111-1111-4111-8111-111111111111', 1,
   'Ba''da Maghrib', 'After Maghrib', 'Tafsir Juz ''Amma', 'Tafsir of Juz ''Amma', 'Ust. Hanif Mubarok'),
  ('11111111-0003-4000-8000-000000000002', '11111111-1111-4111-8111-111111111111', 3,
   'Ba''da Isya', 'After Isha', 'Fiqih jual beli online', 'Fiqh of buying and selling online', 'Ust. Ahmad Fauzi, Lc.'),
  ('11111111-0003-4000-8000-000000000003', '11111111-1111-4111-8111-111111111111', 6,
   'Ba''da Subuh', 'After Fajr', 'Membangun keluarga sakinah', 'Building a peaceful family', 'Ustadzah Nurul Aini'),
  ('22222222-0003-4000-8000-000000000001', '22222222-2222-4222-8222-222222222222', 4,
   'Ba''da Maghrib', 'After Maghrib', 'Tahsin Al-Qur''an', 'Quran recitation', 'Ust. Andi Rahman')
on conflict (id) do nothing;

-- -------------------------------------------------------------------- events
insert into public.events (id, mosque_id, starts_at, title_id, title_en, place_id, place_en)
values
  ('11111111-0004-4000-8000-000000000001', '11111111-1111-4111-8111-111111111111', (((now() at time zone 'Asia/Jakarta')::date + 6)::text || 'T08:00:00+07:00')::timestamptz,
   'Santunan anak yatim', 'Gathering for orphans', 'Aula lantai 2', '2nd floor hall'),
  ('11111111-0004-4000-8000-000000000002', '11111111-1111-4111-8111-111111111111', (((now() at time zone 'Asia/Jakarta')::date + 12)::text || 'T07:00:00+07:00')::timestamptz,
   'Bazar UMKM jamaah', 'Community market', 'Halaman masjid', 'Mosque courtyard'),
  ('11111111-0004-4000-8000-000000000003', '11111111-1111-4111-8111-111111111111', (((now() at time zone 'Asia/Jakarta')::date + 21)::text || 'T08:00:00+07:00')::timestamptz,
   'Pesantren kilat remaja', 'Youth Islamic camp', 'Daftar di sekretariat', 'Register at the office'),
  ('22222222-0004-4000-8000-000000000001', '22222222-2222-4222-8222-222222222222', (((now() at time zone 'Asia/Jakarta')::date + 13)::text || 'T08:00:00+08:00')::timestamptz,
   'Kerja bakti masjid', 'Mosque clean-up day', 'Halaman masjid', 'Mosque courtyard')
on conflict (id) do nothing;

-- ------------------------------------------------------------- announcements
-- screen_keys null = every screen. The renovation notice carries its own end.
insert into public.announcements (id, mosque_id, text_id, text_en, screen_keys, starts_at, ends_at)
values
  ('11111111-0005-4000-8000-000000000001', '11111111-1111-4111-8111-111111111111',
   'Mohon nonaktifkan nada dering ponsel selama berada di ruang sholat.',
   'Please switch your phone to silent inside the prayer hall.', null, null, null),
  ('11111111-0005-4000-8000-000000000002', '11111111-1111-4111-8111-111111111111',
   'Tempat wudhu wanita sedang direnovasi. Silakan gunakan area lantai 2.',
   'The women''s ablution area is under renovation. Please use the 2nd floor.',
   null, null, (((now() at time zone 'Asia/Jakarta')::date + 6)::text || 'T00:00:00+07:00')::timestamptz),
  ('22222222-0005-4000-8000-000000000001', '22222222-2222-4222-8222-222222222222',
   'Infaq pembangunan menara dapat disalurkan melalui kotak amal di pintu utama.',
   'Donations for the minaret can be placed in the box at the main door.', null, null, null)
on conflict (id) do nothing;

-- ------------------------------------------------- platform quotes and news
insert into public.quotes (id, mosque_id, kind, ar, text_id, text_en, ref_id, ref_en)
values
  ('00000000-0006-4000-8000-000000000001', null, 'verse',
   'أَلَا بِذِكْرِ اللَّهِ تَطْمَئِنُّ الْقُلُوبُ',
   'Ingatlah, hanya dengan mengingat Allah hati menjadi tenteram.',
   'Truly, it is in the remembrance of Allah that hearts find rest.',
   'QS. Ar-Ra''d 13:28', 'Ar-Ra''d 13:28'),
  ('00000000-0006-4000-8000-000000000002', null, 'hadith',
   'خَيْرُ النَّاسِ أَنْفَعُهُمْ لِلنَّاسِ',
   'Sebaik-baik manusia adalah yang paling bermanfaat bagi manusia lain.',
   'The best of people are those who bring the most benefit to others.',
   'HR. Ahmad dan Ath-Thabarani', 'Ahmad and at-Tabarani')
on conflict (id) do nothing;

insert into public.news (id, text_id, text_en)
values
  ('00000000-0007-4000-8000-000000000001',
   'Contoh berita: Masjid-masjid di Jakarta memperluas program kajian untuk remaja',
   'Sample news: Jakarta mosques expand study programmes for teenagers'),
  ('00000000-0007-4000-8000-000000000002',
   'Pendaftaran kelas tahsin dewasa dibuka hingga 30 November',
   'Registration for adult Quran recitation classes is open until 30 November'),
  ('00000000-0007-4000-8000-000000000003',
   'Perpustakaan anak masjid kini buka setiap Sabtu dan Ahad',
   'The mosque''s children''s library now opens every Saturday and Sunday')
on conflict (id) do nothing;
