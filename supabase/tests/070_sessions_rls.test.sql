-- Persona setup below is copied verbatim across the RLS test files (see CLAUDE.md).
begin;
create extension if not exists pgtap with schema extensions;

select plan(31);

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

-- RLS tests for public.user_sessions, public.user_devices and revoke_user_sessions().
insert into public.user_devices (id, org_id, user_id, device_hash) values
  ('de000000-0000-4000-8000-00000000000d', '00000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-00000000000d', repeat('a', 64)),
  ('de000000-0000-4000-8000-00000000000e', '00000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-00000000000e', repeat('b', 64));
insert into public.user_sessions (id, org_id, user_id, device_id, last_seen_at) values
  ('5e000000-0000-4000-8000-0000000000d1', '00000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-00000000000d',
   'de000000-0000-4000-8000-00000000000d', now() - interval '10 minutes'),
  ('5e000000-0000-4000-8000-0000000000d2', '00000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-00000000000d',
   null, now() - interval '10 minutes'),
  ('5e000000-0000-4000-8000-0000000000e1', '00000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-00000000000e',
   'de000000-0000-4000-8000-00000000000e', now() - interval '10 minutes');

-- Owner, acting in session d1
select tests.login('a0000000-0000-4000-8000-00000000000d', 'aal2', '5e000000-0000-4000-8000-0000000000d1');
select is((select count(*)::int from public.user_sessions), 2, 'owner: sees their own sessions only');
select is((select count(*)::int from public.user_devices), 1, 'owner: sees their own devices only');
select is(
  tests.rows_affected($$ update public.user_sessions set last_seen_at = now()
                         where id = '5e000000-0000-4000-8000-0000000000d1' $$),
  1, 'owner: can refresh last_seen_at of the current session');
select is(
  tests.rows_affected($$ update public.user_sessions set last_seen_at = now()
                         where id = '5e000000-0000-4000-8000-0000000000d2' $$),
  0, 'owner: cannot keep a different session of theirs alive');
select is(
  tests.rows_affected($$ update public.user_sessions set last_seen_at = now()
                         where id = '5e000000-0000-4000-8000-0000000000e1' $$),
  0, 'owner: cannot touch another user''s session');
select throws_ok(
  $$ update public.user_sessions set last_seen_at = now() + interval '1 day'
     where id = '5e000000-0000-4000-8000-0000000000d1' $$,
  '42501', null, 'owner: cannot push last_seen_at into the future');
select throws_ok(
  $$ update public.user_sessions set revoked_at = null $$, '42501', null,
  'owner: cannot un-revoke or edit other session columns');
select throws_ok(
  $$ insert into public.user_sessions (id, org_id, user_id)
     values (gen_random_uuid(), '00000000-0000-4000-8000-000000000001', auth.uid()) $$,
  '42501', null, 'owner: cannot create sessions');
select throws_ok(
  $$ insert into public.user_devices (org_id, user_id, device_hash)
     values ('00000000-0000-4000-8000-000000000001', auth.uid(), repeat('c', 64)) $$,
  '42501', null, 'owner: cannot register devices from the client');
select throws_ok(
  $$ select public.revoke_user_sessions('a0000000-0000-4000-8000-00000000000e') $$,
  '42501', null, 'owner: cannot revoke anyone''s sessions');
select tests.logout();

select tests.login('a0000000-0000-4000-8000-00000000000a', 'aal2');
select is((select count(*)::int from public.user_sessions where user_id::text like 'a0000000-%'), 3, 'admin: sees every session in the organization');
select is((select count(*)::int from public.user_devices where user_id::text like 'a0000000-%'), 2, 'admin: sees every device in the organization');
select throws_ok(
  $$ select public.revoke_user_sessions('a0000000-0000-4000-8000-00000000000d') $$,
  '42501', null, 'admin: revokes through the server, not the client');
select tests.logout();

create function tests.sessions_hidden(p_user uuid, p_label text)
returns setof text language plpgsql as $$
begin
  perform tests.login(p_user, 'aal2');
  return next is((select count(*)::int from public.user_sessions where user_id <> auth.uid()), 0,
    p_label || ': sees nobody else''s sessions');
  return next is((select count(*)::int from public.user_devices where user_id <> auth.uid()), 0,
    p_label || ': sees nobody else''s devices');
  perform tests.logout();
end $$;
grant execute on function tests.sessions_hidden(uuid, text) to authenticated;
select tests.sessions_hidden('a0000000-0000-4000-8000-00000000000b', 'agent');
select tests.sessions_hidden('a0000000-0000-4000-8000-00000000000c', 'crew');
select tests.sessions_hidden('a0000000-0000-4000-8000-00000000000e', 'co-owner');
select tests.sessions_hidden('a0000000-0000-4000-8000-00000000000f', 'viewer');
select tests.sessions_hidden('a0000000-0000-4000-8000-000000000010', 'other-org admin');

-- The server ends every session of a user.
select tests.login_service_role();
select lives_ok($$ select public.revoke_user_sessions('a0000000-0000-4000-8000-00000000000d') $$,
  'service role: can revoke a user''s sessions');
select tests.logout();
select is(
  (select count(*)::int from public.user_sessions
   where user_id = 'a0000000-0000-4000-8000-00000000000d' and revoked_at is null),
  0, 'every app session of the user is marked revoked');
select is(
  (select count(*)::int from public.user_sessions
   where user_id = 'a0000000-0000-4000-8000-00000000000e' and revoked_at is null),
  1, 'other users'' sessions are untouched');

select tests.login('a0000000-0000-4000-8000-00000000000d', 'aal2', '5e000000-0000-4000-8000-0000000000d1');
select is(
  tests.rows_affected($$ update public.user_sessions set last_seen_at = now()
                         where id = '5e000000-0000-4000-8000-0000000000d1' $$),
  0, 'owner: a revoked session cannot be kept alive');
select tests.logout();

select tests.login_anon();
select throws_ok('select 1 from public.user_sessions', '42501', null, 'anonymous: cannot read sessions');
select throws_ok($$ select public.revoke_user_sessions('a0000000-0000-4000-8000-00000000000d') $$,
  '42501', null, 'anonymous: cannot revoke sessions');
select tests.logout();

select tests.login('a0000000-0000-4000-8000-00000000000e', 'aal1', '5e000000-0000-4000-8000-0000000000e1');
select is((select count(*)::int from public.user_sessions), 0, 'aal1 co-owner: reads zero sessions');
select is(
  tests.rows_affected($$ update public.user_sessions set last_seen_at = now()
                         where id = '5e000000-0000-4000-8000-0000000000e1' $$),
  0, 'aal1 co-owner: cannot refresh a session');
select tests.logout();

select * from finish();
rollback;
