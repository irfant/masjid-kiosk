# Supabase (local development)

The cloud database, auth and storage run locally through the pinned Supabase CLI
(`supabase@2.122.1`, a root devDependency) on Docker (Colima: `colima start --cpu 2 --memory 4`).

| Command | What it does |
|---|---|
| `corepack pnpm@9.15.0 db:start` | start the stack (API 54321, DB 54322, Studio 54323, Mailpit 54324) |
| `corepack pnpm@9.15.0 db:reset` | recreate the database: migrations, then `seed.sql` |
| `corepack pnpm@9.15.0 db:test` | run the pgTAP tests in `tests/` |
| `corepack pnpm@9.15.0 db:status` | show URLs (and local keys) |
| `corepack pnpm@9.15.0 db:stop` | stop the stack |
| `corepack pnpm@9.15.0 dev:env` | write `apps/dashboard/.env.local` from `supabase status` (prints names only) |

Studio (http://127.0.0.1:54323) is the backend preview: browse tables, policies and storage.

## Dev accounts

Created by `seed.sql` on every `db:reset`. **Local stack only.** All four share one password:

**Password:** `Jamaah-Lokal-48271`

| Email | Role |
|---|---|
| `admin@masjid.test` | platform admin |
| `pengurus@masjid.test` | owner of Masjid Al-Ikhlas (Jakarta, `Asia/Jakarta`) |
| `editor@masjid.test` | editor of Masjid Al-Ikhlas |
| `lain@masjid.test` | owner of Masjid Nurul Huda (Makassar, `Asia/Makassar`), for isolation checks |

Fixed ids: Al-Ikhlas `11111111-1111-4111-8111-111111111111`, Nurul Huda
`22222222-2222-4222-8222-222222222222`.

The dashboard README (`apps/dashboard/README.md`) lists these dev accounts too.

## Auth settings

`config.toml` turns public sign-up off with `[auth] enable_signup = false` (the dashboard is
invite-only; admin invitations still work). `[auth.email] enable_signup` must stay `true`: it
switches the whole email provider, so `false` there would also block email + password sign-in
and "Lupa kata sandi?". Email links last 24 hours (`otp_expiry = 86400`).
Auth settings are read when the stack starts: after pulling this change,
run `db:stop` and `db:start` once. A hosted project needs the same two settings in its
dashboard; see "Production / Plan 4 notes" in `apps/dashboard/README.md` (also custom SMTP).

## Production: the first platform admin

Migrations create no users and no admins. After `supabase db push` to a new project:

1. Create the first admin's login (Supabase dashboard → Authentication → Add user, or an invite).
2. In the SQL editor (runs as `postgres`), or with the service role, run once:

   ```sql
   insert into public.platform_admins (user_id)
   select id from auth.users where email = 'first-admin@example.org';
   ```

Signed-in users can never insert into `platform_admins` themselves; further admins are added
the same way.

## Layout

- `migrations/…01_core.sql`: tables, `is_platform_admin()` / `is_member(uuid)` / `is_owner(uuid)`, grants.
- `migrations/…02_rls.sql`: row-level security, scoped by mosque membership.
- `migrations/…03_audit.sql`: audit trigger writing `audit_log` with `actor = auth.uid()`.
- `migrations/…04_storage.sql`: buckets `masjid-public` (public) and `masjid-private`.
- `migrations/…05_themes.sql`: the three `themes/*.json` (upsert). When a theme file changes, add a
  new migration with the same upsert.
- `migrations/…06_last_owner.sql`: a mosque always keeps at least one owner (error 23514,
  constraint `mosque_members_last_owner`); deleting the mosque itself still cascades.
- `seed.sql`: dev users, two mosques, content mirroring `fixtures/sample-snapshot.json`. Media
  are not seeded here: `corepack pnpm@9.15.0 seed:media` uploads the fixture photos.
- `templates/invite.html`, `templates/recovery.html`: the invitation and password-reset emails
  (Indonesian), linking to the dashboard's `/auth/callback?token_hash=…&type=…&next=/akun/sandi`.
  Config changes need `db:stop` and `db:start`.
- `tests/*.sql`: pgTAP.

## Rules for code that uses this database

- `devices.token_hash` is not readable by signed-in users: select explicit columns, never `*`.
- `pairings`, `content_versions` writes and storage uploads/private reads are service-role only
  (server-only modules).
- New functions and tables in `public` get no grants to `anon`/`authenticated` by default: grant
  what is needed explicitly and enable RLS.
