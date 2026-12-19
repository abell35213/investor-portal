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

-------------------------------------------------------------------------------
-- Phase 4 fixtures (same block in every Phase 4 RLS test file).
--   crew a...0c also holds an EXPIRED crew assignment on D_B (property P_B)
--   scope items: S_A1 kitchen + S_A2 bathroom on D_A, S_B1 roof on D_B; sentinel costs 4242424..
--   systems: Y_A roof on P_A, Y_B hvac on P_B
--   photos (written as postgres, i.e. by the server): on P_A clean H_A1 (before, kitchen),
--   clean H_A2 (after, kitchen), pending H_A3; on P_B clean H_B1
-------------------------------------------------------------------------------
insert into public.deal_assignments (id, org_id, deal_id, profile_id, role, access_expires_at, created_by) values
  ('aa000000-0000-4000-8000-000000000003', '00000000-0000-4000-8000-000000000001', 'd0000000-0000-4000-8000-00000000000b', 'a0000000-0000-4000-8000-00000000000c', 'crew', now() - interval '2 days', 'a0000000-0000-4000-8000-00000000000a');

insert into public.scope_items (id, org_id, deal_id, room, category, description, status, warranty_months, planned_cost_cents, sort_order, created_by) values
  ('5c000000-0000-4000-8000-0000000000a1', '00000000-0000-4000-8000-000000000001', 'd0000000-0000-4000-8000-00000000000a', 'Kitchen',  'Cabinets', 'Replace cabinets and counters', 'planned', 12, 4242424, 1, 'a0000000-0000-4000-8000-00000000000a'),
  ('5c000000-0000-4000-8000-0000000000a2', '00000000-0000-4000-8000-000000000001', 'd0000000-0000-4000-8000-00000000000a', 'Bathroom', 'Plumbing', 'New vanity and fixtures',       'in_progress', 24, 4343434, 2, 'a0000000-0000-4000-8000-00000000000a'),
  ('5c000000-0000-4000-8000-0000000000b1', '00000000-0000-4000-8000-000000000001', 'd0000000-0000-4000-8000-00000000000b', 'Exterior', 'Roof',     'Replace roof shingles',         'planned', 120, 4444444, 1, 'a0000000-0000-4000-8000-00000000000a');

insert into public.property_systems (id, org_id, property_id, system, install_year, make_model, warranty_expires_at, updated_by) values
  ('57000000-0000-4000-8000-0000000000a1', '00000000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8000-00000000000a', 'roof', 2026, 'GAF Timberline', '2036-11-30', 'a0000000-0000-4000-8000-00000000000a'),
  ('57000000-0000-4000-8000-0000000000b1', '00000000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8000-00000000000b', 'hvac', 2019, 'Trane XR14',     '2029-06-01', 'a0000000-0000-4000-8000-00000000000a');

insert into public.photos (id, org_id, property_id, scope_item_id, phase, room, alt_text, source, scan_status, storage_path, thumb_path, sha256, uploaded_by) values
  ('f0000000-0000-4000-8000-0000000000a1', '00000000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8000-00000000000a', '5c000000-0000-4000-8000-0000000000a1', 'before', 'Kitchen', null, 'crew', 'clean',
   'org1/pa/a1.jpg', 'org1/pa/a1-thumb.jpg', repeat('a', 64), 'a0000000-0000-4000-8000-00000000000c'),
  ('f0000000-0000-4000-8000-0000000000a2', '00000000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8000-00000000000a', '5c000000-0000-4000-8000-0000000000a1', 'after', 'Kitchen', 'New cabinets', 'crew', 'clean',
   'org1/pa/a2.jpg', 'org1/pa/a2-thumb.jpg', repeat('b', 64), 'a0000000-0000-4000-8000-00000000000c'),
  ('f0000000-0000-4000-8000-0000000000a3', '00000000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8000-00000000000a', null, 'during', 'Bathroom', null, 'crew', 'pending',
   null, null, null, 'a0000000-0000-4000-8000-00000000000c'),
  ('f0000000-0000-4000-8000-0000000000b1', '00000000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8000-00000000000b', null, 'before', 'Exterior', null, 'crew', 'clean',
   'org1/pb/b1.jpg', 'org1/pb/b1-thumb.jpg', repeat('c', 64), 'a0000000-0000-4000-8000-00000000000c');

-- Run a statement as a user (aal2) and return how many rows it touched.
create function tests.rows_as(p_user uuid, p_sql text) returns integer
language plpgsql as $$
declare n integer;
begin
  perform tests.login(p_user, 'aal2');
  execute p_sql;
  get diagnostics n = row_count;
  perform tests.logout();
  return n;
end $$;

-- Run a statement as a user (aal2) and return the SQLSTATE it raised, or 'ok'.
create function tests.error_as(p_user uuid, p_sql text) returns text
language plpgsql as $$
begin
  perform tests.login(p_user, 'aal2');
  begin
    execute p_sql;
  exception when others then
    perform tests.logout();
    return sqlstate;
  end;
  perform tests.logout();
  return 'ok';
end $$;
grant execute on all functions in schema tests to anon, authenticated, service_role;

-- RLS tests for public.property_systems.
-- Personas: admin, agent, crew, owner, co-owner, viewer, another entity's owner, a deactivated
-- investor, an admin of another organization, anonymous and aal1 sessions.

-- A warranty document of entity A's deal, for the warranty_doc_id link.
insert into public.documents (id, org_id, entity_id, deal_id, doc_type, audience, source, file_name, mime_type, size_bytes, version_group_id, uploaded_by)
values ('dc000000-0000-4000-8000-0000000000a1', '00000000-0000-4000-8000-000000000001', 'e0000000-0000-4000-8000-00000000000a', 'd0000000-0000-4000-8000-00000000000a',
        'other', 'investor', 'admin', 'roof-warranty.pdf', 'application/pdf', 1000, 'dc000000-0000-4000-8000-0000000000a1', 'a0000000-0000-4000-8000-00000000000a');

-------------------------------------------------------------------------------
-- Reads
-------------------------------------------------------------------------------
select is(tests.count_as('a0000000-0000-4000-8000-00000000000a', 'select id from public.property_systems where property_id in (''b0000000-0000-4000-8000-00000000000a'', ''b0000000-0000-4000-8000-00000000000b'')'), 2, 'admin: reads every system (this file''s fixtures)');
select is(tests.count_as('a0000000-0000-4000-8000-00000000000b', 'select id from public.property_systems'), 1, 'agent: reads the systems of the assigned deal''s property');
select is(tests.count_as('a0000000-0000-4000-8000-00000000000c', 'select id from public.property_systems'), 0, 'crew: read no systems');
select is(tests.count_as('a0000000-0000-4000-8000-00000000000d', 'select id from public.property_systems'), 1, 'owner: reads their property''s systems');
select is(tests.count_as('a0000000-0000-4000-8000-00000000000e', 'select id from public.property_systems'), 1, 'co-owner: reads their property''s systems');
select is(tests.count_as('a0000000-0000-4000-8000-00000000000f', 'select id from public.property_systems'), 0, 'viewer: reads no systems');
select results_eq(
  $$ select tests.visible('a0000000-0000-4000-8000-000000000011', 'select system::text from public.property_systems') $$,
  $$ values ('hvac') $$, 'another entity''s owner: reads only their own property''s systems');
select is(tests.count_as('a0000000-0000-4000-8000-000000000012', 'select id from public.property_systems'), 0, 'deactivated investor: reads nothing');
select is(tests.count_as('a0000000-0000-4000-8000-000000000010', 'select id from public.property_systems'), 0, 'admin of another organization: reads nothing');

select tests.login('a0000000-0000-4000-8000-00000000000a', 'aal1');
select is((select count(*)::int from public.property_systems), 0, 'aal1 admin: reads zero systems');
select is(tests.rows_affected($$ update public.property_systems set notes = 'x' $$), 0, 'aal1 admin: changes nothing');
select tests.logout();

select tests.login_anon();
select throws_ok($$ select id from public.property_systems $$, '42501', null, 'anonymous: cannot read systems');
select tests.logout();

-------------------------------------------------------------------------------
-- Writes: admins only
-------------------------------------------------------------------------------
select is(tests.error_as('a0000000-0000-4000-8000-00000000000a', $$ insert into public.property_systems (org_id, property_id, system, install_year, warranty_expires_at, updated_by)
  values ('00000000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8000-00000000000a', 'water_heater', 2026, '2032-12-01', 'a0000000-0000-4000-8000-00000000000a') $$), 'ok', 'admin: adds a system');
select is(tests.rows_as('a0000000-0000-4000-8000-00000000000a', $$ update public.property_systems set warranty_doc_id = 'dc000000-0000-4000-8000-0000000000a1', updated_by = 'a0000000-0000-4000-8000-00000000000a'
  where id = '57000000-0000-4000-8000-0000000000a1' $$), 1, 'admin: links the warranty document');
select is(tests.error_as('a0000000-0000-4000-8000-00000000000a', $$ update public.property_systems set property_id = 'b0000000-0000-4000-8000-00000000000b', updated_by = 'a0000000-0000-4000-8000-00000000000a'
  where id = '57000000-0000-4000-8000-0000000000a1' $$), '42501', 'admin: cannot move a system to another property');
select is(tests.error_as('a0000000-0000-4000-8000-00000000000a', $$ update public.property_systems set install_year = 1700, updated_by = 'a0000000-0000-4000-8000-00000000000a' where id = '57000000-0000-4000-8000-0000000000a1' $$), '23514', 'admin: implausible install years are refused');
select is(tests.rows_as('a0000000-0000-4000-8000-00000000000a', $$ delete from public.property_systems where system = 'water_heater' $$), 1, 'admin: deletes a system');

select is(tests.error_as('a0000000-0000-4000-8000-00000000000b', $$ insert into public.property_systems (org_id, property_id, system, updated_by)
  values ('00000000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8000-00000000000a', 'other', 'a0000000-0000-4000-8000-00000000000b') $$), '42501', 'agent: cannot add systems');
select is(tests.error_as('a0000000-0000-4000-8000-00000000000c', $$ insert into public.property_systems (org_id, property_id, system, updated_by)
  values ('00000000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8000-00000000000a', 'other', 'a0000000-0000-4000-8000-00000000000c') $$), '42501', 'crew: cannot add systems');
select is(tests.error_as('a0000000-0000-4000-8000-00000000000d', $$ insert into public.property_systems (org_id, property_id, system, updated_by)
  values ('00000000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8000-00000000000a', 'other', 'a0000000-0000-4000-8000-00000000000d') $$), '42501', 'owner: cannot add systems');
select is(tests.rows_as('a0000000-0000-4000-8000-00000000000b', $$ update public.property_systems set notes = 'x', updated_by = 'a0000000-0000-4000-8000-00000000000b' $$), 0, 'agent: cannot change systems');
select is(tests.rows_as('a0000000-0000-4000-8000-00000000000d', $$ update public.property_systems set notes = 'x', updated_by = 'a0000000-0000-4000-8000-00000000000d' $$), 0, 'owner: cannot change systems');
select is(tests.rows_as('a0000000-0000-4000-8000-00000000000e', $$ delete from public.property_systems $$), 0, 'co-owner: cannot delete systems');
select is(tests.rows_as('a0000000-0000-4000-8000-000000000010', $$ delete from public.property_systems $$), 0, 'admin of another organization: cannot delete systems');

select * from finish();
rollback;
