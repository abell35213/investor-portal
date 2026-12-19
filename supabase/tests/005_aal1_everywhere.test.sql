-- Persona setup below is copied verbatim across the RLS test files (see CLAUDE.md).
begin;
create extension if not exists pgtap with schema extensions;

-- no_plan: the test count grows with every table (6 per public table, 5 per storage table).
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

-- Phase check: an aal1 (password-only) session gets ZERO rows from EVERY public
-- table and from storage, and can change nothing, while the same admin at aal2
-- does see rows. The loop covers every table that exists, so a future table
-- without fixtures here fails the "fixtures exist" assertion and must be added.
insert into public.invitations (org_id, email, org_role, status, requested_by)
values ('00000000-0000-4000-8000-000000000001', 'pending@test.local', 'agent', 'pending_approval',
        'a0000000-0000-4000-8000-00000000000a');
insert into public.audit_log (org_id, actor_id, action)
values ('00000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-00000000000a', 'test.fixture');
insert into public.mfa_recovery_codes (org_id, user_id, code_hash)
values ('00000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-00000000000a', 'h');
insert into public.recovery_events (org_id, user_id, method, verified_by)
values ('00000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-00000000000d', 'admin_phone',
        'a0000000-0000-4000-8000-00000000000a');
insert into public.user_devices (id, org_id, user_id, device_hash)
values ('de000000-0000-4000-8000-00000000000a', '00000000-0000-4000-8000-000000000001',
        'a0000000-0000-4000-8000-00000000000a', repeat('a', 64));
insert into public.user_sessions (id, org_id, user_id, device_id)
values ('5e550000-0000-4000-8000-000000000000', '00000000-0000-4000-8000-000000000001',
        'a0000000-0000-4000-8000-00000000000a', 'de000000-0000-4000-8000-00000000000a');
-- Phase 2: a property and deal (the deal trigger adds its milestones and first stage event;
-- the migration seeds the default milestone template), internal numbers and assignments.
insert into public.properties (id, org_id, address_line1, city, state, postal_code, created_by)
values ('b0000000-0000-4000-8000-00000000000a', '00000000-0000-4000-8000-000000000001', '101 Magnolia St', 'Birmingham',
        'AL', '35203', 'a0000000-0000-4000-8000-00000000000a');
insert into public.deals (id, org_id, property_id, entity_id, stage, created_by)
values ('d0000000-0000-4000-8000-00000000000a', '00000000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8000-00000000000a',
        'e0000000-0000-4000-8000-00000000000a', 'renovation', 'a0000000-0000-4000-8000-00000000000a');
insert into public.deal_internal (deal_id, org_id, acquisition_price_cents, updated_by)
values ('d0000000-0000-4000-8000-00000000000a', '00000000-0000-4000-8000-000000000001', 98765432,
        'a0000000-0000-4000-8000-00000000000a');
insert into public.deal_assignments (org_id, deal_id, profile_id, role, access_expires_at, created_by) values
  ('00000000-0000-4000-8000-000000000001', 'd0000000-0000-4000-8000-00000000000a', 'a0000000-0000-4000-8000-00000000000b',
   'agent', null, 'a0000000-0000-4000-8000-00000000000a'),
  ('00000000-0000-4000-8000-000000000001', 'd0000000-0000-4000-8000-00000000000a', 'a0000000-0000-4000-8000-00000000000c',
   'crew', now() + interval '30 days', 'a0000000-0000-4000-8000-00000000000a');
-- Phase 3: a document request, a clean investor document with its scan, and an acknowledgment.
insert into public.document_requests (id, org_id, entity_id, deal_id, doc_type, requested_by)
values ('c0000000-0000-4000-8000-00000000000a', '00000000-0000-4000-8000-000000000001', 'e0000000-0000-4000-8000-00000000000a',
        'd0000000-0000-4000-8000-00000000000a', 'appraisal', 'a0000000-0000-4000-8000-00000000000a');
insert into public.documents (id, org_id, entity_id, deal_id, doc_type, audience, source, file_name, mime_type, size_bytes, uploaded_by)
values ('dc000000-0000-4000-8000-00000000000a', '00000000-0000-4000-8000-000000000001', 'e0000000-0000-4000-8000-00000000000a',
        'd0000000-0000-4000-8000-00000000000a', 'appraisal', 'investor', 'admin', 'appraisal.pdf', 'application/pdf', 1000,
        'a0000000-0000-4000-8000-00000000000a');
update public.documents set scan_status = 'clean', storage_path = 'x/appraisal.pdf', sha256 = repeat('a', 64),
                            visible_to_investor = true
 where id = 'dc000000-0000-4000-8000-00000000000a';
insert into public.file_scans (org_id, document_id, scanner, result)
values ('00000000-0000-4000-8000-000000000001', 'dc000000-0000-4000-8000-00000000000a', 'test', 'clean');
insert into public.acknowledgments (org_id, user_id, disclosure_key, version)
values ('00000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-00000000000a', 'no_advice', 1);
-- Phase 4: a scope item, a system and a clean photo.
insert into public.scope_items (org_id, deal_id, room, category, description, planned_cost_cents, created_by)
values ('00000000-0000-4000-8000-000000000001', 'd0000000-0000-4000-8000-00000000000a', 'Kitchen', 'Cabinets',
        'Replace cabinets', 4242424, 'a0000000-0000-4000-8000-00000000000a');
insert into public.property_systems (org_id, property_id, system, install_year, updated_by)
values ('00000000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8000-00000000000a', 'roof', 2026,
        'a0000000-0000-4000-8000-00000000000a');
insert into public.photos (org_id, property_id, phase, room, source, scan_status, storage_path, thumb_path, sha256, uploaded_by)
values ('00000000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8000-00000000000a', 'before', 'Kitchen', 'crew', 'clean',
        'x/photo.jpg', 'x/photo-thumb.jpg', repeat('b', 64), 'a0000000-0000-4000-8000-00000000000c');
-- Phase 5: an extraction (with its check results), AI usage and approved financials.
select public.record_extraction(
  'dc000000-0000-4000-8000-00000000000a', 'appraisal_1004_1007', 1, 30, 'appraisal.v1', 'test-model', 'test-classifier',
  jsonb_build_object(
    'appraised_value', jsonb_build_object('value', 17000000, 'page', 1),
    'effective_date', jsonb_build_object('value', '2026-11-01', 'page', 1),
    'report_date', jsonb_build_object('value', '2026-11-05', 'page', 1),
    'appraiser_name', null, 'market_rent', null, 'comparable_count', null),
  '[]'::jsonb, false, 'ee000000-0000-4000-8000-00000000000a');
insert into public.ai_usage (org_id, feature, model_id, input_tokens, output_tokens, cost_usd)
values ('00000000-0000-4000-8000-000000000001', 'extract', 'test-model', 1000, 100, 0.003);
insert into public.deal_financials (deal_id, org_id, appraised_value_cents, appraisal_extraction_id)
values ('d0000000-0000-4000-8000-00000000000a', '00000000-0000-4000-8000-000000000001', 17000000,
        'ee000000-0000-4000-8000-00000000000a');
insert into storage.buckets (id, name, public) values ('aal-test', 'aal-test', false);
insert into storage.objects (bucket_id, name, owner_id)
values ('aal-test', 'a0000000-0000-4000-8000-00000000000a/file.pdf', 'a0000000-0000-4000-8000-00000000000a');

-- Every public table plus the two storage tables.
create function tests.all_tables() returns setof text language sql as $$
  select format('%I.%I', n.nspname, c.relname)
  from pg_class c join pg_namespace n on n.oid = c.relnamespace
  where n.nspname = 'public' and c.relkind in ('r', 'p')
  union all select 'storage.objects'
  union all select 'storage.buckets'
  order by 1
$$;

-- Count rows as the current role; insufficient privilege counts as zero.
create function tests.visible_count(p_table text) returns integer
language plpgsql as $$
declare n integer;
begin
  execute format('select count(*)::int from %s', p_table) into n;
  return n;
exception when insufficient_privilege then
  return 0;
end $$;

-- Delete as the current role; insufficient privilege counts as zero rows.
create function tests.deleted_count(p_table text) returns integer
language plpgsql as $$
declare n integer;
begin
  execute format('delete from %s', p_table);
  get diagnostics n = row_count;
  return n;
exception when insufficient_privilege then
  return 0;
end $$;
grant execute on all functions in schema tests to authenticated;

create function tests.aal1_checks() returns setof text language plpgsql as $$
declare t text;
begin
  for t in select tests.all_tables() loop
    perform tests.logout();
    return next cmp_ok(tests.visible_count(t), '>', 0, t || ': fixtures exist (add some here for new tables)');

    perform tests.login('a0000000-0000-4000-8000-00000000000a', 'aal2');
    if t <> 'storage.buckets' and t <> 'storage.objects' then
      return next cmp_ok(tests.visible_count(t), '>', 0, t || ': aal2 admin sees rows (the zero below is meaningful)');
    end if;

    perform tests.login('a0000000-0000-4000-8000-00000000000a', 'aal1');
    return next is(tests.visible_count(t), 0, t || ': aal1 admin reads zero rows');
    return next is(tests.deleted_count(t), 0, t || ': aal1 admin deletes zero rows');

    perform tests.login('a0000000-0000-4000-8000-00000000000d', 'aal1');
    return next is(tests.visible_count(t), 0, t || ': aal1 owner reads zero rows');
    return next is(tests.deleted_count(t), 0, t || ': aal1 owner deletes zero rows');
  end loop;
  perform tests.logout();
end $$;

select tests.aal1_checks();

-- Nothing was deleted by any aal1 attempt.
select cmp_ok(tests.visible_count('public.audit_log'), '>', 0, 'audit_log rows are intact');
select cmp_ok(tests.visible_count('public.profiles'), '>', 0, 'profiles are intact');

select * from finish();
rollback;
