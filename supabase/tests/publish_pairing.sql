-- next_content_version, claim_pairing and take_pairing_token (20261123000007/08): behaviour,
-- the per-mosque claim attempt limit, and that only the service role may call them.
begin;
create extension if not exists pgtap with schema extensions;
select plan(33);

insert into public.themes (id, data) values ('dev-test-theme', '{}') on conflict (id) do nothing;
insert into public.mosques (id, name, place, lat, lng, timezone, theme_id) values
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'Masjid A', 'Jakarta', -6.2, 106.8, 'Asia/Jakarta', 'dev-test-theme');
insert into public.screens (id, mosque_id, key, name_id) values
  ('a5000000-0000-4000-8000-000000000001', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'main', 'Aula');
insert into public.devices (id, mosque_id, role) values
  ('c4000000-0000-4000-8000-000000000001', null, 'hub'),
  ('c4000000-0000-4000-8000-000000000002', null, 'hub');
insert into public.pairings (code, device_id, secret_hash, expires_at) values
  ('ABC234', 'c4000000-0000-4000-8000-000000000001', repeat('c', 64), '2026-11-23 03:15:00+00'),
  ('XYZ789', 'c4000000-0000-4000-8000-000000000002', repeat('d', 64), '2026-11-23 03:15:00+00');

-- ----------------------------------------------------------- next_content_version
select is(public.next_content_version('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'), 1, 'first number is 1');
select is(public.next_content_version('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'), 2, 'second number is 2');
select is((select version from public.content_versions where mosque_id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'), 0,
  'allocating does not change the published version');
update public.content_versions set version = 10 where mosque_id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
select is(public.next_content_version('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'), 11, 'numbers continue above the published version');
select throws_ok($$select public.next_content_version('dddddddd-dddd-4ddd-8ddd-dddddddddddd')$$, '23503', null,
  'an unknown mosque is a foreign-key error');

-- ------------------------------------------------------------------ claim_pairing
select is(public.claim_pairing('ZZZZZZ', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', null, repeat('e', 64), 'tok', '2026-11-23 03:00:00+00') ->> 'result',
  'not_found', 'unknown code');
select is(public.claim_pairing('ABC234', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', null, repeat('e', 64), 'tok', '2026-11-23 03:16:00+00') ->> 'result',
  'expired', 'code after expiry');
select is((select mosque_id from public.devices where id = 'c4000000-0000-4000-8000-000000000001'), null, 'expired claim paired nothing');
select is(public.claim_pairing('ABC234', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'a5000000-0000-4000-8000-000000000001', repeat('e', 64), 'tok-1', '2026-11-23 03:05:00+00'),
  jsonb_build_object('result', 'ok', 'device_id', 'c4000000-0000-4000-8000-000000000001'), 'claim before expiry');
select is((select row(mosque_id, screen_id, token_hash, paired_at)::text from public.devices where id = 'c4000000-0000-4000-8000-000000000001'),
  row('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'::uuid, 'a5000000-0000-4000-8000-000000000001'::uuid, repeat('e', 64), '2026-11-23 03:05:00+00'::timestamptz)::text,
  'the device is paired to the mosque and screen with the token hash');
select is((select token_once from public.pairings where code = 'ABC234'), 'tok-1', 'the token waits in token_once');
select is(public.claim_pairing('ABC234', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', null, repeat('f', 64), 'tok-2', '2026-11-23 03:06:00+00') ->> 'result',
  'already_claimed', 'a claimed code cannot be claimed again');
select is((select token_hash from public.devices where id = 'c4000000-0000-4000-8000-000000000001'), repeat('e', 64), 'second claim changed nothing');

-- A revoked device cannot be paired through its old code.
update public.devices set revoked_at = now() where id = 'c4000000-0000-4000-8000-000000000002';
select is(public.claim_pairing('XYZ789', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', null, repeat('a', 64), 'tok-3', '2026-11-23 03:05:00+00') ->> 'result',
  'already_claimed', 'revoked device is not paired');
select is((select claimed_at from public.pairings where code = 'XYZ789'), null, 'and its pairing stays unclaimed');

-- ------------------------------------------------------------- take_pairing_token
select is(public.take_pairing_token('c4000000-0000-4000-8000-000000000001'), 'tok-1', 'token handed over once');
select is(public.take_pairing_token('c4000000-0000-4000-8000-000000000001'), null, 'second take gets nothing');
select is((select token_once from public.pairings where code = 'ABC234'), null, 'token_once is nulled');


-- -------------------------------------------------------- claim attempt limit (08)
insert into public.mosques (id, name, place, lat, lng, timezone, theme_id) values
  ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', 'Masjid B', 'Makassar', -5.1, 119.4, 'Asia/Makassar', 'dev-test-theme');
insert into public.devices (id, mosque_id, role) values ('c4000000-0000-4000-8000-000000000003', null, 'hub');
insert into public.pairings (code, device_id, secret_hash, expires_at) values
  ('PQR456', 'c4000000-0000-4000-8000-000000000003', repeat('e', 64), '2026-11-23 05:00:00+00');
select is((select count(*)::int from public.pairing_claim_attempts where mosque_id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'), 4,
  'every failed claim above was recorded for mosque A (not_found, expired, already_claimed x2)');
select is((select actor from public.pairing_claim_attempts where mosque_id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa' limit 1), null, 'no actor given');
select is(
  (select count(*)::int from generate_series(1, 10) i
    where public.claim_pairing('ZZZZZZ', 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', null, repeat('a', 64), 't',
            '2026-11-23 04:00:00+00'::timestamptz + make_interval(secs => i), 'a1a1a1a1-0000-4000-8000-000000000001') ->> 'result' = 'not_found'),
  10, 'ten wrong codes for mosque B');
select is(public.claim_pairing('PQR456', 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', null, repeat('a', 64), 't', '2026-11-23 04:01:00+00') ->> 'result',
  'rate_limited', 'the eleventh attempt is refused, even with the right code');
select is((select claimed_at from public.pairings where code = 'PQR456'), null, 'the refused attempt did not use the code');
select is((select count(*)::int from public.pairing_claim_attempts where mosque_id = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'), 10,
  'refused attempts are not recorded');
select is((select actor from public.pairing_claim_attempts where mosque_id = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb' limit 1),
  'a1a1a1a1-0000-4000-8000-000000000001'::uuid, 'the actor is recorded');
select is(public.claim_pairing('PQR456', 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', null, repeat('a', 64), 't', '2026-11-23 04:16:00+00') ->> 'result',
  'ok', '15 minutes after the failures the code can be claimed');
select throws_ok($$select public.claim_pairing('ZZZZZZ', 'dddddddd-dddd-4ddd-8ddd-dddddddddddd', null, repeat('a', 64), 't', now())$$,
  '23503', null, 'an unknown mosque is a foreign-key error');

select has_column('public', 'content_versions', 'last_error_at', 'content_versions.last_error_at exists');
set local role authenticated;
set local request.jwt.claims to '{"sub":"a1a1a1a1-0000-4000-8000-000000000001","role":"authenticated"}';
select throws_ok($$select * from public.pairing_claim_attempts$$, '42501', null, 'claim attempts are not readable by authenticated');
reset role;

-- ------------------------------------------------------------------------ access
select ok(not has_function_privilege('authenticated', 'public.next_content_version(uuid)', 'execute'), 'authenticated cannot allocate versions');
select ok(not has_function_privilege('anon', 'public.claim_pairing(text, uuid, uuid, text, text, timestamptz, uuid)', 'execute'), 'anon cannot claim');
select ok(not has_function_privilege('authenticated', 'public.take_pairing_token(uuid)', 'execute'), 'authenticated cannot take tokens');
select ok(has_function_privilege('service_role', 'public.take_pairing_token(uuid)', 'execute'), 'service role can');

select * from finish();
rollback;
