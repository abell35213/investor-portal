-- Persona setup below is copied verbatim across the RLS test files (see CLAUDE.md).
begin;
create extension if not exists pgtap with schema extensions;

select plan(28);

-------------------------------------------------------------------------------
-- Persona setup (same block in every RLS test file; rolled back at the end).
--   org 1 (the real organization):
--     admin      a...0a        agent  a...0b        crew   a...0c
--     owner      a...0d  owner of entity A (LLC)
--     co-owner   a...0e  co-owner of entity A
--     viewer     a...0f  viewer (CPA) of entity B (individual)
--     owner B    a...11  owner of entity B   ("another entity's owner" for A)
--     deactivated a...12 investor, deactivated
--   org 2: outsider admin a...10
-------------------------------------------------------------------------------
create schema tests;
grant usage on schema tests to anon, authenticated, service_role;

-- Act as a signed-in user with the given assurance level ('aal1' or 'aal2').
create function tests.login(p_user uuid, p_aal text, p_session uuid default null) returns void
language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object(
    'sub', p_user, 'role', 'authenticated', 'aud', 'authenticated', 'aal', p_aal,
    'session_id', coalesce(p_session, '5e550000-0000-4000-8000-000000000000'::uuid))::text, true);
  perform set_config('role', 'authenticated', true);
end $$;

create function tests.login_anon() returns void
language plpgsql as $$
begin
  perform set_config('request.jwt.claims', '{"role":"anon"}', true);
  perform set_config('role', 'anon', true);
end $$;

create function tests.login_service_role() returns void
language plpgsql as $$
begin
  perform set_config('request.jwt.claims', '{"role":"service_role"}', true);
  perform set_config('role', 'service_role', true);
end $$;

create function tests.logout() returns void
language plpgsql as $$
begin
  perform set_config('role', 'postgres', true);
  perform set_config('request.jwt.claims', '', true);
end $$;

-- Run a statement as the current role and return how many rows it touched.
create function tests.rows_affected(p_sql text) returns integer
language plpgsql as $$
declare n integer;
begin
  execute p_sql;
  get diagnostics n = row_count;
  return n;
end $$;

grant execute on all functions in schema tests to anon, authenticated, service_role;

-- Create an auth user the way the server does: role and org in app_metadata.
create function tests.make_user(p_id uuid, p_email text, p_org uuid, p_role text) returns void
language plpgsql as $$
begin
  insert into auth.users (id, email, aud, role, raw_app_meta_data, raw_user_meta_data)
  values (p_id, p_email, 'authenticated', 'authenticated',
          jsonb_build_object('org_id', p_org, 'role', p_role, 'full_name', initcap(split_part(p_email, '@', 1))),
          '{}'::jsonb);
end $$;

insert into public.organizations (id, name)
values ('00000000-0000-4000-8000-000000000002', 'Some Other Company');

select tests.make_user('a0000000-0000-4000-8000-00000000000a', 'admin@test.local',    '00000000-0000-4000-8000-000000000001', 'admin');
select tests.make_user('a0000000-0000-4000-8000-00000000000b', 'agent@test.local',    '00000000-0000-4000-8000-000000000001', 'agent');
select tests.make_user('a0000000-0000-4000-8000-00000000000c', 'crew@test.local',     '00000000-0000-4000-8000-000000000001', 'crew');
select tests.make_user('a0000000-0000-4000-8000-00000000000d', 'owner@test.local',    '00000000-0000-4000-8000-000000000001', 'investor');
select tests.make_user('a0000000-0000-4000-8000-00000000000e', 'coowner@test.local',  '00000000-0000-4000-8000-000000000001', 'investor');
select tests.make_user('a0000000-0000-4000-8000-00000000000f', 'viewer@test.local',   '00000000-0000-4000-8000-000000000001', 'investor');
select tests.make_user('a0000000-0000-4000-8000-000000000011', 'ownerb@test.local',   '00000000-0000-4000-8000-000000000001', 'investor');
select tests.make_user('a0000000-0000-4000-8000-000000000012', 'gone@test.local',     '00000000-0000-4000-8000-000000000001', 'investor');
select tests.make_user('a0000000-0000-4000-8000-000000000010', 'outsider@test.local', '00000000-0000-4000-8000-000000000002', 'admin');
update public.profiles set deactivated_at = now() where id = 'a0000000-0000-4000-8000-000000000012';

insert into public.investing_entities (id, org_id, type, legal_name, state, ein_last4, created_by) values
  ('e0000000-0000-4000-8000-00000000000a', '00000000-0000-4000-8000-000000000001', 'llc', 'Entity A LLC', 'AL', '1234', 'a0000000-0000-4000-8000-00000000000a'),
  ('e0000000-0000-4000-8000-00000000000b', '00000000-0000-4000-8000-000000000001', 'individual', 'Entity B', 'MS', null, 'a0000000-0000-4000-8000-00000000000a');

insert into public.entity_members (org_id, entity_id, user_id, role, invited_by, accepted_at) values
  ('00000000-0000-4000-8000-000000000001', 'e0000000-0000-4000-8000-00000000000a', 'a0000000-0000-4000-8000-00000000000d', 'owner',    'a0000000-0000-4000-8000-00000000000a', now()),
  ('00000000-0000-4000-8000-000000000001', 'e0000000-0000-4000-8000-00000000000a', 'a0000000-0000-4000-8000-00000000000e', 'co_owner', 'a0000000-0000-4000-8000-00000000000a', now()),
  ('00000000-0000-4000-8000-000000000001', 'e0000000-0000-4000-8000-00000000000b', 'a0000000-0000-4000-8000-000000000011', 'owner',    'a0000000-0000-4000-8000-00000000000a', now()),
  ('00000000-0000-4000-8000-000000000001', 'e0000000-0000-4000-8000-00000000000b', 'a0000000-0000-4000-8000-00000000000f', 'viewer',   'a0000000-0000-4000-8000-000000000011', now()),
  ('00000000-0000-4000-8000-000000000001', 'e0000000-0000-4000-8000-00000000000b', 'a0000000-0000-4000-8000-000000000012', 'viewer',   'a0000000-0000-4000-8000-00000000000a', now());

-- RLS tests for public.mfa_recovery_codes and public.recovery_events.
insert into public.mfa_recovery_codes (org_id, user_id, code_hash, used_at) values
  ('00000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-00000000000d', 'scrypt$x$1', null),
  ('00000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-00000000000d', 'scrypt$x$2', now()),
  ('00000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-00000000000e', 'scrypt$x$3', null);
insert into public.recovery_events (org_id, user_id, method, verified_by, note) values
  ('00000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-00000000000d', 'admin_phone',
   'a0000000-0000-4000-8000-00000000000a', 'Called number on file'),
  ('00000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-00000000000e', 'recovery_code', null, null);

-- Codes
select tests.login('a0000000-0000-4000-8000-00000000000d', 'aal2');
select is((select count(*)::int from public.mfa_recovery_codes where used_at is null), 1,
  'owner: sees how many of their own codes are left');
select is((select count(*)::int from public.mfa_recovery_codes where user_id <> auth.uid()), 0,
  'owner: sees nobody else''s codes');
select throws_ok('select code_hash from public.mfa_recovery_codes', '42501', null,
  'owner: cannot read code hashes');
select throws_ok(
  $$ insert into public.mfa_recovery_codes (org_id, user_id, code_hash)
     values ('00000000-0000-4000-8000-000000000001', auth.uid(), 'mine') $$,
  '42501', null, 'owner: cannot add recovery codes');
select throws_ok($$ update public.mfa_recovery_codes set used_at = null $$, '42501', null,
  'owner: cannot reset a used code');
select throws_ok($$ delete from public.mfa_recovery_codes $$, '42501', null,
  'owner: cannot delete codes');
select results_eq('select method::text from public.recovery_events', $$ values ('admin_phone') $$,
  'owner: sees their own recovery events');
select throws_ok(
  $$ insert into public.recovery_events (org_id, user_id, method)
     values ('00000000-0000-4000-8000-000000000001', auth.uid(), 'recovery_code') $$,
  '42501', null, 'owner: cannot write recovery events');
select tests.logout();

select tests.login('a0000000-0000-4000-8000-00000000000a', 'aal2');
select is((select count(*)::int from public.mfa_recovery_codes where user_id::text like 'a0000000-%'), 3, 'admin: sees code counts for the organization');
select throws_ok('select code_hash from public.mfa_recovery_codes', '42501', null, 'admin: cannot read code hashes');
select is((select count(*)::int from public.recovery_events), 2, 'admin: sees every recovery event');
select throws_ok(
  $$ insert into public.recovery_events (org_id, user_id, method, verified_by)
     values ('00000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-00000000000b', 'admin_phone', auth.uid()) $$,
  '42501', null, 'admin: recovery events are written by the server, not the client');
select tests.logout();

create function tests.recovery_hidden(p_user uuid, p_label text)
returns setof text language plpgsql as $$
begin
  perform tests.login(p_user, 'aal2');
  return next is((select count(*)::int from public.mfa_recovery_codes), 0, p_label || ': sees no recovery codes');
  return next is((select count(*)::int from public.recovery_events), 0, p_label || ': sees no recovery events');
  perform tests.logout();
end $$;
grant execute on function tests.recovery_hidden(uuid, text) to authenticated;
select tests.recovery_hidden('a0000000-0000-4000-8000-00000000000b', 'agent');
select tests.recovery_hidden('a0000000-0000-4000-8000-00000000000c', 'crew');
select tests.recovery_hidden('a0000000-0000-4000-8000-00000000000f', 'viewer');
select tests.recovery_hidden('a0000000-0000-4000-8000-000000000011', 'other entity owner');
select tests.recovery_hidden('a0000000-0000-4000-8000-000000000010', 'other-org admin');

select tests.login('a0000000-0000-4000-8000-00000000000e', 'aal2');
select is((select count(*)::int from public.mfa_recovery_codes), 1, 'co-owner: sees only their own code');
select tests.logout();

-- An admin-assisted reset must name the admin who verified identity.
select throws_ok(
  $$ insert into public.recovery_events (org_id, user_id, method)
     values ('00000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-00000000000b', 'admin_phone') $$,
  '23514', null, 'an admin-assisted reset records who verified identity');

select tests.login_anon();
select throws_ok('select 1 from public.recovery_events', '42501', null, 'anonymous: cannot read recovery events');
select throws_ok('select id from public.mfa_recovery_codes', '42501', null, 'anonymous: cannot read recovery codes');
select tests.logout();

select tests.login('a0000000-0000-4000-8000-00000000000d', 'aal1');
select is((select count(*)::int from public.mfa_recovery_codes), 0, 'aal1 owner: reads zero codes');
select is((select count(*)::int from public.recovery_events), 0, 'aal1 owner: reads zero recovery events');
select tests.logout();

select * from finish();
rollback;
