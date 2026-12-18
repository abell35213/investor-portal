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

-- RLS tests for public.properties and public.deals.
-- Phase check: a member of entity A reads ZERO of entity B's deals (and the reverse);
-- agents read only assigned deals; crew read no deals at all.
-------------------------------------------------------------------------------
-- Visibility per persona
-------------------------------------------------------------------------------
select results_eq(
  $$ select tests.visible('a0000000-0000-4000-8000-00000000000a', 'select id::text from public.deals where id::text like ''d0000000-%'' order by 1') $$,
  $$ values ('d0000000-0000-4000-8000-00000000000a'), ('d0000000-0000-4000-8000-00000000000b') $$,
  'admin: sees every deal in the organization');
select results_eq(
  $$ select tests.visible('a0000000-0000-4000-8000-00000000000b', 'select id::text from public.deals') $$,
  $$ values ('d0000000-0000-4000-8000-00000000000a') $$,
  'agent: sees only the deal they are assigned to');
select is(tests.count_as('a0000000-0000-4000-8000-00000000000c', 'select 1 from public.deals'), 0,
  'crew: see no deals (contract price lives there)');
select results_eq(
  $$ select tests.visible('a0000000-0000-4000-8000-00000000000d', 'select id::text from public.deals') $$,
  $$ values ('d0000000-0000-4000-8000-00000000000a') $$,
  'owner of A: sees only entity A''s deal');
select results_eq(
  $$ select tests.visible('a0000000-0000-4000-8000-00000000000e', 'select id::text from public.deals') $$,
  $$ values ('d0000000-0000-4000-8000-00000000000a') $$,
  'co-owner of A: sees only entity A''s deal');
select results_eq(
  $$ select tests.visible('a0000000-0000-4000-8000-00000000000f', 'select id::text from public.deals') $$,
  $$ values ('d0000000-0000-4000-8000-00000000000b') $$,
  'viewer of B: sees only entity B''s deal');
select results_eq(
  $$ select tests.visible('a0000000-0000-4000-8000-000000000011', 'select id::text from public.deals') $$,
  $$ values ('d0000000-0000-4000-8000-00000000000b') $$,
  'owner of B: sees only entity B''s deal');
select is(tests.count_as('a0000000-0000-4000-8000-000000000012', 'select 1 from public.deals'), 0,
  'deactivated investor: sees no deals');
select is(tests.count_as('a0000000-0000-4000-8000-000000000010', 'select 1 from public.deals'), 0,
  'other-org admin: sees no deals');

-- Asking for the other entity's deal by id returns zero rows (the page then 404s).
select is(tests.count_as('a0000000-0000-4000-8000-00000000000d',
  'select 1 from public.deals where id = ''d0000000-0000-4000-8000-00000000000b'''), 0,
  'owner of A: zero rows for entity B''s deal by id');
select is(tests.count_as('a0000000-0000-4000-8000-00000000000e',
  'select 1 from public.deals where id = ''d0000000-0000-4000-8000-00000000000b'''), 0,
  'co-owner of A: zero rows for entity B''s deal by id');
select is(tests.count_as('a0000000-0000-4000-8000-00000000000f',
  'select 1 from public.deals where id = ''d0000000-0000-4000-8000-00000000000a'''), 0,
  'viewer of B: zero rows for entity A''s deal by id');
select is(tests.count_as('a0000000-0000-4000-8000-00000000000b',
  'select 1 from public.deals where id = ''d0000000-0000-4000-8000-00000000000b'''), 0,
  'agent: zero rows for a deal they are not assigned to');

-- properties
select is(tests.count_as('a0000000-0000-4000-8000-00000000000a', 'select 1 from public.properties where id::text like ''b0000000-%'''), 2,
  'admin: sees every property');
select results_eq(
  $$ select tests.visible('a0000000-0000-4000-8000-00000000000b', 'select id::text from public.properties') $$,
  $$ values ('b0000000-0000-4000-8000-00000000000a') $$, 'agent: sees only the assigned deal''s property');
select results_eq(
  $$ select tests.visible('a0000000-0000-4000-8000-00000000000c', 'select id::text from public.properties') $$,
  $$ values ('b0000000-0000-4000-8000-00000000000a') $$, 'crew: sees only the property they are assigned to');
select results_eq(
  $$ select tests.visible('a0000000-0000-4000-8000-00000000000d', 'select id::text from public.properties') $$,
  $$ values ('b0000000-0000-4000-8000-00000000000a') $$, 'owner of A: sees only entity A''s property');
select results_eq(
  $$ select tests.visible('a0000000-0000-4000-8000-00000000000e', 'select id::text from public.properties') $$,
  $$ values ('b0000000-0000-4000-8000-00000000000a') $$, 'co-owner of A: sees only entity A''s property');
select results_eq(
  $$ select tests.visible('a0000000-0000-4000-8000-00000000000f', 'select id::text from public.properties') $$,
  $$ values ('b0000000-0000-4000-8000-00000000000b') $$, 'viewer of B: sees only entity B''s property');
select is(tests.count_as('a0000000-0000-4000-8000-000000000012', 'select 1 from public.properties'), 0,
  'deactivated investor: sees no properties');
select is(tests.count_as('a0000000-0000-4000-8000-000000000010', 'select 1 from public.properties'), 0,
  'other-org admin: sees no properties');

-------------------------------------------------------------------------------
-- Investors and crew cannot write
-------------------------------------------------------------------------------
create function tests.cannot_write_deals(p_user uuid, p_label text) returns setof text
language plpgsql as $$
begin
  perform tests.login(p_user, 'aal2');
  return next throws_ok(
    $q$ insert into public.deals (org_id, property_id, entity_id, created_by)
        values ('00000000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8000-00000000000a',
                'e0000000-0000-4000-8000-00000000000a', (select auth.uid())) $q$,
    '42501', null, p_label || ': cannot create deals');
  return next is(
    tests.rows_affected($q$ update public.deals set stage = 'closed' $q$),
    0, p_label || ': cannot move any deal''s stage');
  return next is(
    tests.rows_affected($q$ update public.deals set contract_price_cents = 1 $q$),
    0, p_label || ': cannot change any deal''s price');
  return next throws_ok(
    $q$ insert into public.properties (org_id, address_line1, city, state, postal_code, created_by)
        values ('00000000-0000-4000-8000-000000000001', '1 Fake St', 'Mobile', 'AL', '36602', (select auth.uid())) $q$,
    '42501', null, p_label || ': cannot create properties');
  return next is(
    tests.rows_affected($q$ update public.properties set city = 'Hacked' $q$),
    0, p_label || ': cannot change properties');
  return next throws_ok($q$ delete from public.deals $q$, '42501', null, p_label || ': cannot delete deals');
  perform tests.logout();
end $$;

select tests.cannot_write_deals('a0000000-0000-4000-8000-00000000000c', 'crew');
select tests.cannot_write_deals('a0000000-0000-4000-8000-00000000000d', 'owner');
select tests.cannot_write_deals('a0000000-0000-4000-8000-00000000000e', 'co-owner');
select tests.cannot_write_deals('a0000000-0000-4000-8000-00000000000f', 'viewer');
select tests.cannot_write_deals('a0000000-0000-4000-8000-000000000010', 'other-org admin');

-------------------------------------------------------------------------------
-- Agent: moves the stage of the assigned deal, nothing else
-------------------------------------------------------------------------------
select tests.login('a0000000-0000-4000-8000-00000000000b', 'aal2');
select is(
  tests.rows_affected($$ update public.deals set stage = 'leased' where id = 'd0000000-0000-4000-8000-00000000000a' $$),
  1, 'agent: can move the stage of the assigned deal');
select throws_ok(
  $$ update public.deals set contract_price_cents = 1 where id = 'd0000000-0000-4000-8000-00000000000a' $$,
  '42501', null, 'agent: cannot change the contract price');
select throws_ok(
  $$ update public.deals set target_close_date = '2030-01-01' where id = 'd0000000-0000-4000-8000-00000000000a' $$,
  '42501', null, 'agent: cannot change the target close date');
select is(
  tests.rows_affected($$ update public.deals set stage = 'closed' where id = 'd0000000-0000-4000-8000-00000000000b' $$),
  0, 'agent: cannot move the stage of an unassigned deal');
select throws_ok(
  $$ insert into public.deals (org_id, property_id, entity_id, created_by)
     values ('00000000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8000-00000000000a',
             'e0000000-0000-4000-8000-00000000000a', 'a0000000-0000-4000-8000-00000000000b') $$,
  '42501', null, 'agent: cannot create deals');
select is(tests.rows_affected($$ update public.properties set city = 'Hacked' $$), 0,
  'agent: cannot change properties');
select tests.logout();

-------------------------------------------------------------------------------
-- Admin: creates and edits; identity columns and deletes are refused
-------------------------------------------------------------------------------
select tests.login('a0000000-0000-4000-8000-00000000000a', 'aal2');
select lives_ok(
  $$ insert into public.properties (org_id, address_line1, city, state, postal_code, created_by)
     values ('00000000-0000-4000-8000-000000000001', '303 Oak Ln', 'Mobile', 'AL', '36602',
             'a0000000-0000-4000-8000-00000000000a') $$,
  'admin: can create a property');
select lives_ok(
  $$ insert into public.deals (org_id, property_id, entity_id, contract_price_cents, created_by)
     values ('00000000-0000-4000-8000-000000000001',
             (select id from public.properties where address_line1 = '303 Oak Ln'), 'e0000000-0000-4000-8000-00000000000b', 15000000,
             'a0000000-0000-4000-8000-00000000000a') $$,
  'admin: can create a deal for an entity');
select throws_ok(
  $$ insert into public.deals (org_id, property_id, entity_id, created_by)
     values ('00000000-0000-4000-8000-000000000001', (select id from public.properties where address_line1 = '303 Oak Ln'),
             'e0000000-0000-4000-8000-00000000000b', 'a0000000-0000-4000-8000-00000000000b') $$,
  '42501', null, 'admin: cannot create a deal in someone else''s name');
select is(
  tests.rows_affected($$ update public.deals set contract_price_cents = 15100000 where contract_price_cents in (15000000, 15100000) $$),
  1, 'admin: can change the contract price');
select throws_ok(
  $$ update public.deals set org_id = '00000000-0000-4000-8000-000000000002' where contract_price_cents in (15000000, 15100000) $$,
  '42501', null, 'admin: cannot move a deal to another organization');
select throws_ok(
  $$ delete from public.deals where contract_price_cents in (15000000, 15100000) $$,
  '42501', null, 'admin: cannot delete deals (retention)');
select throws_ok(
  $$ insert into public.properties (org_id, address_line1, city, state, postal_code, created_by)
     values ('00000000-0000-4000-8000-000000000001', '1 Elsewhere', 'Austin', 'TX', '73301', 'a0000000-0000-4000-8000-00000000000a') $$,
  '23514', null, 'properties are in Alabama or Mississippi');
select tests.logout();

select is(tests.count_as('a0000000-0000-4000-8000-000000000011', 'select 1 from public.deals'), 2,
  'owner of B: now also sees the new entity B deal');
select is(tests.count_as('a0000000-0000-4000-8000-00000000000d', 'select 1 from public.deals'), 1,
  'owner of A: still sees only entity A''s deal');

-------------------------------------------------------------------------------
-- Anonymous and aal1
-------------------------------------------------------------------------------
select tests.login_anon();
select throws_ok('select 1 from public.deals', '42501', null, 'anonymous: cannot read deals');
select throws_ok('select 1 from public.properties', '42501', null, 'anonymous: cannot read properties');
select tests.logout();

select tests.login('a0000000-0000-4000-8000-00000000000a', 'aal1');
select is((select count(*)::int from public.deals), 0, 'aal1 admin: reads zero deals');
select is((select count(*)::int from public.properties), 0, 'aal1 admin: reads zero properties');
select tests.logout();
select tests.login('a0000000-0000-4000-8000-00000000000d', 'aal1');
select is((select count(*)::int from public.deals), 0, 'aal1 owner: reads zero deals');
select is(tests.rows_affected($$ update public.deals set stage = 'closed' $$), 0, 'aal1 owner: changes no deal');
select tests.logout();
select tests.login('a0000000-0000-4000-8000-00000000000b', 'aal1');
select is(tests.rows_affected($$ update public.deals set stage = 'closed' $$), 0, 'aal1 agent: cannot move a stage');
select tests.logout();

select * from finish();
rollback;
