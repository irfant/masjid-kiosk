-- Review fixes for publishing and pairing (Plan 2 Task 3, ruling P2-R4).
--
-- 1. content_versions.last_error_at: when the failed publish attempt that wrote last_error
--    started. A publish that started earlier (and finishes later) must not clear the error of a
--    newer attempt; the publisher clears last_error only when its own attempt is not older.
--
-- 2. Claim attempts are limited per mosque: an owner account must not be able to brute-force
--    live pairing codes (and so take over another mosque's hub). claim_pairing counts the
--    mosque's failed attempts in the last 15 minutes and, at 10 or more, answers
--    'rate_limited' without looking at the code. Refused calls are not counted, so the window
--    ends 15 minutes after the 10th failure.

alter table public.content_versions add column last_error_at timestamptz;

-- Service role only (no grants to anon or authenticated; RLS on with no policies).
create table public.pairing_claim_attempts (
  id        bigint generated always as identity primary key,
  mosque_id uuid not null references public.mosques (id) on delete cascade,
  actor     uuid, -- the dashboard user; no FK so the record survives the account
  at        timestamptz not null
);
create index pairing_claim_attempts_mosque_at_idx on public.pairing_claim_attempts (mosque_id, at);
alter table public.pairing_claim_attempts enable row level security;
revoke all on table public.pairing_claim_attempts from anon, authenticated;
grant all on table public.pairing_claim_attempts to service_role;

drop function public.claim_pairing(text, uuid, uuid, text, text, timestamptz);

-- As in 20261123000007, plus the per-mosque attempt limit. Results: ok (with device_id),
-- not_found, expired, already_claimed, rate_limited.
create function public.claim_pairing(
  p_code text, p_mosque uuid, p_screen uuid, p_token_hash text, p_token_once text, p_now timestamptz,
  p_actor uuid default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  r public.pairings%rowtype;
  failures integer;
begin
  -- One claim per mosque at a time, so concurrent guesses cannot all slip under the limit.
  perform 1 from public.mosques where id = p_mosque for no key update;
  if not found then
    raise exception 'unknown mosque' using errcode = 'foreign_key_violation';
  end if;

  delete from public.pairing_claim_attempts where mosque_id = p_mosque and at < p_now - interval '1 day';
  select count(*) into failures from public.pairing_claim_attempts
   where mosque_id = p_mosque and at > p_now - interval '15 minutes' and at <= p_now;
  if failures >= 10 then
    return jsonb_build_object('result', 'rate_limited');
  end if;

  select * into r from public.pairings where code = p_code for update;
  if not found then
    insert into public.pairing_claim_attempts (mosque_id, actor, at) values (p_mosque, p_actor, p_now);
    return jsonb_build_object('result', 'not_found');
  end if;
  if r.claimed_at is not null then
    insert into public.pairing_claim_attempts (mosque_id, actor, at) values (p_mosque, p_actor, p_now);
    return jsonb_build_object('result', 'already_claimed');
  end if;
  if r.expires_at <= p_now then
    insert into public.pairing_claim_attempts (mosque_id, actor, at) values (p_mosque, p_actor, p_now);
    return jsonb_build_object('result', 'expired');
  end if;

  update public.devices
     set mosque_id = p_mosque, screen_id = p_screen, token_hash = p_token_hash, paired_at = p_now
   where id = r.device_id and mosque_id is null and token_hash is null and revoked_at is null;
  if not found then
    insert into public.pairing_claim_attempts (mosque_id, actor, at) values (p_mosque, p_actor, p_now);
    return jsonb_build_object('result', 'already_claimed');
  end if;

  update public.pairings
     set claimed_mosque_id = p_mosque, claimed_at = p_now, token_once = p_token_once
   where code = p_code;
  return jsonb_build_object('result', 'ok', 'device_id', r.device_id);
end
$$;

revoke all on function public.claim_pairing(text, uuid, uuid, text, text, timestamptz, uuid) from public, anon, authenticated;
grant execute on function public.claim_pairing(text, uuid, uuid, text, text, timestamptz, uuid) to service_role;
