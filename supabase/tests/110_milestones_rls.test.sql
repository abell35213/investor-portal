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

-- RLS and behaviour tests for milestone_templates, milestone_template_steps, milestones,
-- milestone_events and public.deal_contacts().
-------------------------------------------------------------------------------
-- A new deal copies the default template, in the spec's order
-------------------------------------------------------------------------------
select results_eq(
  $$ select label from public.milestones where deal_id = 'd0000000-0000-4000-8000-00000000000a' order by sort_order $$,
  $$ values ('Reserved (fee and earnest money received)'), ('Financing pre-approved'), ('Under contract'),
            ('Renovation'), ('Leased (tenant placed)'), ('Appraisal'), ('Clear to close'), ('Closed'), ('Managed') $$,
  'a new deal gets the default timeline in order');
select results_eq(
  $$ select status::text from public.milestones where deal_id = 'd0000000-0000-4000-8000-00000000000a' order by sort_order $$,
  $$ values ('done'), ('done'), ('done'), ('current'), ('pending'), ('pending'), ('pending'), ('pending'), ('pending') $$,
  'a deal created in Renovation marks earlier steps done and Renovation current');
select results_eq(
  $$ select stage::text, exited_at is null from public.milestone_events where deal_id = 'd0000000-0000-4000-8000-00000000000a' $$,
  $$ values ('renovation', true) $$,
  'a new deal opens one stage event');

-------------------------------------------------------------------------------
-- Moving the stage records events with the actor, and ends crew access on schedule
-------------------------------------------------------------------------------
-- A second crew member (this file only) whose end date an admin set by hand.
select tests.make_user('a0000000-0000-4000-8000-000000000013', 'crew2@test.local', '00000000-0000-4000-8000-000000000001', 'crew');
insert into public.deal_assignments (id, org_id, deal_id, profile_id, role, access_expires_at, expiry_follows_renovation, created_by)
values ('aa000000-0000-4000-8000-000000000009', '00000000-0000-4000-8000-000000000001', 'd0000000-0000-4000-8000-00000000000a',
        'a0000000-0000-4000-8000-000000000013', 'crew', '2027-06-30 12:00+00', false, 'a0000000-0000-4000-8000-00000000000a');
select tests.login('a0000000-0000-4000-8000-00000000000b', 'aal2');
select is(
  tests.rows_affected($$ update public.deals set stage = 'leased' where id = 'd0000000-0000-4000-8000-00000000000a' $$),
  1, 'agent: moves the assigned deal from Renovation to Leased');
select tests.logout();

select results_eq(
  $$ select stage::text, exited_at is not null, actor_role::text from public.milestone_events
     where deal_id = 'd0000000-0000-4000-8000-00000000000a' order by entered_at, exited_at nulls last $$,
  $$ values ('renovation', true, null), ('leased', false, 'agent') $$,
  'the Renovation event is closed and a Leased event opened by the agent');
select is(
  (select actor_id from public.milestone_events where deal_id = 'd0000000-0000-4000-8000-00000000000a' and exited_at is null),
  'a0000000-0000-4000-8000-00000000000b'::uuid, 'the new event records who moved the stage');
select results_eq(
  $$ select status::text from public.milestones where deal_id = 'd0000000-0000-4000-8000-00000000000a' and stage in ('renovation', 'leased') order by sort_order $$,
  $$ values ('done'), ('current') $$,
  'Renovation is done and Leased is current');
select ok(
  (select completed_on is not null from public.milestones where deal_id = 'd0000000-0000-4000-8000-00000000000a' and stage = 'renovation'),
  'the finished step records its completion date');
select is(
  (select access_expires_at from public.deal_assignments where id = 'aa000000-0000-4000-8000-000000000002'),
  (select entered_at + interval '7 days' from public.milestone_events
    where deal_id = 'd0000000-0000-4000-8000-00000000000a' and stage = 'leased'),
  'crew on the default schedule: access ends 7 days after Renovation is complete');
select is(
  (select access_expires_at from public.deal_assignments where id = 'aa000000-0000-4000-8000-000000000009'),
  '2027-06-30 12:00+00'::timestamptz, 'crew with a hand-set end date: unchanged');

-- Moving back reopens the step.
select tests.login('a0000000-0000-4000-8000-00000000000a', 'aal2');
select is(
  tests.rows_affected($$ update public.deals set stage = 'renovation' where id = 'd0000000-0000-4000-8000-00000000000a' $$),
  1, 'admin: can move a deal back a stage');
select tests.logout();
select results_eq(
  $$ select status::text, completed_on is null from public.milestones where deal_id = 'd0000000-0000-4000-8000-00000000000a' and stage in ('renovation', 'leased') order by sort_order $$,
  $$ values ('current', true), ('pending', true) $$,
  'moving back makes Renovation current again and Leased pending');
select is((select count(*)::int from public.milestone_events where deal_id = 'd0000000-0000-4000-8000-00000000000a' and exited_at is null), 1,
  'exactly one stage event is open');

-------------------------------------------------------------------------------
-- Who reads milestones and events
-------------------------------------------------------------------------------
create function tests.timeline_counts(p_user uuid, p_label text, p_a integer, p_b integer) returns setof text
language plpgsql as $$
begin
  return next is(tests.count_as(p_user, 'select 1 from public.milestones where deal_id = ''d0000000-0000-4000-8000-00000000000a'''),
    p_a, p_label || ': milestones of deal A');
  return next is(tests.count_as(p_user, 'select 1 from public.milestones where deal_id = ''d0000000-0000-4000-8000-00000000000b'''),
    p_b, p_label || ': milestones of deal B');
  return next is(tests.count_as(p_user, 'select 1 from public.milestone_events where deal_id = ''d0000000-0000-4000-8000-00000000000b'''),
    least(p_b, 1), p_label || ': events of deal B');
end $$;
select tests.timeline_counts('a0000000-0000-4000-8000-00000000000a', 'admin', 9, 9);
select tests.timeline_counts('a0000000-0000-4000-8000-00000000000b', 'agent (deal A)', 9, 0);
select tests.timeline_counts('a0000000-0000-4000-8000-00000000000c', 'crew', 0, 0);
select tests.timeline_counts('a0000000-0000-4000-8000-00000000000d', 'owner of A', 9, 0);
select tests.timeline_counts('a0000000-0000-4000-8000-00000000000e', 'co-owner of A', 9, 0);
select tests.timeline_counts('a0000000-0000-4000-8000-00000000000f', 'viewer of B', 0, 9);
select tests.timeline_counts('a0000000-0000-4000-8000-000000000011', 'owner of B', 0, 9);
select tests.timeline_counts('a0000000-0000-4000-8000-000000000012', 'deactivated investor', 0, 0);
select tests.timeline_counts('a0000000-0000-4000-8000-000000000010', 'other-org admin', 0, 0);
select is(tests.count_as('a0000000-0000-4000-8000-00000000000c', 'select 1 from public.milestone_events'), 0,
  'crew: read no stage events');

-------------------------------------------------------------------------------
-- Templates: admins only
-------------------------------------------------------------------------------
select is(tests.count_as('a0000000-0000-4000-8000-00000000000a', 'select 1 from public.milestone_template_steps'), 9,
  'admin: reads the default template''s 9 steps');
select is(tests.count_as('a0000000-0000-4000-8000-00000000000b', 'select 1 from public.milestone_templates'), 0, 'agent: reads no templates');
select is(tests.count_as('a0000000-0000-4000-8000-00000000000c', 'select 1 from public.milestone_templates'), 0, 'crew: read no templates');
select is(tests.count_as('a0000000-0000-4000-8000-00000000000d', 'select 1 from public.milestone_template_steps'), 0, 'owner: reads no template steps');
select is(tests.count_as('a0000000-0000-4000-8000-00000000000e', 'select 1 from public.milestone_template_steps'), 0, 'co-owner: reads no template steps');
select is(tests.count_as('a0000000-0000-4000-8000-00000000000f', 'select 1 from public.milestone_templates'), 0, 'viewer: reads no templates');
select is(tests.count_as('a0000000-0000-4000-8000-000000000010', 'select 1 from public.milestone_templates'), 0, 'other-org admin: reads no templates');

-------------------------------------------------------------------------------
-- Editing milestones: admins only; stage steps are skipped, not deleted
-------------------------------------------------------------------------------
select tests.login('a0000000-0000-4000-8000-00000000000a', 'aal2');
select is(
  tests.rows_affected($$ update public.milestones set due_on = '2027-01-15', label = 'Appraisal (lender ordered)'
                         where deal_id = 'd0000000-0000-4000-8000-00000000000a' and stage = 'appraisal' $$),
  1, 'admin: can change a step''s label and due date');
select lives_ok(
  $$ insert into public.milestones (org_id, deal_id, label, sort_order, responsible)
     values ('00000000-0000-4000-8000-000000000001', 'd0000000-0000-4000-8000-00000000000a',
             'HOA approval', 55, 'company') $$,
  'admin: can add a custom step');
select throws_ok(
  $$ insert into public.milestones (org_id, deal_id, stage, label, sort_order, responsible)
     values ('00000000-0000-4000-8000-000000000001', 'd0000000-0000-4000-8000-00000000000a', 'closed', 'Second close', 85, 'company') $$,
  '42501', null, 'admin: cannot add a second stage step');
select is(tests.rows_affected($$ delete from public.milestones where label = 'HOA approval' $$), 1,
  'admin: can remove a custom step');
select is(tests.rows_affected($$ delete from public.milestones where deal_id = 'd0000000-0000-4000-8000-00000000000a' and stage = 'appraisal' $$), 0,
  'admin: cannot delete a stage step');
select throws_ok(
  $$ insert into public.milestone_events (org_id, deal_id, stage) values ('00000000-0000-4000-8000-000000000001', 'd0000000-0000-4000-8000-00000000000a', 'closed') $$,
  '42501', null, 'admin: cannot write stage events directly');
select throws_ok(
  $$ update public.milestone_events set exited_at = now() $$,
  '42501', null, 'admin: cannot rewrite stage events');
select tests.logout();

create function tests.cannot_edit_timeline(p_user uuid, p_label text) returns setof text
language plpgsql as $$
begin
  perform tests.login(p_user, 'aal2');
  return next is(tests.rows_affected($q$ update public.milestones set label = 'Hacked' $q$), 0,
    p_label || ': cannot edit milestones');
  return next throws_ok(
    $q$ insert into public.milestones (org_id, deal_id, label, sort_order, responsible)
        values ('00000000-0000-4000-8000-000000000001', 'd0000000-0000-4000-8000-00000000000a', 'Fake step', 1, 'investor') $q$,
    '42501', null, p_label || ': cannot add milestones');
  return next is(tests.rows_affected($q$ delete from public.milestones $q$), 0, p_label || ': cannot delete milestones');
  return next is(tests.rows_affected($q$ update public.milestone_template_steps set label = 'Hacked' $q$), 0,
    p_label || ': cannot edit the template');
  perform tests.logout();
end $$;
select tests.cannot_edit_timeline('a0000000-0000-4000-8000-00000000000b', 'agent');
select tests.cannot_edit_timeline('a0000000-0000-4000-8000-00000000000c', 'crew');
select tests.cannot_edit_timeline('a0000000-0000-4000-8000-00000000000d', 'owner');
select tests.cannot_edit_timeline('a0000000-0000-4000-8000-00000000000e', 'co-owner');
select tests.cannot_edit_timeline('a0000000-0000-4000-8000-00000000000f', 'viewer');
select tests.cannot_edit_timeline('a0000000-0000-4000-8000-000000000010', 'other-org admin');

-------------------------------------------------------------------------------
-- Contact card
-------------------------------------------------------------------------------
select results_eq(
  $$ select tests.visible('a0000000-0000-4000-8000-00000000000d', 'select full_name || '' '' || email from public.deal_contacts(''d0000000-0000-4000-8000-00000000000a'')') $$,
  $$ values ('Agent agent@test.local') $$, 'owner of A: sees the agent on their deal');
select results_eq(
  $$ select tests.visible('a0000000-0000-4000-8000-00000000000e', 'select full_name from public.deal_contacts(''d0000000-0000-4000-8000-00000000000a'')') $$,
  $$ values ('Agent') $$, 'co-owner of A: sees the agent on their deal');
select is(tests.count_as('a0000000-0000-4000-8000-00000000000d', 'select * from public.deal_contacts(''d0000000-0000-4000-8000-00000000000b'')'), 0,
  'owner of A: no contacts for entity B''s deal');
select is(tests.count_as('a0000000-0000-4000-8000-00000000000f', 'select * from public.deal_contacts(''d0000000-0000-4000-8000-00000000000a'')'), 0,
  'viewer of B: no contacts for entity A''s deal');
select is(tests.count_as('a0000000-0000-4000-8000-00000000000c', 'select * from public.deal_contacts(''d0000000-0000-4000-8000-00000000000a'')'), 0,
  'crew: no contacts (they cannot read deals)');
select is(tests.count_as('a0000000-0000-4000-8000-000000000010', 'select * from public.deal_contacts(''d0000000-0000-4000-8000-00000000000a'')'), 0,
  'other-org admin: no contacts');
select tests.login('a0000000-0000-4000-8000-00000000000d', 'aal1');
select is((select count(*)::int from public.deal_contacts('d0000000-0000-4000-8000-00000000000a')), 0,
  'aal1 owner: no contacts');
select tests.logout();
select tests.login_anon();
select throws_ok($$ select * from public.deal_contacts('d0000000-0000-4000-8000-00000000000a') $$, '42501', null,
  'anonymous: cannot call deal_contacts');
select throws_ok('select 1 from public.milestones', '42501', null, 'anonymous: cannot read milestones');
select throws_ok('select 1 from public.milestone_events', '42501', null, 'anonymous: cannot read stage events');
select tests.logout();

select tests.login('a0000000-0000-4000-8000-00000000000a', 'aal1');
select is((select count(*)::int from public.milestones), 0, 'aal1 admin: reads zero milestones');
select is((select count(*)::int from public.milestone_templates), 0, 'aal1 admin: reads zero templates');
select is(tests.rows_affected($$ update public.milestones set label = 'x' $$), 0, 'aal1 admin: edits no milestones');
select tests.logout();

select * from finish();
rollback;
