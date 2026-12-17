-- RLS tests for public.organizations and public.org_members.
-- Personas: admin, agent, crew, investor owner, co-owner, viewer, a member of
-- another organization, anonymous, and aal1 (password-only) sessions.
--
-- Note: owner / co-owner / viewer are roles on an investing entity, which does
-- not exist yet. At the organization level all three are `investor` members and
-- must behave identically here; entity-level differences are tested with the
-- entity tables.
begin;
create extension if not exists pgtap with schema extensions;

select plan(41);

-------------------------------------------------------------------------------
-- Test helpers (created inside this transaction, rolled back at the end)
-------------------------------------------------------------------------------
create schema tests;
grant usage on schema tests to anon, authenticated;

-- Act as a signed-in user with the given assurance level ('aal1' or 'aal2').
create function tests.login(p_user uuid, p_aal text) returns void
language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object(
    'sub', p_user, 'role', 'authenticated', 'aud', 'authenticated', 'aal', p_aal)::text, true);
  perform set_config('role', 'authenticated', true);
end $$;

create function tests.login_anon() returns void
language plpgsql as $$
begin
  perform set_config('request.jwt.claims', '{"role":"anon"}', true);
  perform set_config('role', 'anon', true);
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

grant execute on all functions in schema tests to anon, authenticated;

-------------------------------------------------------------------------------
-- Fixtures (as postgres)
-------------------------------------------------------------------------------
-- org 1 is the real organization row created by the migration.
insert into public.organizations (id, name)
values ('00000000-0000-4000-8000-000000000002', 'Some Other Company');

insert into auth.users (id, email, aud, role) values
  ('a0000000-0000-4000-8000-00000000000a', 'admin@test.local',    'authenticated', 'authenticated'),
  ('a0000000-0000-4000-8000-00000000000b', 'agent@test.local',    'authenticated', 'authenticated'),
  ('a0000000-0000-4000-8000-00000000000c', 'crew@test.local',     'authenticated', 'authenticated'),
  ('a0000000-0000-4000-8000-00000000000d', 'owner@test.local',    'authenticated', 'authenticated'),
  ('a0000000-0000-4000-8000-00000000000e', 'coowner@test.local',  'authenticated', 'authenticated'),
  ('a0000000-0000-4000-8000-00000000000f', 'viewer@test.local',   'authenticated', 'authenticated'),
  ('a0000000-0000-4000-8000-000000000010', 'outsider@test.local', 'authenticated', 'authenticated');

insert into public.org_members (org_id, user_id, role) values
  ('00000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-00000000000a', 'admin'),
  ('00000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-00000000000b', 'agent'),
  ('00000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-00000000000c', 'crew'),
  ('00000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-00000000000d', 'investor'),
  ('00000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-00000000000e', 'investor'),
  ('00000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-00000000000f', 'investor'),
  ('00000000-0000-4000-8000-000000000002', 'a0000000-0000-4000-8000-000000000010', 'admin');

select is(
  (select count(*)::int from public.organizations where id = '00000000-0000-4000-8000-000000000001'),
  1, 'the migration created the organization row');

-------------------------------------------------------------------------------
-- Admin (aal2): reads own org only, renames it, sees all members, nothing else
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
select is((select count(*)::int from public.org_members), 6,
  'admin: sees every member of their organization and none of the other');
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
select throws_ok(
  $$ insert into public.org_members (org_id, user_id, role)
     values ('00000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-000000000010', 'admin') $$,
  '42501', null, 'admin: cannot add members from the client (server-only)');
select throws_ok(
  $$ update public.org_members set role = 'investor'
     where user_id = 'a0000000-0000-4000-8000-00000000000b' $$,
  '42501', null, 'admin: cannot change member roles from the client (server-only)');

select tests.logout();

-------------------------------------------------------------------------------
-- Agent, crew, investor owner, co-owner, viewer (aal2): read-only, own row only
-------------------------------------------------------------------------------
create function tests.non_admin_member_checks(p_user uuid, p_label text)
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
  return next results_eq(
    'select user_id from public.org_members',
    format('values (%L::uuid)', p_user),
    p_label || ': sees only their own membership row');
  return next throws_ok(
    format($q$ insert into public.org_members (org_id, user_id, role)
               values ('00000000-0000-4000-8000-000000000002', %L, 'admin') $q$, p_user),
    '42501', null, p_label || ': cannot grant themselves a membership');

  perform tests.logout();
end $$;
grant execute on function tests.non_admin_member_checks(uuid, text) to authenticated;

select tests.non_admin_member_checks('a0000000-0000-4000-8000-00000000000b', 'agent');
select tests.non_admin_member_checks('a0000000-0000-4000-8000-00000000000c', 'crew');
select tests.non_admin_member_checks('a0000000-0000-4000-8000-00000000000d', 'investor owner');
select tests.non_admin_member_checks('a0000000-0000-4000-8000-00000000000e', 'investor co-owner');
select tests.non_admin_member_checks('a0000000-0000-4000-8000-00000000000f', 'investor viewer');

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
select is(
  (select count(*)::int from public.org_members where org_id = '00000000-0000-4000-8000-000000000001'),
  0, 'other-org admin: cannot see our members');

select tests.logout();

-------------------------------------------------------------------------------
-- Anonymous: no privileges at all
-------------------------------------------------------------------------------
select tests.login_anon();

select throws_ok('select 1 from public.organizations', '42501', null,
  'anonymous: cannot read organizations');
select throws_ok('select 1 from public.org_members', '42501', null,
  'anonymous: cannot read members');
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
select is((select count(*)::int from public.org_members), 0,
  'aal1 admin: cannot read members');

select tests.logout();

select tests.login('a0000000-0000-4000-8000-00000000000d', 'aal1');

select is((select count(*)::int from public.organizations), 0,
  'aal1 investor: cannot read organizations');
select is((select count(*)::int from public.org_members), 0,
  'aal1 investor: cannot read their own membership');

select tests.logout();

-------------------------------------------------------------------------------
-- Net effect: only the aal2 admin's rename landed
-------------------------------------------------------------------------------
select is(
  (select name from public.organizations where id = '00000000-0000-4000-8000-000000000001'),
  'Renamed by admin', 'only the aal2 admin rename was applied');

select * from finish();
rollback;
