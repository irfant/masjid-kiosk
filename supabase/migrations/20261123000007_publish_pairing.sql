-- Publishing and pairing need a few steps that must each happen atomically, which PostgREST
-- table calls cannot express. These functions are for the service role only (packages/cloud
-- SupabaseCloudDb); anon and authenticated cannot execute them.

-- Version numbers are allocated separately from the published version, so a publish that fails
-- after taking a number (storage down) never makes devices look for a snapshot that does not
-- exist. A skipped number is harmless. published_media is the snapshot's file list
-- ({file, sha256, bytes}) captured at publish time; device sync presigns exactly those.
alter table public.content_versions
  add column allocated_version integer not null default 0 check (allocated_version >= 0),
  add column published_media jsonb not null default '[]' check (jsonb_typeof(published_media) = 'array');

-- Allocates the next version number for a mosque: always above every number handed out before
-- and above the published version. Concurrent callers serialise on the row lock of the upsert.
create function public.next_content_version(p_mosque uuid)
returns integer
language sql
security definer
set search_path = ''
as $$
  insert into public.content_versions as cv (mosque_id, allocated_version)
  values (p_mosque, 1)
  on conflict (mosque_id) do update
    set allocated_version = greatest(cv.allocated_version, cv.version) + 1
  returning cv.allocated_version
$$;

-- Claims an unclaimed, unexpired pairing code for a mosque and pairs its device, in one
-- transaction. Returns {"result": "ok", "device_id": ...} or {"result": "not_found" |
-- "already_claimed" | "expired"}. p_token_once is the plaintext device token, kept only until
-- take_pairing_token hands it to the hub; p_token_hash is its sha256 hex.
create function public.claim_pairing(
  p_code text, p_mosque uuid, p_screen uuid, p_token_hash text, p_token_once text, p_now timestamptz
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  r public.pairings%rowtype;
begin
  select * into r from public.pairings where code = p_code for update;
  if not found then
    return jsonb_build_object('result', 'not_found');
  end if;
  if r.claimed_at is not null then
    return jsonb_build_object('result', 'already_claimed');
  end if;
  if r.expires_at <= p_now then
    return jsonb_build_object('result', 'expired');
  end if;

  update public.devices
     set mosque_id = p_mosque, screen_id = p_screen, token_hash = p_token_hash, paired_at = p_now
   where id = r.device_id and mosque_id is null and token_hash is null and revoked_at is null;
  if not found then
    -- The device was removed or already paired another way; treat the code as used up.
    return jsonb_build_object('result', 'already_claimed');
  end if;

  update public.pairings
     set claimed_mosque_id = p_mosque, claimed_at = p_now, token_once = p_token_once
   where code = p_code;
  return jsonb_build_object('result', 'ok', 'device_id', r.device_id);
end
$$;

-- Returns a claimed pairing's plaintext token exactly once and nulls it in the same statement;
-- every later (or concurrent) call returns null.
create function public.take_pairing_token(p_device uuid)
returns text
language sql
security definer
set search_path = ''
as $$
  with t as (
    select code, token_once from public.pairings
     where device_id = p_device and token_once is not null
     for update
  )
  update public.pairings p
     set token_once = null
    from t
   where p.code = t.code
  returning t.token_once
$$;

revoke all on function public.next_content_version(uuid) from public, anon, authenticated;
revoke all on function public.claim_pairing(text, uuid, uuid, text, text, timestamptz) from public, anon, authenticated;
revoke all on function public.take_pairing_token(uuid) from public, anon, authenticated;
grant execute on function public.next_content_version(uuid) to service_role;
grant execute on function public.claim_pairing(text, uuid, uuid, text, text, timestamptz) to service_role;
grant execute on function public.take_pairing_token(uuid) to service_role;
