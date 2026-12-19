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

-- RLS tests for public.scope_items and the scope_item_checklist view.
-- Personas: admin, agent, crew, owner, co-owner, viewer, another entity's owner, a deactivated
-- investor, an admin of another organization, anonymous and aal1 sessions.

-------------------------------------------------------------------------------
-- Who reads which scope items (through the view, as the app does)
-------------------------------------------------------------------------------
select is(tests.count_as('a0000000-0000-4000-8000-00000000000a', 'select id from public.scope_item_checklist where deal_id in (''d0000000-0000-4000-8000-00000000000a'', ''d0000000-0000-4000-8000-00000000000b'')'), 3, 'admin: reads every scope item of the organization (this file''s fixtures)');
select is(tests.count_as('a0000000-0000-4000-8000-00000000000b', 'select id from public.scope_item_checklist'), 2, 'agent: reads the scope of the assigned deal only');
select is(tests.count_as('a0000000-0000-4000-8000-00000000000c', 'select id from public.scope_item_checklist'), 2, 'crew: reads the scope of the live property only (the expired one is gone)');
select is(tests.count_as('a0000000-0000-4000-8000-00000000000d', 'select id from public.scope_item_checklist'), 2, 'owner: reads the scope of their entity''s deal');
select is(tests.count_as('a0000000-0000-4000-8000-00000000000e', 'select id from public.scope_item_checklist'), 2, 'co-owner: reads the scope of their entity''s deal');
select is(tests.count_as('a0000000-0000-4000-8000-00000000000f', 'select id from public.scope_item_checklist'), 0, 'viewer: reads no scope (documents and financials only)');
select is(tests.count_as('a0000000-0000-4000-8000-000000000011', 'select id from public.scope_item_checklist where deal_id = ''d0000000-0000-4000-8000-00000000000a'''), 0, 'another entity''s owner: reads none of entity A''s scope');
select is(tests.count_as('a0000000-0000-4000-8000-000000000011', 'select id from public.scope_item_checklist'), 1, 'owner B: reads their own deal''s scope');
select is(tests.count_as('a0000000-0000-4000-8000-000000000012', 'select id from public.scope_item_checklist'), 0, 'deactivated investor: reads nothing');
select is(tests.count_as('a0000000-0000-4000-8000-000000000010', 'select id from public.scope_item_checklist'), 0, 'admin of another organization: reads nothing');
select is(tests.count_as('a0000000-0000-4000-8000-00000000000d', 'select id from public.scope_items'), 2, 'owner: the table itself gives the same rows as the view');

-------------------------------------------------------------------------------
-- planned_cost_cents never reaches a session, admin included; only the admin function returns it
-------------------------------------------------------------------------------
select hasnt_column('public', 'scope_item_checklist', 'planned_cost_cents', 'the checklist view has no cost column');
select is(tests.error_as('a0000000-0000-4000-8000-00000000000a', 'select planned_cost_cents from public.scope_items'), '42501', 'admin: even admins cannot select the cost column directly');
select is(tests.error_as('a0000000-0000-4000-8000-00000000000b', 'select planned_cost_cents from public.scope_items'), '42501', 'agent: cannot select planned_cost_cents');
select is(tests.error_as('a0000000-0000-4000-8000-00000000000c', 'select planned_cost_cents from public.scope_items'), '42501', 'crew: cannot select planned_cost_cents');
select is(tests.error_as('a0000000-0000-4000-8000-00000000000d', 'select planned_cost_cents from public.scope_items'), '42501', 'owner: cannot select planned_cost_cents');
select is(tests.error_as('a0000000-0000-4000-8000-00000000000e', 'select planned_cost_cents from public.scope_items'), '42501', 'co-owner: cannot select planned_cost_cents');
select is(tests.error_as('a0000000-0000-4000-8000-00000000000f', 'select planned_cost_cents from public.scope_items'), '42501', 'viewer: cannot select planned_cost_cents');
select is(tests.error_as('a0000000-0000-4000-8000-00000000000d', 'select * from public.scope_items'), '42501', 'owner: select * is refused because it would include the cost');
select is(tests.error_as('a0000000-0000-4000-8000-00000000000d', 'select id from public.scope_items order by planned_cost_cents'), '42501', 'owner: cannot sort or filter by the cost either');

select results_eq(
  $$ select tests.visible('a0000000-0000-4000-8000-00000000000a',
       'select planned_cost_cents::text from public.admin_scope_item_costs(''d0000000-0000-4000-8000-00000000000a'')') $$,
  $$ values ('4242424'), ('4343434') $$,
  'admin: reads the planned costs through the admin function');
select is(tests.count_as('a0000000-0000-4000-8000-00000000000b', 'select * from public.admin_scope_item_costs(''d0000000-0000-4000-8000-00000000000a'')'), 0, 'agent: the cost function returns nothing');
select is(tests.count_as('a0000000-0000-4000-8000-00000000000c', 'select * from public.admin_scope_item_costs(''d0000000-0000-4000-8000-00000000000a'')'), 0, 'crew: the cost function returns nothing');
select is(tests.count_as('a0000000-0000-4000-8000-00000000000d', 'select * from public.admin_scope_item_costs(''d0000000-0000-4000-8000-00000000000a'')'), 0, 'owner: the cost function returns nothing');
select is(tests.count_as('a0000000-0000-4000-8000-00000000000e', 'select * from public.admin_scope_item_costs(''d0000000-0000-4000-8000-00000000000a'')'), 0, 'co-owner: the cost function returns nothing');
select is(tests.count_as('a0000000-0000-4000-8000-00000000000f', 'select * from public.admin_scope_item_costs(''d0000000-0000-4000-8000-00000000000b'')'), 0, 'viewer: the cost function returns nothing');
select is(tests.count_as('a0000000-0000-4000-8000-000000000011', 'select * from public.admin_scope_item_costs(''d0000000-0000-4000-8000-00000000000b'')'), 0, 'owner B: the cost function returns nothing for their own deal');
select is(tests.count_as('a0000000-0000-4000-8000-000000000010', 'select * from public.admin_scope_item_costs(''d0000000-0000-4000-8000-00000000000a'')'), 0, 'admin of another organization: the cost function returns nothing');

select tests.login('a0000000-0000-4000-8000-00000000000a', 'aal1');
select is((select count(*)::int from public.admin_scope_item_costs('d0000000-0000-4000-8000-00000000000a')), 0, 'aal1 admin: the cost function returns nothing');
select is((select count(*)::int from public.scope_items), 0, 'aal1 admin: reads zero scope items');
select tests.logout();

select tests.login_anon();
select throws_ok($$ select id from public.scope_item_checklist $$, '42501', null, 'anonymous: cannot read the checklist');
select throws_ok($$ select * from public.admin_scope_item_costs('d0000000-0000-4000-8000-00000000000a') $$, '42501', null, 'anonymous: cannot call the cost function');
select tests.logout();

-------------------------------------------------------------------------------
-- Crew mark progress, nothing else, and only while their access is live
-------------------------------------------------------------------------------
select is(tests.rows_as('a0000000-0000-4000-8000-00000000000c', $$ update public.scope_items set status = 'done' where id = '5c000000-0000-4000-8000-0000000000a1' $$), 1, 'crew: marks a scope item of the live property done');
select ok((select completed_at is not null and completed_by = 'a0000000-0000-4000-8000-00000000000c' from public.scope_items where id = '5c000000-0000-4000-8000-0000000000a1'), 'crew: completion time and person are stamped');
select is(tests.error_as('a0000000-0000-4000-8000-00000000000c', $$ update public.scope_items set status = 'planned' where id = '5c000000-0000-4000-8000-0000000000a1' $$), '42501', 'crew: cannot move an item back to planned');
select is(tests.error_as('a0000000-0000-4000-8000-00000000000c', $$ update public.scope_items set description = 'cheaper' where id = '5c000000-0000-4000-8000-0000000000a2' $$), '42501', 'crew: cannot change the description');
select is(tests.error_as('a0000000-0000-4000-8000-00000000000c', $$ update public.scope_items set planned_cost_cents = 1 where id = '5c000000-0000-4000-8000-0000000000a2' $$), '42501', 'crew: cannot change the cost');
select is(tests.rows_as('a0000000-0000-4000-8000-00000000000c', $$ update public.scope_items set status = 'done' where id = '5c000000-0000-4000-8000-0000000000b1' $$), 0, 'crew: an expired assignment changes nothing');
select is(tests.error_as('a0000000-0000-4000-8000-00000000000c', $$ insert into public.scope_items (org_id, deal_id, room, category, description, created_by)
  values ('00000000-0000-4000-8000-000000000001', 'd0000000-0000-4000-8000-00000000000a', 'Kitchen', 'Paint', 'Paint walls', 'a0000000-0000-4000-8000-00000000000c') $$), '42501', 'crew: cannot add scope items');
select is(tests.rows_as('a0000000-0000-4000-8000-00000000000c', $$ delete from public.scope_items $$), 0, 'crew: cannot delete scope items');

-------------------------------------------------------------------------------
-- Investors and agents read only
-------------------------------------------------------------------------------
select is(tests.rows_as('a0000000-0000-4000-8000-00000000000d', $$ update public.scope_items set status = 'done' $$), 0, 'owner: cannot change scope items');
select is(tests.rows_as('a0000000-0000-4000-8000-00000000000e', $$ update public.scope_items set status = 'done' $$), 0, 'co-owner: cannot change scope items');
select is(tests.rows_as('a0000000-0000-4000-8000-00000000000b', $$ update public.scope_items set status = 'done' $$), 0, 'agent: cannot change scope items');
select is(tests.rows_as('a0000000-0000-4000-8000-00000000000d', $$ delete from public.scope_items $$), 0, 'owner: cannot delete scope items');
select is(tests.error_as('a0000000-0000-4000-8000-00000000000d', $$ insert into public.scope_items (org_id, deal_id, room, category, description, created_by)
  values ('00000000-0000-4000-8000-000000000001', 'd0000000-0000-4000-8000-00000000000a', 'Kitchen', 'Paint', 'Paint walls', 'a0000000-0000-4000-8000-00000000000d') $$), '42501', 'owner: cannot add scope items');
select is(tests.error_as('a0000000-0000-4000-8000-00000000000b', $$ insert into public.scope_items (org_id, deal_id, room, category, description, created_by)
  values ('00000000-0000-4000-8000-000000000001', 'd0000000-0000-4000-8000-00000000000a', 'Kitchen', 'Paint', 'Paint walls', 'a0000000-0000-4000-8000-00000000000b') $$), '42501', 'agent: cannot add scope items');
select is(tests.rows_as('a0000000-0000-4000-8000-000000000010', $$ update public.scope_items set status = 'done' $$), 0, 'admin of another organization: cannot change scope items');

-------------------------------------------------------------------------------
-- Admins manage scope, including the cost
-------------------------------------------------------------------------------
select is(tests.error_as('a0000000-0000-4000-8000-00000000000a', $$ insert into public.scope_items (org_id, deal_id, room, category, description, warranty_months, planned_cost_cents, created_by)
  values ('00000000-0000-4000-8000-000000000001', 'd0000000-0000-4000-8000-00000000000a', 'Kitchen', 'Paint', 'Paint walls', 6, 150000, 'a0000000-0000-4000-8000-00000000000a') $$), 'ok', 'admin: adds a scope item with a planned cost');
select is((select property_id from public.scope_items where description = 'Paint walls'), 'b0000000-0000-4000-8000-00000000000a'::uuid, 'admin: the property is filled from the deal');
select is(tests.error_as('a0000000-0000-4000-8000-00000000000a', $$ insert into public.scope_items (org_id, deal_id, property_id, room, category, description, created_by)
  values ('00000000-0000-4000-8000-000000000001', 'd0000000-0000-4000-8000-00000000000a', 'b0000000-0000-4000-8000-00000000000b', 'Kitchen', 'Paint', 'Wrong house', 'a0000000-0000-4000-8000-00000000000a') $$), '23503', 'admin: a scope item cannot name a property other than its deal''s');
select is(tests.rows_as('a0000000-0000-4000-8000-00000000000a', $$ update public.scope_items set planned_cost_cents = 160000, description = 'Paint all walls' where description = 'Paint walls' $$), 1, 'admin: edits the cost and description');
select is(tests.error_as('a0000000-0000-4000-8000-00000000000a', $$ update public.scope_items set deal_id = 'd0000000-0000-4000-8000-00000000000b' where id = '5c000000-0000-4000-8000-0000000000a2' $$), '42501', 'admin: cannot move a scope item to another deal');
select is(tests.rows_as('a0000000-0000-4000-8000-00000000000a', $$ update public.scope_items set status = 'planned' where id = '5c000000-0000-4000-8000-0000000000a1' $$), 1, 'admin: can move an item back to planned');
select ok((select completed_at is null from public.scope_items where id = '5c000000-0000-4000-8000-0000000000a1'), 'admin: reopening clears the completion stamp');
select is(tests.rows_as('a0000000-0000-4000-8000-00000000000a', $$ delete from public.scope_items where description = 'Paint all walls' $$), 1, 'admin: deletes a scope item');
select is(tests.error_as('a0000000-0000-4000-8000-00000000000a', $$ insert into public.scope_items (org_id, deal_id, room, category, description, created_by)
  values ('00000000-0000-4000-8000-000000000001', 'd0000000-0000-4000-8000-00000000000a', 'Kitchen', 'Paint', 'As someone else', 'a0000000-0000-4000-8000-00000000000b') $$), '42501', 'admin: cannot insert in another person''s name');

-------------------------------------------------------------------------------
-- Server jobs (service role) may update scope items too; the crew-only limits don't apply to them.
-------------------------------------------------------------------------------
select tests.login_service_role();
select lives_ok($$ update public.scope_items set status = 'done' where id = '5c000000-0000-4000-8000-0000000000b1' $$, 'server: can update a scope item');
select throws_ok($$ update public.scope_items set deal_id = 'd0000000-0000-4000-8000-00000000000a' where id = '5c000000-0000-4000-8000-0000000000b1' $$,
  '42501', 'that scope item column cannot be changed', 'server: identity columns still cannot change');
select tests.logout();

select * from finish();
rollback;
