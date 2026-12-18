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

-- RLS tests for public.photos and file_scans.photo_id.
-- Personas: admin, agent, crew, owner, co-owner, viewer, another entity's owner, a deactivated
-- investor, an admin of another organization, anonymous and aal1 sessions.
-- Pairing is checked by a deferred constraint trigger; make it fire per statement here.
set constraints all immediate;

-------------------------------------------------------------------------------
-- Reads: clean photos only (admins also see pending ones)
-------------------------------------------------------------------------------
select is(tests.count_as('a0000000-0000-4000-8000-00000000000a', 'select id from public.photos where property_id in (''b0000000-0000-4000-8000-00000000000a'', ''b0000000-0000-4000-8000-00000000000b'')'), 4, 'admin: reads every photo, pending included (this file''s fixtures)');
select is(tests.count_as('a0000000-0000-4000-8000-00000000000b', 'select id from public.photos'), 2, 'agent: reads the clean photos of the assigned deal''s property');
select is(tests.count_as('a0000000-0000-4000-8000-00000000000c', 'select id from public.photos'), 2, 'crew: read the clean photos of the live property only');
select is(tests.count_as('a0000000-0000-4000-8000-00000000000d', 'select id from public.photos'), 2, 'owner: reads the clean photos of their property');
select is(tests.count_as('a0000000-0000-4000-8000-00000000000e', 'select id from public.photos'), 2, 'co-owner: reads the clean photos of their property');
select is(tests.count_as('a0000000-0000-4000-8000-00000000000d', 'select id from public.photos where scan_status <> ''clean'''), 0, 'owner: never sees a pending photo');
select is(tests.count_as('a0000000-0000-4000-8000-00000000000f', 'select id from public.photos'), 0, 'viewer: reads no photos');
select results_eq(
  $$ select tests.visible('a0000000-0000-4000-8000-000000000011', 'select id::text from public.photos') $$,
  $$ values ('f0000000-0000-4000-8000-0000000000b1') $$, 'another entity''s owner: reads only their own property''s photos');
select is(tests.count_as('a0000000-0000-4000-8000-000000000012', 'select id from public.photos'), 0, 'deactivated investor: reads nothing');
select is(tests.count_as('a0000000-0000-4000-8000-000000000010', 'select id from public.photos'), 0, 'admin of another organization: reads nothing');
select is((select alt_text from public.photos where id = 'f0000000-0000-4000-8000-0000000000a1'), 'Before photo: Kitchen', 'alt text is filled from phase and room when left blank');

select tests.login('a0000000-0000-4000-8000-00000000000c', 'aal1');
select is((select count(*)::int from public.photos), 0, 'aal1 crew: reads zero photos');
select throws_ok($$ insert into public.photos (org_id, property_id, phase, source, uploaded_by)
  values ('00000000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8000-00000000000a', 'before', 'crew', 'a0000000-0000-4000-8000-00000000000c') $$,
  '42501', null, 'aal1 crew: cannot upload');
select tests.logout();

select tests.login_anon();
select throws_ok($$ select id from public.photos $$, '42501', null, 'anonymous: cannot read photos');
select tests.logout();

-------------------------------------------------------------------------------
-- Crew upload only to assigned, unexpired properties
-------------------------------------------------------------------------------
select is(tests.error_as('a0000000-0000-4000-8000-00000000000c', $$ insert into public.photos (id, org_id, property_id, scope_item_id, phase, room, source, uploaded_by)
  values ('f0000000-0000-4000-8000-0000000000c1', '00000000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8000-00000000000a', '5c000000-0000-4000-8000-0000000000a2', 'during', 'Bathroom', 'crew', 'a0000000-0000-4000-8000-00000000000c') $$),
  'ok', 'crew: uploads to the live, assigned property');
select results_eq(
  $$ select scan_status::text, quarantine_path, storage_path, is_cover, alt_text from public.photos where id = 'f0000000-0000-4000-8000-0000000000c1' $$,
  $$ values ('pending', 'photos/00000000-0000-4000-8000-000000000001/f0000000-0000-4000-8000-0000000000c1', null::text, false, 'During photo: Bathroom') $$,
  'crew: a new photo starts pending, in quarantine, not curated, with alt text');
select is(tests.error_as('a0000000-0000-4000-8000-00000000000c', $$ insert into public.photos (org_id, property_id, phase, source, uploaded_by)
  values ('00000000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8000-00000000000b', 'before', 'crew', 'a0000000-0000-4000-8000-00000000000c') $$),
  '42501', 'crew: cannot upload to a property whose assignment has expired');
select is(tests.error_as('a0000000-0000-4000-8000-00000000000c', $$ insert into public.photos (org_id, property_id, scope_item_id, phase, source, uploaded_by)
  values ('00000000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8000-00000000000a', '5c000000-0000-4000-8000-0000000000b1', 'before', 'crew', 'a0000000-0000-4000-8000-00000000000c') $$),
  '23503', 'crew: cannot tie a photo to another property''s scope item');
select is(tests.error_as('a0000000-0000-4000-8000-00000000000c', $$ insert into public.photos (org_id, property_id, phase, source, uploaded_by)
  values ('00000000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8000-00000000000a', 'before', 'crew', 'a0000000-0000-4000-8000-00000000000b') $$),
  '42501', 'crew: cannot upload in someone else''s name');
select is(tests.error_as('a0000000-0000-4000-8000-00000000000c', $$ insert into public.photos (org_id, property_id, phase, source, uploaded_by)
  values ('00000000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8000-00000000000a', 'before', 'admin', 'a0000000-0000-4000-8000-00000000000c') $$),
  '42501', 'crew: cannot upload as an admin');
select is(tests.error_as('a0000000-0000-4000-8000-00000000000c', $$ insert into public.photos (org_id, property_id, phase, source, uploaded_by, scan_status, storage_path)
  values ('00000000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8000-00000000000a', 'before', 'crew', 'a0000000-0000-4000-8000-00000000000c', 'clean', 'x.jpg') $$),
  '42501', 'crew: cannot write the scan result or storage path');

-- The same crew member, once the live assignment expires, loses upload access too.
update public.deal_assignments set access_expires_at = now() - interval '1 minute' where id = 'aa000000-0000-4000-8000-000000000002';
select is(tests.error_as('a0000000-0000-4000-8000-00000000000c', $$ insert into public.photos (org_id, property_id, phase, source, uploaded_by)
  values ('00000000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8000-00000000000a', 'after', 'crew', 'a0000000-0000-4000-8000-00000000000c') $$),
  '42501', 'crew: lose upload access the moment the assignment expires');
select is(tests.count_as('a0000000-0000-4000-8000-00000000000c', 'select id from public.photos'), 0, 'crew: read no photos after expiry');
update public.deal_assignments set access_expires_at = now() + interval '30 days' where id = 'aa000000-0000-4000-8000-000000000002';
-- ...and an assignment ended by the nightly job or an admin counts as gone too.
update public.deal_assignments set ended_at = now(), ended_reason = 'removed' where id = 'aa000000-0000-4000-8000-000000000002';
select is(tests.error_as('a0000000-0000-4000-8000-00000000000c', $$ insert into public.photos (org_id, property_id, phase, source, uploaded_by)
  values ('00000000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8000-00000000000a', 'after', 'crew', 'a0000000-0000-4000-8000-00000000000c') $$),
  '42501', 'crew: an ended assignment gives no upload access');
update public.deal_assignments set ended_at = null, ended_reason = null where id = 'aa000000-0000-4000-8000-000000000002';

-------------------------------------------------------------------------------
-- Crew relabel their own photos; nothing else
-------------------------------------------------------------------------------
select is(tests.rows_as('a0000000-0000-4000-8000-00000000000c', $$ update public.photos set room = 'Kitchen and dining', alt_text = 'Kitchen before the remodel' where id = 'f0000000-0000-4000-8000-0000000000a1' $$), 1, 'crew: relabel their own photo');
select is(tests.error_as('a0000000-0000-4000-8000-00000000000c', $$ update public.photos set is_cover = true where id = 'f0000000-0000-4000-8000-0000000000a1' $$), '42501', 'crew: cannot choose the cover');
select is(tests.error_as('a0000000-0000-4000-8000-00000000000c', $$ update public.photos set pair_id = gen_random_uuid() where id = 'f0000000-0000-4000-8000-0000000000a1' $$), '42501', 'crew: cannot pair photos');
select is(tests.error_as('a0000000-0000-4000-8000-00000000000c', $$ update public.photos set scan_status = 'clean' where id = 'f0000000-0000-4000-8000-0000000000c1' $$), '42501', 'crew: cannot mark a photo clean');
select is(tests.rows_as('a0000000-0000-4000-8000-00000000000c', $$ update public.photos set room = 'x' where id = 'f0000000-0000-4000-8000-0000000000b1' $$), 0, 'crew: cannot relabel photos of an expired property');
select is(tests.rows_as('a0000000-0000-4000-8000-00000000000c', $$ delete from public.photos $$), 0, 'crew: cannot delete photos');

-------------------------------------------------------------------------------
-- Investors and agents read only
-------------------------------------------------------------------------------
select is(tests.rows_as('a0000000-0000-4000-8000-00000000000d', $$ update public.photos set room = 'x' $$), 0, 'owner: cannot relabel photos');
select is(tests.rows_as('a0000000-0000-4000-8000-00000000000e', $$ delete from public.photos $$), 0, 'co-owner: cannot delete photos');
select is(tests.rows_as('a0000000-0000-4000-8000-00000000000b', $$ update public.photos set room = 'x' $$), 0, 'agent: cannot relabel photos');
select is(tests.error_as('a0000000-0000-4000-8000-00000000000d', $$ insert into public.photos (org_id, property_id, phase, source, uploaded_by)
  values ('00000000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8000-00000000000a', 'before', 'crew', 'a0000000-0000-4000-8000-00000000000d') $$), '42501', 'owner: cannot upload photos');
select is(tests.error_as('a0000000-0000-4000-8000-00000000000b', $$ insert into public.photos (org_id, property_id, phase, source, uploaded_by)
  values ('00000000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8000-00000000000a', 'before', 'crew', 'a0000000-0000-4000-8000-00000000000b') $$), '42501', 'agent: cannot upload photos');
select is(tests.rows_as('a0000000-0000-4000-8000-000000000010', $$ update public.photos set room = 'x' $$), 0, 'admin of another organization: cannot relabel photos');

-------------------------------------------------------------------------------
-- Admins curate: relabel, cover, pairs, delete
-------------------------------------------------------------------------------
insert into public.photos (id, org_id, property_id, phase, room, alt_text, source, scan_status, storage_path, thumb_path, sha256, uploaded_by) values
  ('f0000000-0000-4000-8000-0000000000a4', '00000000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8000-00000000000a', 'before', 'Bathroom', null, 'crew', 'clean',
   'org1/pa/a4.jpg', 'org1/pa/a4-thumb.jpg', repeat('d', 64), 'a0000000-0000-4000-8000-00000000000c');

select is(tests.rows_as('a0000000-0000-4000-8000-00000000000a', $$ update public.photos set room = 'Kitchen', phase = 'before', alt_text = '' where id = 'f0000000-0000-4000-8000-0000000000a1' $$), 1, 'admin: relabels a photo');
select is((select alt_text from public.photos where id = 'f0000000-0000-4000-8000-0000000000a1'), 'Before photo: Kitchen', 'admin: blank alt text falls back to phase and room');
select is(tests.rows_as('a0000000-0000-4000-8000-00000000000a', $$ update public.photos set is_cover = true where id = 'f0000000-0000-4000-8000-0000000000a2' $$), 1, 'admin: chooses the cover');
select is(tests.error_as('a0000000-0000-4000-8000-00000000000a', $$ update public.photos set is_cover = true where id = 'f0000000-0000-4000-8000-0000000000a1' $$), '23505', 'admin: one cover per property');
select is(tests.error_as('a0000000-0000-4000-8000-00000000000a', $$ update public.photos set is_cover = true where id = 'f0000000-0000-4000-8000-0000000000a3' $$), '23514', 'admin: a pending photo cannot be the cover');

select is(tests.error_as('a0000000-0000-4000-8000-00000000000a', $$ update public.photos set pair_id = '9a000000-0000-4000-8000-000000000001' where id in ('f0000000-0000-4000-8000-0000000000a1', 'f0000000-0000-4000-8000-0000000000a2') $$), 'ok', 'admin: pairs a before and an after photo');
select is(tests.error_as('a0000000-0000-4000-8000-00000000000a', $$ update public.photos set pair_id = '9a000000-0000-4000-8000-000000000001' where id = 'f0000000-0000-4000-8000-0000000000a4' $$), '23505', 'admin: a pair holds one before photo only');
select is(tests.error_as('a0000000-0000-4000-8000-00000000000a', $$ update public.photos set pair_id = '9a000000-0000-4000-8000-000000000002' where id in ('f0000000-0000-4000-8000-0000000000a4', 'f0000000-0000-4000-8000-0000000000b1') $$), '23505', 'admin: two before photos cannot form a pair');
select is(tests.error_as('a0000000-0000-4000-8000-00000000000a', $$ update public.photos set pair_id = '9a000000-0000-4000-8000-000000000001', phase = 'during' where id = 'f0000000-0000-4000-8000-0000000000a2' $$), '23514', 'admin: a paired photo must be before or after');
update public.photos set phase = 'after' where id = 'f0000000-0000-4000-8000-0000000000b1';
select is(tests.error_as('a0000000-0000-4000-8000-00000000000a', $$ update public.photos set pair_id = '9a000000-0000-4000-8000-000000000003' where id in ('f0000000-0000-4000-8000-0000000000a4', 'f0000000-0000-4000-8000-0000000000b1') $$), '23514', 'admin: a pair must show one property');
select is(tests.error_as('a0000000-0000-4000-8000-00000000000a', $$ update public.photos set scan_status = 'clean' where id = 'f0000000-0000-4000-8000-0000000000a3' $$), '42501', 'admin: cannot mark a photo clean (the server does)');
select is(tests.error_as('a0000000-0000-4000-8000-00000000000a', $$ update public.photos set property_id = 'b0000000-0000-4000-8000-00000000000b' where id = 'f0000000-0000-4000-8000-0000000000a4' $$), '42501', 'admin: cannot move a photo to another property');

select tests.login_service_role();
-- The scan pipeline's own writes (it runs as the service role, without the private schema).
select lives_ok($$ update public.photos set scan_status = 'clean', scanned_at = now(), storage_path = 'org1/pa/c1.jpg', thumb_path = 'org1/pa/c1-thumb.jpg',
                     sha256 = repeat('f', 64), width = 2000, height = 1500, size_bytes = 400000, quarantine_path = null
                   where id = 'f0000000-0000-4000-8000-0000000000c1' and scan_status = 'pending' $$, 'server: marks a scanned photo clean and stored');
select is((select scan_status::text from public.photos where id = 'f0000000-0000-4000-8000-0000000000c1'), 'clean', 'server: the photo is clean now');
select lives_ok($$ insert into public.photos (org_id, property_id, phase, room, source, uploaded_by)
                   values ('00000000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8000-00000000000a', 'after', null, 'admin', 'a0000000-0000-4000-8000-00000000000a') $$,
  'server: can insert a photo row, with default alt text');
select throws_ok($$ update public.photos set storage_path = 'other.jpg' where id = 'f0000000-0000-4000-8000-0000000000a4' $$,
  '42501', 'a clean photo''s files cannot be replaced; upload a new photo', 'server: a clean photo''s file cannot be replaced');
select lives_ok($$ insert into public.file_scans (org_id, photo_id, scanner, result, sha256, size_bytes)
  values ('00000000-0000-4000-8000-000000000001', 'f0000000-0000-4000-8000-0000000000a4', 'clamav', 'clean', repeat('d', 64), 1000) $$, 'server: records a photo scan');
select tests.logout();
select is((select alt_text from public.photos where source = 'admin' and property_id = 'b0000000-0000-4000-8000-00000000000a' and room is null), 'After photo: the property', 'server: default alt text without a room');
select throws_ok($$ insert into public.file_scans (org_id, photo_id, document_id, scanner, result)
  values ('00000000-0000-4000-8000-000000000001', 'f0000000-0000-4000-8000-0000000000a4', gen_random_uuid(), 'clamav', 'clean') $$, '23514', null, 'a scan names a document or a photo, not both');
select is(tests.count_as('a0000000-0000-4000-8000-00000000000c', 'select id from public.file_scans'), 0, 'crew: read no scan results');

select is(tests.rows_as('a0000000-0000-4000-8000-00000000000a', $$ delete from public.photos where id = 'f0000000-0000-4000-8000-0000000000a4' $$), 1, 'admin: deletes a photo');
select is((select count(*)::int from public.file_scans where photo_id is null and sha256 = repeat('d', 64)), 1, 'a deleted photo keeps its scan history');

select * from finish();
rollback;
