-- Persona setup below is copied verbatim across the RLS test files (see CLAUDE.md).
begin;
create extension if not exists pgtap with schema extensions;

select no_plan();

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

-------------------------------------------------------------------------------
-- Phase 2 fixtures (same block in every Phase 2 RLS test file).
--   property P_A b...0a + deal D_A d...0a: entity A, stage Renovation
--   property P_B b...0b + deal D_B d...0b: entity B, stage Reserved
--   agent a...0b assigned to D_A only; crew a...0c on D_A, access ends in 30 days
--   deal_internal on both deals, with sentinel amounts
-------------------------------------------------------------------------------
insert into public.properties (id, org_id, address_line1, city, county, state, postal_code, beds, baths, sqft, year_built, created_by) values
  ('b0000000-0000-4000-8000-00000000000a', '00000000-0000-4000-8000-000000000001', '101 Magnolia St', 'Birmingham', 'Jefferson', 'AL', '35203', 3, 2, 1400, 1962, 'a0000000-0000-4000-8000-00000000000a'),
  ('b0000000-0000-4000-8000-00000000000b', '00000000-0000-4000-8000-000000000001', '202 Pecan Ave', 'Jackson', 'Hinds', 'MS', '39201', 3, 1.5, 1250, 1958, 'a0000000-0000-4000-8000-00000000000a');

insert into public.deals (id, org_id, property_id, entity_id, stage, reserved_on, contract_price_cents, target_close_date, created_by) values
  ('d0000000-0000-4000-8000-00000000000a', '00000000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8000-00000000000a', 'e0000000-0000-4000-8000-00000000000a', 'renovation', '2026-10-01', 16500000, '2027-02-15', 'a0000000-0000-4000-8000-00000000000a'),
  ('d0000000-0000-4000-8000-00000000000b', '00000000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8000-00000000000b', 'e0000000-0000-4000-8000-00000000000b', 'reserved', '2026-12-01', null, null, 'a0000000-0000-4000-8000-00000000000a');

insert into public.deal_internal (deal_id, org_id, acquisition_price_cents, rehab_budget_cents, rehab_actual_cents, margin_cents, notes, updated_by) values
  ('d0000000-0000-4000-8000-00000000000a', '00000000-0000-4000-8000-000000000001', 98765432, 2345678, 2222222, 3456789, 'internal sentinel A', 'a0000000-0000-4000-8000-00000000000a'),
  ('d0000000-0000-4000-8000-00000000000b', '00000000-0000-4000-8000-000000000001', 87654321, 1234567, null, null, 'internal sentinel B', 'a0000000-0000-4000-8000-00000000000a');

insert into public.deal_assignments (id, org_id, deal_id, profile_id, role, access_expires_at, created_by) values
  ('aa000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000001', 'd0000000-0000-4000-8000-00000000000a', 'a0000000-0000-4000-8000-00000000000b', 'agent', null, 'a0000000-0000-4000-8000-00000000000a'),
  ('aa000000-0000-4000-8000-000000000002', '00000000-0000-4000-8000-000000000001', 'd0000000-0000-4000-8000-00000000000a', 'a0000000-0000-4000-8000-00000000000c', 'crew', now() + interval '30 days', 'a0000000-0000-4000-8000-00000000000a');

-- Run a query as a user (aal2) and return its rows as text.
create function tests.visible(p_user uuid, p_sql text) returns setof text
language plpgsql as $$
begin
  perform tests.login(p_user, 'aal2');
  return query execute p_sql;
  perform tests.logout();
end $$;

-- Count rows of a query as a user (aal2).
create function tests.count_as(p_user uuid, p_sql text) returns integer
language plpgsql as $$
declare n integer;
begin
  perform tests.login(p_user, 'aal2');
  execute format('select count(*)::int from (%s) q', p_sql) into n;
  perform tests.logout();
  return n;
end $$;
grant execute on all functions in schema tests to authenticated;

-- RLS tests for public.deal_assignments, the crew_properties view and
-- public.end_expired_crew_access(). Phase check: crew lose access after expiry.
-------------------------------------------------------------------------------
-- Who sees assignments
-------------------------------------------------------------------------------
select is(tests.count_as('a0000000-0000-4000-8000-00000000000a', 'select 1 from public.deal_assignments where id::text like ''aa000000-%'''), 2,
  'admin: sees every assignment');
select results_eq(
  $$ select tests.visible('a0000000-0000-4000-8000-00000000000b', 'select id::text from public.deal_assignments') $$,
  $$ values ('aa000000-0000-4000-8000-000000000001') $$, 'agent: sees only their own assignment');
select results_eq(
  $$ select tests.visible('a0000000-0000-4000-8000-00000000000c', 'select id::text from public.deal_assignments') $$,
  $$ values ('aa000000-0000-4000-8000-000000000002') $$, 'crew: see only their own assignment');
select is(tests.count_as('a0000000-0000-4000-8000-00000000000d', 'select 1 from public.deal_assignments'), 0, 'owner: sees no assignments');
select is(tests.count_as('a0000000-0000-4000-8000-00000000000e', 'select 1 from public.deal_assignments'), 0, 'co-owner: sees no assignments');
select is(tests.count_as('a0000000-0000-4000-8000-00000000000f', 'select 1 from public.deal_assignments'), 0, 'viewer: sees no assignments');
select is(tests.count_as('a0000000-0000-4000-8000-000000000010', 'select 1 from public.deal_assignments'), 0, 'other-org admin: sees no assignments');

select is(
  (select property_id from public.deal_assignments where id = 'aa000000-0000-4000-8000-000000000002'),
  'b0000000-0000-4000-8000-00000000000a'::uuid, 'an assignment carries its deal''s property, filled by the database');

-------------------------------------------------------------------------------
-- crew_properties: the crew view, without money
-------------------------------------------------------------------------------
select results_eq(
  $$ select tests.visible('a0000000-0000-4000-8000-00000000000c', 'select address_line1 from public.crew_properties') $$,
  $$ values ('101 Magnolia St') $$, 'crew: the view lists their assigned property');
select is_empty(
  $$ select column_name::text from information_schema.columns
     where table_schema = 'public' and table_name = 'crew_properties'
       and column_name ~* '(price|cents|cost|budget|margin|amount|rent|loan)' $$,
  'crew_properties has no money columns');
select is(tests.count_as('a0000000-0000-4000-8000-00000000000c', 'select 1 from public.deal_internal'), 0,
  'crew: zero deal_internal rows');
select is(tests.count_as('a0000000-0000-4000-8000-00000000000b', 'select 1 from public.crew_properties'), 0,
  'agent: the crew view is empty for them');
select is(tests.count_as('a0000000-0000-4000-8000-00000000000d', 'select 1 from public.crew_properties'), 0,
  'owner: the crew view is empty for them');

-------------------------------------------------------------------------------
-- Expiry: access ends the moment access_expires_at passes, before any job runs
-------------------------------------------------------------------------------
update public.deal_assignments set access_expires_at = now() - interval '1 minute'
 where id = 'aa000000-0000-4000-8000-000000000002';
select is(tests.count_as('a0000000-0000-4000-8000-00000000000c', 'select 1 from public.crew_properties'), 0,
  'crew: after expiry, the view is empty');
select is(tests.count_as('a0000000-0000-4000-8000-00000000000c', 'select 1 from public.properties'), 0,
  'crew: after expiry, the property itself is unreadable');

update public.deal_assignments set access_expires_at = now() + interval '1 day'
 where id = 'aa000000-0000-4000-8000-000000000002';
select is(tests.count_as('a0000000-0000-4000-8000-00000000000c', 'select 1 from public.crew_properties'), 1,
  'crew: an extended assignment is visible again');

-- A second, already-expired crew assignment on deal B for the nightly job.
insert into public.deal_assignments (id, org_id, deal_id, profile_id, role, access_expires_at, created_by)
values ('aa000000-0000-4000-8000-000000000003', '00000000-0000-4000-8000-000000000001', 'd0000000-0000-4000-8000-00000000000b',
        'a0000000-0000-4000-8000-00000000000c', 'crew', now() - interval '2 days', 'a0000000-0000-4000-8000-00000000000a');
select results_eq(
  $$ select tests.visible('a0000000-0000-4000-8000-00000000000c', 'select address_line1 from public.properties') $$,
  $$ values ('101 Magnolia St') $$, 'crew: an expired assignment gives no access to its property');

-------------------------------------------------------------------------------
-- The nightly job: service role only
-------------------------------------------------------------------------------
select tests.login('a0000000-0000-4000-8000-00000000000a', 'aal2');
select throws_ok('select * from public.end_expired_crew_access()', '42501', null,
  'admin session: cannot run the expiry job');
select tests.logout();
select tests.login('a0000000-0000-4000-8000-00000000000c', 'aal2');
select throws_ok('select * from public.end_expired_crew_access()', '42501', null,
  'crew session: cannot run the expiry job');
select tests.logout();
select tests.login_anon();
select throws_ok('select * from public.end_expired_crew_access()', '42501', null,
  'anonymous: cannot run the expiry job');
select tests.logout();

select tests.login_service_role();
select results_eq(
  'select assignment_id::text from public.end_expired_crew_access()',
  $$ values ('aa000000-0000-4000-8000-000000000003') $$,
  'service role: the job ends exactly the expired crew assignment');
select is_empty('select assignment_id from public.end_expired_crew_access()',
  'service role: running the job again ends nothing more');
select tests.logout();

select is((select ended_reason from public.deal_assignments where id = 'aa000000-0000-4000-8000-000000000003'),
  'expired', 'the expired assignment is recorded as ended by expiry');
select ok((select ended_at is null from public.deal_assignments where id = 'aa000000-0000-4000-8000-000000000002'),
  'the live crew assignment is untouched');

-- Ending an assignment by hand also ends access, even with time left.
update public.deal_assignments set ended_at = now(), ended_reason = 'removed'
 where id = 'aa000000-0000-4000-8000-000000000002';
select is(tests.count_as('a0000000-0000-4000-8000-00000000000c', 'select 1 from public.crew_properties'), 0,
  'crew: an ended assignment gives no access');
update public.deal_assignments set ended_at = null, ended_reason = null
 where id = 'aa000000-0000-4000-8000-000000000002';

-------------------------------------------------------------------------------
-- Writes
-------------------------------------------------------------------------------
select tests.login('a0000000-0000-4000-8000-00000000000a', 'aal2');
select throws_ok(
  $$ insert into public.deal_assignments (org_id, deal_id, profile_id, role, access_expires_at, created_by)
     values ('00000000-0000-4000-8000-000000000001', 'd0000000-0000-4000-8000-00000000000b',
             'a0000000-0000-4000-8000-00000000000d', 'crew', now() + interval '7 days', 'a0000000-0000-4000-8000-00000000000a') $$,
  '23514', null, 'admin: an investor cannot be assigned as crew');
select throws_ok(
  $$ insert into public.deal_assignments (org_id, deal_id, profile_id, role, access_expires_at, created_by)
     values ('00000000-0000-4000-8000-000000000001', 'd0000000-0000-4000-8000-00000000000b',
             'a0000000-0000-4000-8000-00000000000b', 'crew', now() + interval '7 days', 'a0000000-0000-4000-8000-00000000000a') $$,
  '23514', null, 'admin: an agent cannot be assigned as crew');
select throws_ok(
  $$ insert into public.deal_assignments (org_id, deal_id, profile_id, role, created_by)
     values ('00000000-0000-4000-8000-000000000001', 'd0000000-0000-4000-8000-00000000000b',
             'a0000000-0000-4000-8000-00000000000c', 'crew', 'a0000000-0000-4000-8000-00000000000a') $$,
  '23514', null, 'admin: a crew assignment needs an end date');
select throws_ok(
  $$ insert into public.deal_assignments (org_id, deal_id, property_id, profile_id, role, access_expires_at, created_by)
     values ('00000000-0000-4000-8000-000000000001', 'd0000000-0000-4000-8000-00000000000b', 'b0000000-0000-4000-8000-00000000000a',
             'a0000000-0000-4000-8000-00000000000c', 'crew', now() + interval '7 days', 'a0000000-0000-4000-8000-00000000000a') $$,
  '23503', null, 'admin: a crew assignment cannot name a property other than its deal''s');
select lives_ok(
  $$ insert into public.deal_assignments (org_id, deal_id, property_id, profile_id, role, created_by)
     values ('00000000-0000-4000-8000-000000000001', 'd0000000-0000-4000-8000-00000000000b', 'b0000000-0000-4000-8000-00000000000b',
             'a0000000-0000-4000-8000-00000000000b', 'agent', 'a0000000-0000-4000-8000-00000000000a') $$,
  'admin: can assign an agent');
select is(
  tests.rows_affected($$ update public.deal_assignments set access_expires_at = now() + interval '3 days', expiry_follows_renovation = false
                         where id = 'aa000000-0000-4000-8000-000000000002' $$),
  1, 'admin: can change a crew end date');
select throws_ok(
  $$ update public.deal_assignments set profile_id = 'a0000000-0000-4000-8000-00000000000a' where id = 'aa000000-0000-4000-8000-000000000002' $$,
  '42501', null, 'admin: cannot reassign an existing row to someone else');
select throws_ok($$ delete from public.deal_assignments $$, '42501', null, 'admin: assignments are ended, not deleted');
select tests.logout();

create function tests.cannot_assign(p_user uuid, p_label text) returns setof text
language plpgsql as $$
begin
  perform tests.login(p_user, 'aal2');
  return next throws_ok(
    $q$ insert into public.deal_assignments (org_id, deal_id, profile_id, role, access_expires_at, created_by)
        values ('00000000-0000-4000-8000-000000000001', 'd0000000-0000-4000-8000-00000000000b',
                'a0000000-0000-4000-8000-00000000000c', 'crew', now() + interval '365 days', (select auth.uid())) $q$,
    '42501', null, p_label || ': cannot create assignments');
  return next is(
    tests.rows_affected($q$ update public.deal_assignments set access_expires_at = now() + interval '365 days' $q$),
    0, p_label || ': cannot extend any assignment');
  perform tests.logout();
end $$;
select tests.cannot_assign('a0000000-0000-4000-8000-00000000000b', 'agent');
select tests.cannot_assign('a0000000-0000-4000-8000-00000000000c', 'crew');
select tests.cannot_assign('a0000000-0000-4000-8000-00000000000d', 'owner');
select tests.cannot_assign('a0000000-0000-4000-8000-00000000000e', 'co-owner');
select tests.cannot_assign('a0000000-0000-4000-8000-00000000000f', 'viewer');
select tests.cannot_assign('a0000000-0000-4000-8000-000000000010', 'other-org admin');

-------------------------------------------------------------------------------
-- Anonymous and aal1
-------------------------------------------------------------------------------
select tests.login_anon();
select throws_ok('select 1 from public.deal_assignments', '42501', null, 'anonymous: cannot read assignments');
select throws_ok('select 1 from public.crew_properties', '42501', null, 'anonymous: cannot read the crew view');
select tests.logout();

select tests.login('a0000000-0000-4000-8000-00000000000c', 'aal1');
select is((select count(*)::int from public.crew_properties), 0, 'aal1 crew: the crew view is empty');
select is((select count(*)::int from public.deal_assignments), 0, 'aal1 crew: reads zero assignments');
select tests.logout();
select tests.login('a0000000-0000-4000-8000-00000000000a', 'aal1');
select is((select count(*)::int from public.deal_assignments), 0, 'aal1 admin: reads zero assignments');
select tests.logout();

select * from finish();
rollback;
