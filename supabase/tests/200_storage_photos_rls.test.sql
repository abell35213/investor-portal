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

-- RLS tests for photo files in storage.objects (bucket property-photos). Objects are readable only
-- through a clean photos row the caller may read; no session role writes; the quarantine copy of
-- an upload is closed to everyone.

insert into storage.objects (bucket_id, name) values
  ('property-photos', 'org1/pa/a1.jpg'), ('property-photos', 'org1/pa/a1-thumb.jpg'),
  ('property-photos', 'org1/pa/a2.jpg'), ('property-photos', 'org1/pa/a2-thumb.jpg'),
  ('property-photos', 'org1/pb/b1.jpg'), ('property-photos', 'org1/pb/b1-thumb.jpg'),
  ('property-photos', 'org1/pa/stray.jpg'),
  ('quarantine', 'photos/00000000-0000-4000-8000-000000000001/f0000000-0000-4000-8000-0000000000a3');

create function tests.photo_objects_as(p_user uuid, p_aal text default 'aal2') returns text
language plpgsql as $$
declare r text;
begin
  perform tests.login(p_user, p_aal);
  select coalesce(string_agg(split_part(name, '/', 3), ',' order by name), '') into r
  from storage.objects
  where (bucket_id = 'property-photos' and name like 'org1/%')
     or (bucket_id = 'quarantine' and name like 'photos/%');
  perform tests.logout();
  return r;
end $$;
grant execute on function tests.photo_objects_as(uuid, text) to authenticated;

select is(tests.photo_objects_as('a0000000-0000-4000-8000-00000000000a'), 'a1-thumb.jpg,a1.jpg,a2-thumb.jpg,a2.jpg,b1-thumb.jpg,b1.jpg',
  'admin: reads files of clean photos only; never a stray file or the quarantine copy');
select is(tests.photo_objects_as('a0000000-0000-4000-8000-00000000000b'), 'a1-thumb.jpg,a1.jpg,a2-thumb.jpg,a2.jpg', 'agent: reads the assigned property''s photo files');
select is(tests.photo_objects_as('a0000000-0000-4000-8000-00000000000c'), 'a1-thumb.jpg,a1.jpg,a2-thumb.jpg,a2.jpg', 'crew: read the live property''s photo files only');
select is(tests.photo_objects_as('a0000000-0000-4000-8000-00000000000d'), 'a1-thumb.jpg,a1.jpg,a2-thumb.jpg,a2.jpg', 'owner: reads their property''s photo files');
select is(tests.photo_objects_as('a0000000-0000-4000-8000-00000000000e'), 'a1-thumb.jpg,a1.jpg,a2-thumb.jpg,a2.jpg', 'co-owner: reads their property''s photo files');
select is(tests.photo_objects_as('a0000000-0000-4000-8000-00000000000f'), '', 'viewer: reads no photo files');
select is(tests.photo_objects_as('a0000000-0000-4000-8000-000000000011'), 'b1-thumb.jpg,b1.jpg', 'another entity''s owner: reads only their own property''s files');
select is(tests.photo_objects_as('a0000000-0000-4000-8000-000000000012'), '', 'deactivated investor: reads no photo files');
select is(tests.photo_objects_as('a0000000-0000-4000-8000-000000000010'), '', 'admin of another organization: reads no photo files');
select is(tests.photo_objects_as('a0000000-0000-4000-8000-00000000000a', 'aal1'), '', 'aal1 admin: reads no photo files');
select is(tests.photo_objects_as('a0000000-0000-4000-8000-00000000000c', 'aal1'), '', 'aal1 crew: read no photo files');

select tests.login_anon();
select is((select count(*)::int from storage.objects where bucket_id = 'property-photos'), 0, 'anonymous: reads no photo files');
select tests.logout();

-- A photo deleted by an admin takes its files out of reach at once.
delete from public.photos where id = 'f0000000-0000-4000-8000-0000000000a2';
select is(tests.photo_objects_as('a0000000-0000-4000-8000-00000000000d'), 'a1-thumb.jpg,a1.jpg', 'owner: a deleted photo''s files are no longer readable');

-- Expired crew lose the files too.
update public.deal_assignments set access_expires_at = now() - interval '1 minute' where id = 'aa000000-0000-4000-8000-000000000002';
select is(tests.photo_objects_as('a0000000-0000-4000-8000-00000000000c'), '', 'crew: read no photo files after the assignment expires');
update public.deal_assignments set access_expires_at = now() + interval '30 days' where id = 'aa000000-0000-4000-8000-000000000002';

-- No session role writes photo files: the server does, after the malware scan.
create function tests.no_photo_object_writes(p_user uuid, p_label text) returns setof text
language plpgsql as $$
begin
  perform tests.login(p_user, 'aal2');
  return next throws_ok(
    $q$ insert into storage.objects (bucket_id, name) values ('property-photos', 'org1/pa/planted.jpg') $q$,
    '42501', null, p_label || ': cannot write a photo file');
  return next throws_ok(
    $q$ insert into storage.objects (bucket_id, name) values ('quarantine', 'photos/planted') $q$,
    '42501', null, p_label || ': cannot write to quarantine directly');
  begin
    update storage.objects set name = 'org1/pa/renamed.jpg' where bucket_id = 'property-photos';
  exception when others then null;
  end;
  begin
    delete from storage.objects where bucket_id in ('property-photos', 'quarantine');
  exception when others then null;
  end;
  perform tests.logout();
  return next is((select count(*)::int from storage.objects
                   where (bucket_id = 'property-photos' and name like 'org1/p_/%.jpg' and name not like '%renamed%')
                      or (bucket_id = 'quarantine' and name like 'photos/%')),
    8, p_label || ': cannot rename or delete photo files');
end $$;
grant execute on function tests.no_photo_object_writes(uuid, text) to authenticated;

select tests.no_photo_object_writes('a0000000-0000-4000-8000-00000000000a', 'admin');
select tests.no_photo_object_writes('a0000000-0000-4000-8000-00000000000b', 'agent');
select tests.no_photo_object_writes('a0000000-0000-4000-8000-00000000000c', 'crew');
select tests.no_photo_object_writes('a0000000-0000-4000-8000-00000000000d', 'owner');
select tests.no_photo_object_writes('a0000000-0000-4000-8000-00000000000e', 'co-owner');
select tests.no_photo_object_writes('a0000000-0000-4000-8000-00000000000f', 'viewer');

select ok(not (select public from storage.buckets where id = 'property-photos'), 'the property-photos bucket is private');
select is((select allowed_mime_types from storage.buckets where id = 'property-photos'), array['image/jpeg'], 'the property-photos bucket takes JPEG only');

select * from finish();
rollback;
