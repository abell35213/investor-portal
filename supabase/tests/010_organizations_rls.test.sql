-- Persona setup below is copied verbatim across the RLS test files (see CLAUDE.md).
begin;
create extension if not exists pgtap with schema extensions;

select plan(26);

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

-- RLS tests for public.organizations.
-- Personas: admin, agent, crew, investor owner, co-owner, viewer, another entity's
-- owner, a deactivated investor, an admin of another organization, anonymous and
-- aal1 (password-only) sessions.
-------------------------------------------------------------------------------
-- Admin (aal2): reads own org only, renames it, nothing else
-------------------------------------------------------------------------------
select tests.login('a0000000-0000-4000-8000-00000000000a', 'aal2');

select results_eq(
  'select id from public.organizations',
  $$ values ('00000000-0000-4000-8000-000000000001'::uuid) $$,
  'admin: sees only their own organization');
select is(
  tests.rows_affected($$ update public.organizations set name = 'Renamed by admin'
                         where id = '00000000-0000-4000-8000-000000000001' $$),
  1, 'admin: can rename their organization');
select throws_ok(
  $$ insert into public.organizations (name) values ('New org') $$,
  '42501', null, 'admin: cannot create organizations');
select throws_ok(
  $$ delete from public.organizations where id = '00000000-0000-4000-8000-000000000001' $$,
  '42501', null, 'admin: cannot delete the organization');
select throws_ok(
  $$ update public.organizations set id = gen_random_uuid()
     where id = '00000000-0000-4000-8000-000000000001' $$,
  '42501', null, 'admin: cannot change columns other than name');

select tests.logout();

-------------------------------------------------------------------------------
-- Every non-admin persona (aal2): reads own org, cannot rename it
-------------------------------------------------------------------------------
create function tests.non_admin_org_checks(p_user uuid, p_label text)
returns setof text language plpgsql as $$
begin
  perform tests.login(p_user, 'aal2');
  return next results_eq(
    'select id from public.organizations',
    $q$ values ('00000000-0000-4000-8000-000000000001'::uuid) $q$,
    p_label || ': sees only their own organization');
  return next is(
    tests.rows_affected($q$ update public.organizations set name = 'hijacked'
                           where id = '00000000-0000-4000-8000-000000000001' $q$),
    0, p_label || ': cannot rename the organization');
  perform tests.logout();
end $$;
grant execute on function tests.non_admin_org_checks(uuid, text) to authenticated;

select tests.non_admin_org_checks('a0000000-0000-4000-8000-00000000000b', 'agent');
select tests.non_admin_org_checks('a0000000-0000-4000-8000-00000000000c', 'crew');
select tests.non_admin_org_checks('a0000000-0000-4000-8000-00000000000d', 'investor owner');
select tests.non_admin_org_checks('a0000000-0000-4000-8000-00000000000e', 'investor co-owner');
select tests.non_admin_org_checks('a0000000-0000-4000-8000-00000000000f', 'investor viewer');
select tests.non_admin_org_checks('a0000000-0000-4000-8000-000000000011', 'other entity owner');

-------------------------------------------------------------------------------
-- Deactivated user: no longer a member, even with a valid aal2 token
-------------------------------------------------------------------------------
select tests.login('a0000000-0000-4000-8000-000000000012', 'aal2');
select is((select count(*)::int from public.organizations), 0,
  'deactivated user: cannot see the organization');
select tests.logout();

-------------------------------------------------------------------------------
-- Admin of a different organization (aal2): sees nothing of ours
-------------------------------------------------------------------------------
select tests.login('a0000000-0000-4000-8000-000000000010', 'aal2');
select is(
  (select count(*)::int from public.organizations where id = '00000000-0000-4000-8000-000000000001'),
  0, 'other-org admin: cannot see our organization');
select is(
  tests.rows_affected($$ update public.organizations set name = 'hijacked'
                         where id = '00000000-0000-4000-8000-000000000001' $$),
  0, 'other-org admin: cannot rename our organization');
select tests.logout();

-------------------------------------------------------------------------------
-- Anonymous: no privileges at all
-------------------------------------------------------------------------------
select tests.login_anon();
select throws_ok('select 1 from public.organizations', '42501', null,
  'anonymous: cannot read organizations');
select throws_ok(
  $$ update public.organizations set name = 'hijacked' $$, '42501', null,
  'anonymous: cannot update organizations');
select tests.logout();

-------------------------------------------------------------------------------
-- aal1 sessions (password only, MFA not completed): blocked even for admins
-------------------------------------------------------------------------------
select tests.login('a0000000-0000-4000-8000-00000000000a', 'aal1');
select is((select count(*)::int from public.organizations), 0,
  'aal1 admin: cannot read organizations');
select is(
  tests.rows_affected($$ update public.organizations set name = 'aal1 rename'
                         where id = '00000000-0000-4000-8000-000000000001' $$),
  0, 'aal1 admin: cannot rename the organization');
select tests.logout();

select tests.login('a0000000-0000-4000-8000-00000000000d', 'aal1');
select is((select count(*)::int from public.organizations), 0,
  'aal1 investor: cannot read organizations');
select tests.logout();

-------------------------------------------------------------------------------
-- Net effect: only the aal2 admin's rename landed
-------------------------------------------------------------------------------
select is(
  (select name from public.organizations where id = '00000000-0000-4000-8000-000000000001'),
  'Renamed by admin', 'only the aal2 admin rename was applied');

select * from finish();
rollback;
