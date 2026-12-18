-- Persona setup below is copied verbatim across the RLS test files (see CLAUDE.md).
begin;
create extension if not exists pgtap with schema extensions;

select plan(37);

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

-- RLS tests for public.profiles and the new-user trigger.
-- Phase check: a user cannot change their own role.
-------------------------------------------------------------------------------
-- New-user trigger: role comes from app_metadata only
-------------------------------------------------------------------------------
insert into auth.users (id, email, aud, role, raw_app_meta_data, raw_user_meta_data)
values ('b0000000-0000-4000-8000-000000000001', 'selfsignup@test.local', 'authenticated', 'authenticated',
        '{"provider":"email"}'::jsonb,
        '{"org_id":"00000000-0000-4000-8000-000000000001","role":"admin"}'::jsonb);
select is_empty(
  $$ select 1 from public.profiles where id = 'b0000000-0000-4000-8000-000000000001' $$,
  'trigger: a user with role only in user_metadata gets no profile (no access)');

update auth.users set raw_user_meta_data = '{"org_id":"00000000-0000-4000-8000-000000000001","role":"admin","x":1}'::jsonb
where id = 'b0000000-0000-4000-8000-000000000001';
select is_empty(
  $$ select 1 from public.profiles where id = 'b0000000-0000-4000-8000-000000000001' $$,
  'trigger: editing user_metadata never creates a profile');

-- The way GoTrue's admin createUser works: insert, then set app_metadata.
update auth.users
set raw_app_meta_data = raw_app_meta_data || '{"org_id":"00000000-0000-4000-8000-000000000001","role":"crew","full_name":"Late Provisioned"}'::jsonb
where id = 'b0000000-0000-4000-8000-000000000001';
select results_eq(
  $$ select role::text, full_name from public.profiles where id = 'b0000000-0000-4000-8000-000000000001' $$,
  $$ values ('crew', 'Late Provisioned') $$,
  'trigger: profile is created when app_metadata first gets org_id and role');

update auth.users
set raw_app_meta_data = raw_app_meta_data || '{"role":"admin"}'::jsonb
where id = 'b0000000-0000-4000-8000-000000000001';
select results_eq(
  $$ select role::text from public.profiles where id = 'b0000000-0000-4000-8000-000000000001' $$,
  $$ values ('crew') $$,
  'trigger: later app_metadata changes never change an existing profile');

insert into auth.users (id, email, aud, role, raw_app_meta_data, raw_user_meta_data)
values ('b0000000-0000-4000-8000-000000000002', 'Mixed@Test.local', 'authenticated', 'authenticated',
        '{"org_id":"00000000-0000-4000-8000-000000000001","role":"investor","full_name":"Mixed Case","phone":"+1 205 555 0100"}'::jsonb,
        '{"role":"admin","org_id":"00000000-0000-4000-8000-000000000002"}'::jsonb);
select results_eq(
  $$ select role::text, org_id, email, full_name, phone from public.profiles
     where id = 'b0000000-0000-4000-8000-000000000002' $$,
  $$ values ('investor', '00000000-0000-4000-8000-000000000001'::uuid, 'mixed@test.local',
             'Mixed Case', '+1 205 555 0100') $$,
  'trigger: role and org come from app_metadata, never user_metadata');

select throws_ok(
  $$ insert into auth.users (id, email, aud, role, raw_app_meta_data)
     values ('b0000000-0000-4000-8000-000000000003', 'badrole@test.local', 'authenticated', 'authenticated',
             '{"org_id":"00000000-0000-4000-8000-000000000001","role":"superuser"}'::jsonb) $$,
  '22023', null, 'trigger: an unknown role is rejected');

-------------------------------------------------------------------------------
-- Visibility per persona (aal2)
-------------------------------------------------------------------------------
create function tests.visible_profiles(p_user uuid) returns setof uuid
language plpgsql as $$
begin
  perform tests.login(p_user, 'aal2');
  return query select id from public.profiles order by id;
  perform tests.logout();
end $$;
grant execute on function tests.visible_profiles(uuid) to authenticated;

select results_eq(
  $$ select tests.visible_profiles('a0000000-0000-4000-8000-00000000000a') $$,
  $$ select id from public.profiles where org_id = '00000000-0000-4000-8000-000000000001' order by id $$,
  'admin: sees every profile in their organization, none outside it');
select results_eq(
  $$ select tests.visible_profiles('a0000000-0000-4000-8000-00000000000b') $$,
  $$ values ('a0000000-0000-4000-8000-00000000000b'::uuid) $$,
  'agent: sees only their own profile');
select results_eq(
  $$ select tests.visible_profiles('a0000000-0000-4000-8000-00000000000c') $$,
  $$ values ('a0000000-0000-4000-8000-00000000000c'::uuid) $$,
  'crew: sees only their own profile');
select results_eq(
  $$ select tests.visible_profiles('a0000000-0000-4000-8000-00000000000d') $$,
  $$ values ('a0000000-0000-4000-8000-00000000000d'::uuid), ('a0000000-0000-4000-8000-00000000000e'::uuid) $$,
  'owner: sees self and their co-owner only');
select results_eq(
  $$ select tests.visible_profiles('a0000000-0000-4000-8000-00000000000e') $$,
  $$ values ('a0000000-0000-4000-8000-00000000000d'::uuid), ('a0000000-0000-4000-8000-00000000000e'::uuid) $$,
  'co-owner: sees self and their owner only');
select results_eq(
  $$ select tests.visible_profiles('a0000000-0000-4000-8000-00000000000f') $$,
  $$ values ('a0000000-0000-4000-8000-00000000000f'::uuid), ('a0000000-0000-4000-8000-000000000011'::uuid),
            ('a0000000-0000-4000-8000-000000000012'::uuid) $$,
  'viewer: sees self and the members of the entity they can view');
select results_eq(
  $$ select tests.visible_profiles('a0000000-0000-4000-8000-000000000010') $$,
  $$ values ('a0000000-0000-4000-8000-000000000010'::uuid) $$,
  'other-org admin: sees only their own organization''s profiles');

-------------------------------------------------------------------------------
-- Updates: only own name and phone
-------------------------------------------------------------------------------
select tests.login('a0000000-0000-4000-8000-00000000000d', 'aal2');
select is(
  tests.rows_affected($$ update public.profiles set full_name = 'Olivia Owner', phone = '205-555-0199'
                         where id = 'a0000000-0000-4000-8000-00000000000d' $$),
  1, 'owner: can update own name and phone');
select throws_ok(
  $$ update public.profiles set role = 'admin' where id = 'a0000000-0000-4000-8000-00000000000d' $$,
  '42501', null, 'owner: CANNOT change their own role');
select throws_ok(
  $$ update public.profiles set org_id = '00000000-0000-4000-8000-000000000002'
     where id = 'a0000000-0000-4000-8000-00000000000d' $$,
  '42501', null, 'owner: cannot change their own organization');
select throws_ok(
  $$ update public.profiles set email = 'new@test.local' where id = 'a0000000-0000-4000-8000-00000000000d' $$,
  '42501', null, 'owner: cannot change their email through profiles');
select throws_ok(
  $$ update public.profiles set deactivated_at = null where id = 'a0000000-0000-4000-8000-00000000000d' $$,
  '42501', null, 'owner: cannot change deactivated_at');
select throws_ok(
  $$ update public.profiles set last_mfa_at = now() where id = 'a0000000-0000-4000-8000-00000000000d' $$,
  '42501', null, 'owner: cannot change last_mfa_at');
select is(
  tests.rows_affected($$ update public.profiles set full_name = 'Hijacked'
                         where id = 'a0000000-0000-4000-8000-00000000000e' $$),
  0, 'owner: cannot update their co-owner''s profile');
select throws_ok(
  $$ insert into public.profiles (id, org_id, full_name, email, role)
     values ('a0000000-0000-4000-8000-00000000000d', '00000000-0000-4000-8000-000000000001', 'x', 'x@test.local', 'admin') $$,
  '42501', null, 'owner: cannot insert profiles');
select throws_ok(
  $$ delete from public.profiles where id = 'a0000000-0000-4000-8000-00000000000d' $$,
  '42501', null, 'owner: cannot delete profiles');
select tests.logout();

create function tests.cannot_change_own_role(p_user uuid, p_label text)
returns setof text language plpgsql as $$
begin
  perform tests.login(p_user, 'aal2');
  return next throws_ok(
    format($q$ update public.profiles set role = 'admin' where id = %L $q$, p_user),
    '42501', null, p_label || ': cannot change their own role');
  perform tests.logout();
end $$;
grant execute on function tests.cannot_change_own_role(uuid, text) to authenticated;

select tests.cannot_change_own_role('a0000000-0000-4000-8000-00000000000b', 'agent');
select tests.cannot_change_own_role('a0000000-0000-4000-8000-00000000000c', 'crew');
select tests.cannot_change_own_role('a0000000-0000-4000-8000-00000000000e', 'co-owner');
select tests.cannot_change_own_role('a0000000-0000-4000-8000-00000000000f', 'viewer');

select tests.login('a0000000-0000-4000-8000-00000000000a', 'aal2');
select throws_ok(
  $$ update public.profiles set role = 'admin' where id = 'a0000000-0000-4000-8000-00000000000b' $$,
  '42501', null, 'admin: cannot change roles from the client (server-only)');
select throws_ok(
  $$ update public.profiles set deactivated_at = now() where id = 'a0000000-0000-4000-8000-00000000000b' $$,
  '42501', null, 'admin: cannot deactivate from the client (server-only)');
select is(
  tests.rows_affected($$ update public.profiles set full_name = 'Renamed'
                         where id = 'a0000000-0000-4000-8000-00000000000b' $$),
  0, 'admin: cannot edit another user''s name from the client');
select tests.logout();

-- Defence in depth: even if a future migration granted UPDATE (role), the guard
-- trigger still refuses (the grant is rolled back with this transaction).
grant update (role) on public.profiles to authenticated;
select tests.login('a0000000-0000-4000-8000-00000000000d', 'aal2');
select throws_ok(
  $$ update public.profiles set role = 'admin' where id = 'a0000000-0000-4000-8000-00000000000d' $$,
  '42501', 'only full_name and phone can be changed by the user',
  'guard trigger: blocks a role change even with a widened grant');
select tests.logout();
revoke update (role) on public.profiles from authenticated;

select is(
  (select role::text from public.profiles where id = 'a0000000-0000-4000-8000-00000000000d'),
  'investor', 'owner''s role is unchanged');

-------------------------------------------------------------------------------
-- Deactivated user: sees only self, cannot edit
-------------------------------------------------------------------------------
select tests.login('a0000000-0000-4000-8000-000000000012', 'aal2');
select results_eq('select id from public.profiles',
  $$ values ('a0000000-0000-4000-8000-000000000012'::uuid) $$,
  'deactivated user: sees only their own profile');
select is(
  tests.rows_affected($$ update public.profiles set full_name = 'Still here'
                         where id = 'a0000000-0000-4000-8000-000000000012' $$),
  0, 'deactivated user: cannot edit their profile');
select tests.logout();

-------------------------------------------------------------------------------
-- Anonymous and aal1
-------------------------------------------------------------------------------
select tests.login_anon();
select throws_ok('select 1 from public.profiles', '42501', null, 'anonymous: cannot read profiles');
select tests.logout();

select tests.login('a0000000-0000-4000-8000-00000000000a', 'aal1');
select is((select count(*)::int from public.profiles), 0, 'aal1 admin: reads zero profiles');
select tests.logout();
select tests.login('a0000000-0000-4000-8000-00000000000d', 'aal1');
select is((select count(*)::int from public.profiles), 0, 'aal1 owner: cannot read even their own profile');
select is(
  tests.rows_affected($$ update public.profiles set full_name = 'aal1 edit'
                         where id = 'a0000000-0000-4000-8000-00000000000d' $$),
  0, 'aal1 owner: cannot update their own profile');
select tests.logout();

select * from finish();
rollback;
