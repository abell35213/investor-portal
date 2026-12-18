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

-------------------------------------------------------------------------------
-- Phase 3 fixtures (same block in every Phase 3 RLS test file).
--   requests: c...01 open W-9 for entity A (no deal); c...02 open appraisal on D_B;
--             c...03 submitted inspection on D_A
--   documents (dc...NN), all on D_A / entity A unless noted:
--     01 investor appraisal, clean, visible        02 INTERNAL closing statement, clean
--     03 investor inspection, pending, visible     04 investor insurance, infected, visible
--     05 investor lease, clean, hidden             06 investor W-9, entity A (no deal), clean, visible
--     07 investor W-9, entity B, clean, visible    08 investor appraisal on D_B, clean, visible
--     09 lender appraisal, clean
--   storage objects for 01, 02, 03, 04, 05 and a quarantine copy of 03
-------------------------------------------------------------------------------
insert into public.document_requests (id, org_id, entity_id, deal_id, doc_type, instructions, requested_by) values
  ('c0000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000001', 'e0000000-0000-4000-8000-00000000000a', null, 'w9', 'Cover all but the last 4 digits.', 'a0000000-0000-4000-8000-00000000000a'),
  ('c0000000-0000-4000-8000-000000000002', '00000000-0000-4000-8000-000000000001', 'e0000000-0000-4000-8000-00000000000b', 'd0000000-0000-4000-8000-00000000000b', 'appraisal', null, 'a0000000-0000-4000-8000-00000000000a'),
  ('c0000000-0000-4000-8000-000000000003', '00000000-0000-4000-8000-000000000001', 'e0000000-0000-4000-8000-00000000000a', 'd0000000-0000-4000-8000-00000000000a', 'inspection', null, 'a0000000-0000-4000-8000-00000000000a');
update public.document_requests set status = 'submitted' where id = 'c0000000-0000-4000-8000-000000000003';

-- Insert a document as the server would (the insert trigger starts it pending), then set
-- its scan result, path and visibility the way the upload pipeline does.
create function tests.make_doc(p_id uuid, p_entity uuid, p_deal uuid, p_type public.document_type,
                               p_audience public.document_audience, p_status public.scan_status,
                               p_visible boolean, p_path text, p_request uuid default null)
returns void language plpgsql as $$
begin
  insert into public.documents (id, org_id, entity_id, deal_id, request_id, doc_type, audience, source, file_name,
                                mime_type, size_bytes, uploaded_by)
  values (p_id, '00000000-0000-4000-8000-000000000001', p_entity, p_deal, p_request, p_type, p_audience, 'admin',
          p_type::text || '.pdf', 'application/pdf', 1000, 'a0000000-0000-4000-8000-00000000000a');
  update public.documents
     set scan_status = p_status,
         storage_path = p_path,
         sha256 = case when p_path is null then null else repeat('a', 64) end,
         visible_to_investor = p_visible
   where id = p_id;
end $$;

select tests.make_doc('dc000000-0000-4000-8000-000000000001', 'e0000000-0000-4000-8000-00000000000a', 'd0000000-0000-4000-8000-00000000000a', 'appraisal', 'investor', 'clean', true, 'org/a/dc01.pdf');
select tests.make_doc('dc000000-0000-4000-8000-000000000002', 'e0000000-0000-4000-8000-00000000000a', 'd0000000-0000-4000-8000-00000000000a', 'closing_statement', 'internal', 'clean', false, 'org/a/dc02.pdf');
select tests.make_doc('dc000000-0000-4000-8000-000000000003', 'e0000000-0000-4000-8000-00000000000a', 'd0000000-0000-4000-8000-00000000000a', 'inspection', 'investor', 'pending', true, 'org/a/dc03.pdf');
select tests.make_doc('dc000000-0000-4000-8000-000000000004', 'e0000000-0000-4000-8000-00000000000a', 'd0000000-0000-4000-8000-00000000000a', 'insurance', 'investor', 'infected', true, 'org/a/dc04.pdf');
select tests.make_doc('dc000000-0000-4000-8000-000000000005', 'e0000000-0000-4000-8000-00000000000a', 'd0000000-0000-4000-8000-00000000000a', 'lease', 'investor', 'clean', false, 'org/a/dc05.pdf');
select tests.make_doc('dc000000-0000-4000-8000-000000000006', 'e0000000-0000-4000-8000-00000000000a', null, 'w9', 'investor', 'clean', true, 'org/a/dc06.pdf', 'c0000000-0000-4000-8000-000000000001');
select tests.make_doc('dc000000-0000-4000-8000-000000000007', 'e0000000-0000-4000-8000-00000000000b', null, 'w9', 'investor', 'clean', true, 'org/b/dc07.pdf');
select tests.make_doc('dc000000-0000-4000-8000-000000000008', 'e0000000-0000-4000-8000-00000000000b', 'd0000000-0000-4000-8000-00000000000b', 'appraisal', 'investor', 'clean', true, 'org/b/dc08.pdf');
select tests.make_doc('dc000000-0000-4000-8000-000000000009', 'e0000000-0000-4000-8000-00000000000a', 'd0000000-0000-4000-8000-00000000000a', 'appraisal', 'lender', 'clean', false, 'org/a/dc09.pdf');

insert into storage.objects (bucket_id, name) values
  ('investor-docs', 'org/a/dc01.pdf'),
  ('internal-docs', 'org/a/dc02.pdf'),
  ('investor-docs', 'org/a/dc03.pdf'),
  ('investor-docs', 'org/a/dc04.pdf'),
  ('investor-docs', 'org/a/dc05.pdf'),
  ('quarantine', '00000000-0000-4000-8000-000000000001/dc000000-0000-4000-8000-000000000003');

-- Ids (as text) of fixture documents a user sees, in order.
create function tests.doc_ids_as(p_user uuid) returns text
language plpgsql as $$
declare r text;
begin
  perform tests.login(p_user, 'aal2');
  select coalesce(string_agg(right(id::text, 2), ',' order by id), '') into r
  from public.documents where id::text like 'dc000000-%';
  perform tests.logout();
  return r;
end $$;
grant execute on all functions in schema tests to authenticated;

-- RLS tests for document files in storage.objects. Phase check: internal files are unreachable
-- for every investor role; unscanned or infected files can't be read (so no signed URL can be
-- made for them); the quarantine bucket is closed to every signed-in user.

create function tests.objects_as(p_user uuid, p_aal text default 'aal2') returns text
language plpgsql as $$
declare r text;
begin
  perform tests.login(p_user, p_aal);
  select coalesce(string_agg(bucket_id || ':' || coalesce(nullif(split_part(name, '/', 3), ''), right(name, 2)), ',' order by bucket_id, name), '')
    into r
  from storage.objects
  where bucket_id in ('quarantine', 'investor-docs', 'internal-docs')
    -- This file's fixtures only, so the test also passes on a seeded database.
    and (name like 'org/%' or name like '%/dc000000-%');
  perform tests.logout();
  return r;
end $$;
grant execute on function tests.objects_as(uuid, text) to authenticated;

select is(tests.objects_as('a0000000-0000-4000-8000-00000000000a'), 'internal-docs:dc02.pdf,investor-docs:dc01.pdf,investor-docs:dc05.pdf',
  'admin: reads clean files, internal ones included; never pending, infected or quarantined files');
select is(tests.objects_as('a0000000-0000-4000-8000-00000000000b'), 'investor-docs:dc01.pdf,investor-docs:dc05.pdf',
  'agent: reads clean non-internal files of the assigned deal');
select is(tests.objects_as('a0000000-0000-4000-8000-00000000000c'), '', 'crew: reads no document files');
select is(tests.objects_as('a0000000-0000-4000-8000-00000000000d'), 'investor-docs:dc01.pdf',
  'investor owner: reads only the clean, visible investor file');
select is(tests.objects_as('a0000000-0000-4000-8000-00000000000e'), 'investor-docs:dc01.pdf',
  'investor co-owner: reads only the clean, visible investor file');
select is(tests.objects_as('a0000000-0000-4000-8000-00000000000f'), '', 'investor viewer: reads no entity A files');
select is(tests.objects_as('a0000000-0000-4000-8000-000000000011'), '', 'other entity owner: reads no entity A files');
select is(tests.objects_as('a0000000-0000-4000-8000-000000000012'), '', 'deactivated investor: reads no files');
select is(tests.objects_as('a0000000-0000-4000-8000-000000000010'), '', 'other-org admin: reads no files');
select is(tests.objects_as('a0000000-0000-4000-8000-00000000000a', 'aal1'), '', 'aal1 admin: reads no files');
select is(tests.objects_as('a0000000-0000-4000-8000-00000000000d', 'aal1'), '', 'aal1 owner: reads no files');

-- The internal file, by its exact path, for every investor role.
create function tests.internal_object_hidden(p_user uuid, p_label text) returns setof text
language plpgsql as $$
begin
  return next is(tests.count_as(p_user,
    $q$ select 1 from storage.objects where bucket_id = 'internal-docs' $q$), 0,
    p_label || ': no object in internal-docs is readable');
  perform tests.login(p_user, 'aal2');
  return next is(private.can_read_document_object('internal-docs', 'org/a/dc02.pdf'), false,
    p_label || ': the internal closing statement file is refused by path');
  perform tests.logout();
end $$;
grant execute on function tests.internal_object_hidden(uuid, text) to authenticated;
select tests.internal_object_hidden('a0000000-0000-4000-8000-00000000000d', 'investor owner');
select tests.internal_object_hidden('a0000000-0000-4000-8000-00000000000e', 'investor co-owner');
select tests.internal_object_hidden('a0000000-0000-4000-8000-00000000000f', 'investor viewer');
select tests.internal_object_hidden('a0000000-0000-4000-8000-000000000011', 'other entity owner');
select tests.internal_object_hidden('a0000000-0000-4000-8000-000000000012', 'deactivated investor');
select tests.internal_object_hidden('a0000000-0000-4000-8000-00000000000b', 'agent');
select tests.internal_object_hidden('a0000000-0000-4000-8000-00000000000c', 'crew');

-- An investor-audience row pointed at the internal bucket's path still gives nothing away:
-- the bucket must match the row's bucket.
select tests.login('a0000000-0000-4000-8000-00000000000d', 'aal2');
select is(private.can_read_document_object('internal-docs', 'org/a/dc01.pdf'), false,
  'investor owner: a readable document''s path in the internal bucket is refused');
select is(private.can_read_document_object('quarantine', '00000000-0000-4000-8000-000000000001/dc000000-0000-4000-8000-000000000003'), false,
  'investor owner: quarantined files are refused');
select tests.logout();

-------------------------------------------------------------------------------
-- No signed-in user writes document files; only the server does, after the scan
-------------------------------------------------------------------------------
create function tests.cannot_write_objects(p_user uuid, p_label text) returns setof text
language plpgsql as $$
begin
  perform tests.login(p_user, 'aal2');
  return next throws_ok(
    $q$ insert into storage.objects (bucket_id, name) values ('investor-docs', 'org/a/planted.pdf') $q$,
    '42501', null, p_label || ': cannot write into investor-docs');
  return next throws_ok(
    $q$ insert into storage.objects (bucket_id, name) values ('internal-docs', 'org/a/planted.pdf') $q$,
    '42501', null, p_label || ': cannot write into internal-docs');
  return next throws_ok(
    $q$ insert into storage.objects (bucket_id, name) values ('quarantine', 'org/planted') $q$,
    '42501', null, p_label || ': cannot write into quarantine directly');
  begin
    update storage.objects set name = 'org/a/renamed.pdf' where bucket_id in ('investor-docs', 'internal-docs', 'quarantine');
  exception when others then null;
  end;
  begin
    delete from storage.objects where bucket_id in ('investor-docs', 'internal-docs', 'quarantine');
  exception when others then null;
  end;
  perform tests.logout();
  return next is((select count(*)::int from storage.objects
                   where bucket_id in ('investor-docs', 'internal-docs', 'quarantine')
                     and (name like 'org/a/dc0%' or name like '%/dc000000-0000-4000-8000-000000000003')),
    6, p_label || ': cannot rename or delete document files');
end $$;
grant execute on function tests.cannot_write_objects(uuid, text) to authenticated;
select tests.cannot_write_objects('a0000000-0000-4000-8000-00000000000a', 'admin');
select tests.cannot_write_objects('a0000000-0000-4000-8000-00000000000b', 'agent');
select tests.cannot_write_objects('a0000000-0000-4000-8000-00000000000c', 'crew');
select tests.cannot_write_objects('a0000000-0000-4000-8000-00000000000d', 'investor owner');
select tests.cannot_write_objects('a0000000-0000-4000-8000-00000000000f', 'investor viewer');

select tests.login_anon();
select is((select count(*)::int from storage.objects where bucket_id in ('quarantine', 'investor-docs', 'internal-docs')), 0,
  'anonymous: reads no document files');
select tests.logout();

-- The buckets are private and limited to 25 MB of PDF, JPEG or PNG.
select results_eq(
  $$ select id, public, file_size_limit, allowed_mime_types from storage.buckets
     where id in ('quarantine', 'investor-docs', 'internal-docs') order by id $$,
  $$ values ('internal-docs'::text, false, 26214400::bigint, array['application/pdf', 'image/jpeg', 'image/png']),
            ('investor-docs'::text, false, 26214400::bigint, array['application/pdf', 'image/jpeg', 'image/png']),
            ('quarantine'::text,    false, 26214400::bigint, array['application/pdf', 'image/jpeg', 'image/png']) $$,
  'document buckets are private, 25 MB, PDF/JPEG/PNG only');

-- No storage policy other than the read policy mentions the document buckets.
select is_empty(
  $$ select policyname::text from pg_policies
     where schemaname = 'storage' and tablename = 'objects' and permissive = 'PERMISSIVE'
       and cmd <> 'SELECT'
       and (coalesce(qual, '') || coalesce(with_check, '')) ~ '(investor-docs|internal-docs|quarantine)' $$,
  'no storage policy lets a signed-in user write document files');
select is_empty(
  $$ select policyname::text from pg_policies
     where schemaname = 'storage' and tablename = 'objects'
       and (coalesce(qual, '') || coalesce(with_check, '')) ~ 'quarantine' $$,
  'no storage policy mentions the quarantine bucket');

select * from finish();
rollback;
