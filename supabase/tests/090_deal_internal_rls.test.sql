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

-- RLS tests for public.deal_internal (acquisition price, rehab budget and actual, margin).
-- Phase check: only admins ever read or write it, and nothing exposes it indirectly.
-------------------------------------------------------------------------------
-- Admin: reads and writes
-------------------------------------------------------------------------------
select tests.login('a0000000-0000-4000-8000-00000000000a', 'aal2');
select results_eq(
  $$ select acquisition_price_cents from public.deal_internal where deal_id::text like 'd0000000-%' order by 1 $$,
  $$ values (87654321::bigint), (98765432::bigint) $$,
  'admin: reads internal numbers for every deal');
select is(
  tests.rows_affected($$ update public.deal_internal set rehab_actual_cents = 2300000, updated_by = 'a0000000-0000-4000-8000-00000000000a'
                         where deal_id = 'd0000000-0000-4000-8000-00000000000a' $$),
  1, 'admin: can update internal numbers');
select throws_ok(
  $$ update public.deal_internal set margin_cents = 1, updated_by = 'a0000000-0000-4000-8000-00000000000b'
     where deal_id = 'd0000000-0000-4000-8000-00000000000a' $$,
  '42501', null, 'admin: cannot record someone else as the editor');
select throws_ok(
  $$ delete from public.deal_internal $$, '42501', null, 'admin: cannot delete internal records');
select tests.logout();

-------------------------------------------------------------------------------
-- Every other persona: zero rows, no writes
-------------------------------------------------------------------------------
create function tests.no_internal_access(p_user uuid, p_label text) returns setof text
language plpgsql as $$
begin
  perform tests.login(p_user, 'aal2');
  return next is((select count(*)::int from public.deal_internal), 0, p_label || ': reads zero internal rows');
  return next is(
    (select count(*)::int from public.deal_internal where deal_id = 'd0000000-0000-4000-8000-00000000000a'),
    0, p_label || ': reads zero internal rows by deal id');
  return next throws_ok(
    $q$ insert into public.deal_internal (deal_id, org_id, acquisition_price_cents, updated_by)
        values ('d0000000-0000-4000-8000-00000000000a', '00000000-0000-4000-8000-000000000001', 1, (select auth.uid())) $q$,
    '42501', null, p_label || ': cannot insert internal numbers');
  return next is(
    tests.rows_affected($q$ update public.deal_internal set margin_cents = 0, updated_by = (select auth.uid()) $q$),
    0, p_label || ': cannot update internal numbers');
  perform tests.logout();
end $$;

select tests.no_internal_access('a0000000-0000-4000-8000-00000000000b', 'agent (assigned to deal A)');
select tests.no_internal_access('a0000000-0000-4000-8000-00000000000c', 'crew (assigned to property A)');
select tests.no_internal_access('a0000000-0000-4000-8000-00000000000d', 'owner of A');
select tests.no_internal_access('a0000000-0000-4000-8000-00000000000e', 'co-owner of A');
select tests.no_internal_access('a0000000-0000-4000-8000-00000000000f', 'viewer of B');
select tests.no_internal_access('a0000000-0000-4000-8000-000000000011', 'owner of B');
select tests.no_internal_access('a0000000-0000-4000-8000-000000000012', 'deactivated investor');
select tests.no_internal_access('a0000000-0000-4000-8000-000000000010', 'other-org admin');

-- Internal numbers are untouched by all of the above.
select is((select margin_cents from public.deal_internal where deal_id = 'd0000000-0000-4000-8000-00000000000a'),
  3456789::bigint, 'internal numbers are unchanged after every non-admin attempt');

-------------------------------------------------------------------------------
-- Nothing exposes deal_internal indirectly
-------------------------------------------------------------------------------
select is_empty(
  $$ select distinct v.oid::regclass::text
     from pg_depend d
     join pg_rewrite r on r.oid = d.objid
     join pg_class v on v.oid = r.ev_class
     where d.refobjid = 'public.deal_internal'::regclass and v.oid <> 'public.deal_internal'::regclass $$,
  'no view selects from deal_internal');
select is_empty(
  $$ select n.nspname || '.' || p.proname
     from pg_proc p join pg_namespace n on n.oid = p.pronamespace
     where n.nspname in ('public', 'private')
       and has_function_privilege('authenticated', p.oid, 'execute')
       and p.prosrc ~* '(deal_internal|acquisition_price|rehab_budget|rehab_actual|margin_cents)'
       -- Phase 5: approving an internal closing statement writes the acquisition price. It
       -- refuses everyone but active aal2 admins and returns only a status word
       -- (supabase/tests/230_extraction_approval.test.sql).
       and n.nspname || '.' || p.proname <> 'public.approve_extraction' $$,
  'no function that signed-in users can call reads deal_internal (approve_extraction is admin-only)');
select is_empty(
  $$ select table_name::text || '.' || column_name::text
     from information_schema.columns
     where table_schema = 'public' and table_name <> 'deal_internal'
       and column_name ~ '^(acquisition_price|rehab_budget|rehab_actual|margin)' $$,
  'no other table or view carries an internal money column');
select is_empty(
  $$ select policyname::text from pg_policies
     where schemaname = 'public' and tablename = 'deal_internal' and permissive = 'PERMISSIVE'
       and coalesce(qual, '') || coalesce(with_check, '') !~ 'has_org_role\(.*''admin''' $$,
  'every permissive deal_internal policy is limited to admins');

-------------------------------------------------------------------------------
-- Anonymous and aal1
-------------------------------------------------------------------------------
select tests.login_anon();
select throws_ok('select 1 from public.deal_internal', '42501', null, 'anonymous: cannot read deal_internal');
select tests.logout();

select tests.login('a0000000-0000-4000-8000-00000000000a', 'aal1');
select is((select count(*)::int from public.deal_internal), 0, 'aal1 admin: reads zero internal rows');
select is(
  tests.rows_affected($$ update public.deal_internal set margin_cents = 0, updated_by = 'a0000000-0000-4000-8000-00000000000a' $$),
  0, 'aal1 admin: cannot update internal numbers');
select tests.logout();
select tests.login('a0000000-0000-4000-8000-00000000000d', 'aal1');
select is((select count(*)::int from public.deal_internal), 0, 'aal1 owner: reads zero internal rows');
select tests.logout();

select * from finish();
rollback;
