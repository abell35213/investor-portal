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

-------------------------------------------------------------------------------
-- Phase 5 fixtures (same block in every Phase 5 test file).
--   documents (dc...NN), on D_A / entity A unless noted, all clean:
--     10 investor closing statement, visible      11 investor closing statement on D_B, visible
--     12 investor closing statement, visible      13 lender closing statement
--     14 investor estimated closing statement
--   extractions (ee...NN), recorded the way the pipeline does (service role):
--     01 dc10 ALTA, balanced, contract matches D_A          -> passed
--     02 dc12 ALTA, buyer debits $100 over credits          -> failed
--     03 dc01 1004/1007 appraisal with a rent schedule      -> passed
--     04 dc02 INTERNAL ALTA, contract = acquisition price   -> passed
--     05 dc09 lender appraisal                              -> passed
--     06 dc11 HUD-1 on D_B (D_B has no contract price)      -> passed, contract not checked
--     07 dc13 lender Closing Disclosure                     -> passed
--     08 dc14 investor estimate (ALTA)                      -> passed
-- Hand-worked ALTA: buyer debits = 16,500,000 price + 612,345 costs = 17,112,345;
-- buyer credits = 500,000 earnest + 12,375,000 loan + 300,000 seller credit + 3,937,345 cash.
-------------------------------------------------------------------------------
select tests.make_doc('dc000000-0000-4000-8000-000000000010', 'e0000000-0000-4000-8000-00000000000a', 'd0000000-0000-4000-8000-00000000000a', 'closing_statement', 'investor', 'clean', true, 'org/a/dc10.pdf');
select tests.make_doc('dc000000-0000-4000-8000-000000000011', 'e0000000-0000-4000-8000-00000000000b', 'd0000000-0000-4000-8000-00000000000b', 'closing_statement', 'investor', 'clean', true, 'org/b/dc11.pdf');
select tests.make_doc('dc000000-0000-4000-8000-000000000012', 'e0000000-0000-4000-8000-00000000000a', 'd0000000-0000-4000-8000-00000000000a', 'closing_statement', 'investor', 'clean', true, 'org/a/dc12.pdf');
select tests.make_doc('dc000000-0000-4000-8000-000000000013', 'e0000000-0000-4000-8000-00000000000a', 'd0000000-0000-4000-8000-00000000000a', 'closing_statement', 'lender', 'clean', false, 'org/a/dc13.pdf');
select tests.make_doc('dc000000-0000-4000-8000-000000000014', 'e0000000-0000-4000-8000-00000000000a', 'd0000000-0000-4000-8000-00000000000a', 'estimated_closing_statement', 'investor', 'clean', true, 'org/a/dc14.pdf');

-- {value, page} from a JSON literal ('16500000', '"2027-02-15"').
create function tests.fv(p_value jsonb, p_page integer default 1) returns jsonb
language sql as $$ select jsonb_build_object('value', p_value, 'page', p_page) $$;

create function tests.alta(p_overrides jsonb default '{}') returns jsonb
language sql as $$
  select jsonb_build_object(
    'contract_price', tests.fv('16500000'), 'loan_amount', tests.fv('12375000'),
    'cash_to_close', tests.fv('3937345'), 'total_closing_costs', tests.fv('612345'),
    'earnest_money_credit', tests.fv('500000'), 'seller_credits', tests.fv('300000'),
    'prorations', null, 'closing_date', tests.fv('"2027-02-15"'),
    'lender', tests.fv('"Magnolia Mortgage"'), 'title_company', tests.fv('"Delta Title"'),
    'buyer_total_debits', tests.fv('17112345', 2), 'buyer_total_credits', tests.fv('17112345', 2),
    'seller_total_debits', tests.fv('16500000', 2), 'seller_total_credits', tests.fv('16500000', 2)) || p_overrides
$$;

-- HUD-1 on D_B: line 120 = 14,000,000 + 450,000; line 220 = 300,000 + 10,500,000; line 303 = 3,650,000.
create function tests.hud1(p_overrides jsonb default '{}') returns jsonb
language sql as $$
  select tests.alta() || jsonb_build_object(
    'contract_price', tests.fv('14000000'), 'loan_amount', tests.fv('10500000'),
    'cash_to_close', tests.fv('3650000', 3), 'total_closing_costs', tests.fv('450000'),
    'earnest_money_credit', tests.fv('300000'), 'seller_credits', null,
    'buyer_total_debits', tests.fv('14450000', 1), 'buyer_total_credits', tests.fv('10800000', 2),
    'seller_total_debits', null, 'seller_total_credits', null) || p_overrides
$$;

-- Closing Disclosure: due from borrower 17,112,345 - paid already 13,175,000 = 3,937,345.
create function tests.cd(p_overrides jsonb default '{}') returns jsonb
language sql as $$
  select tests.alta() || jsonb_build_object(
    'buyer_total_debits', tests.fv('17112345', 3), 'buyer_total_credits', tests.fv('13175000', 3),
    'cash_to_close', tests.fv('3937345', 3), 'seller_total_debits', null, 'seller_total_credits', null) || p_overrides
$$;

create function tests.appraisal(p_overrides jsonb default '{}') returns jsonb
language sql as $$
  select jsonb_build_object(
    'appraised_value', tests.fv('17000000'), 'effective_date', tests.fv('"2026-11-01"'),
    'report_date', tests.fv('"2026-11-05"'), 'appraiser_name', tests.fv('"Jordan Example"'),
    'market_rent', tests.fv('145000', 32), 'comparable_count', tests.fv('4', 2)) || p_overrides
$$;

-- Record an extraction as the pipeline does (service role). Returns its id.
create function tests.record(p_id uuid, p_doc uuid, p_type public.extraction_doc_type, p_fields jsonb,
                             p_flags jsonb default '[]', p_rent boolean default false) returns uuid
language plpgsql as $$
declare new_id uuid;
begin
  perform tests.login_service_role();
  new_id := public.record_extraction(
    p_doc, p_type, 1, 3,
    case when p_type in ('appraisal_1004_1007', 'urar_uad36') then 'appraisal.v1' else 'settlement.v1' end,
    'test-sonnet', 'test-haiku', p_fields, p_flags, p_rent, p_id);
  perform tests.logout();
  return new_id;
end $$;

-- 'true', 'false', 'not_checked', or 'absent' (check not run) for one check of an extraction.
create function tests.check_of(p_ext uuid, p_check text) returns text
language sql as $$
  select coalesce(
    (select coalesce(v.passed::text, 'not_checked') from public.extraction_validations v
      where v.extraction_id = p_ext and v.check_name = p_check),
    'absent')
$$;

create function tests.status_of(p_ext uuid) returns text
language sql as $$
  select e.status::text || '/' || e.validation_status::text from public.document_extractions e where e.id = p_ext
$$;

grant execute on all functions in schema tests to anon, authenticated, service_role;

select tests.record('ee000000-0000-4000-8000-000000000001', 'dc000000-0000-4000-8000-000000000010', 'alta_settlement', tests.alta());
select tests.record('ee000000-0000-4000-8000-000000000002', 'dc000000-0000-4000-8000-000000000012', 'alta_settlement',
                    tests.alta(jsonb_build_object('buyer_total_debits', tests.fv('17122345', 2))));
select tests.record('ee000000-0000-4000-8000-000000000003', 'dc000000-0000-4000-8000-000000000001', 'appraisal_1004_1007', tests.appraisal(), '[]', true);
select tests.record('ee000000-0000-4000-8000-000000000004', 'dc000000-0000-4000-8000-000000000002', 'alta_settlement',
                    tests.alta(jsonb_build_object('contract_price', tests.fv('98765432'))));
select tests.record('ee000000-0000-4000-8000-000000000005', 'dc000000-0000-4000-8000-000000000009', 'appraisal_1004_1007', tests.appraisal());
select tests.record('ee000000-0000-4000-8000-000000000006', 'dc000000-0000-4000-8000-000000000011', 'hud1', tests.hud1());
select tests.record('ee000000-0000-4000-8000-000000000007', 'dc000000-0000-4000-8000-000000000013', 'closing_disclosure', tests.cd());
select tests.record('ee000000-0000-4000-8000-000000000008', 'dc000000-0000-4000-8000-000000000014', 'alta_settlement', tests.alta());

-------------------------------------------------------------------------------
-- The extraction job on documents: eligibility, queueing, claiming, stale jobs, attempts.
-------------------------------------------------------------------------------
create function tests.job(p_doc uuid) returns text
language sql as $$
  select d.extraction_status::text || '/' || d.extraction_attempts::text || '/' || coalesce(d.extraction_error_code, '-')
    from public.documents d where d.id = p_doc
$$;
grant execute on all functions in schema tests to authenticated, service_role;

-- Only closing statements, estimates and appraisals reach the AI.
select is(tests.job('dc000000-0000-4000-8000-000000000001'), 'queued/0/-', 'clean appraisal is queued');
select is(tests.job('dc000000-0000-4000-8000-000000000014'), 'queued/0/-', 'clean estimated closing statement is queued');
select is(tests.job('dc000000-0000-4000-8000-000000000002'), 'queued/0/-', 'clean internal closing statement is queued (admin use)');
select is(tests.job('dc000000-0000-4000-8000-000000000003'), 'skipped/0/-', 'inspection is skipped');
select is(tests.job('dc000000-0000-4000-8000-000000000005'), 'skipped/0/-', 'lease is skipped');
select is(tests.job('dc000000-0000-4000-8000-000000000006'), 'skipped/0/-', 'W-9 is skipped');
select tests.make_doc('dc000000-0000-4000-8000-000000000016', 'e0000000-0000-4000-8000-00000000000a', 'd0000000-0000-4000-8000-00000000000a', 'appraisal', 'investor', 'pending', false, null);
select is(tests.job('dc000000-0000-4000-8000-000000000016'), 'not_started/0/-', 'an appraisal still being scanned waits');
update public.documents set scan_status = 'clean', storage_path = 'org/a/dc16.pdf', sha256 = repeat('c', 64)
 where id = 'dc000000-0000-4000-8000-000000000016';
select is(tests.job('dc000000-0000-4000-8000-000000000016'), 'queued/0/-', 'and is queued once it passes the scan');
select tests.make_doc('dc000000-0000-4000-8000-000000000017', 'e0000000-0000-4000-8000-00000000000a', 'd0000000-0000-4000-8000-00000000000a', 'closing_statement', 'investor', 'infected', false, null);
select is(tests.job('dc000000-0000-4000-8000-000000000017'), 'not_started/0/-', 'an infected closing statement is never queued');

-- Only the service role claims jobs.
select tests.login('a0000000-0000-4000-8000-00000000000a', 'aal2');
select throws_ok('select * from public.claim_extraction_jobs(5)', '42501', null, 'admin cannot claim jobs');
select tests.logout();

-- Claiming is one UPDATE ... RETURNING: each job goes to one claimer.
select tests.login_service_role();
create temp table claimed on commit drop as select * from public.claim_extraction_jobs(50);
select tests.logout();
select is((select count(*)::int from claimed),
          (select count(*)::int from public.documents where extraction_status = 'processing'), 'every claimed job is processing');
select ok((select count(*) from claimed) >= 8, 'all clean eligible fixtures were claimed');
select is(tests.job('dc000000-0000-4000-8000-000000000016'), 'processing/1/-', 'a claimed job counts an attempt');
select ok((select extraction_started_at is not null from public.documents where id = 'dc000000-0000-4000-8000-000000000016'), 'and records when it started');
select tests.login_service_role();
select is((select count(*)::int from public.claim_extraction_jobs(50)), 0, 'a second claim gets nothing');
select tests.logout();

-- A single document can be claimed on its own (the upload's after() path).
update public.documents set extraction_status = 'queued' where id in ('dc000000-0000-4000-8000-000000000001', 'dc000000-0000-4000-8000-000000000014');
select tests.login_service_role();
select is((select array_agg(id::text) from public.claim_extraction_jobs(5, 'dc000000-0000-4000-8000-000000000001')),
          array['dc000000-0000-4000-8000-000000000001'], 'claiming one document claims only that one');
select tests.logout();
select is(tests.job('dc000000-0000-4000-8000-000000000014'), 'queued/1/-', 'the other stays queued');

-- Stale jobs (processing for 15 minutes) go back to the queue; after 3 attempts they fail.
update public.documents set extraction_started_at = now() - interval '16 minutes'
 where id = 'dc000000-0000-4000-8000-000000000016';
update public.documents set extraction_started_at = now() - interval '16 minutes', extraction_attempts = 3
 where id = 'dc000000-0000-4000-8000-000000000010';
update public.documents set extraction_started_at = now() - interval '14 minutes'
 where id = 'dc000000-0000-4000-8000-000000000012';
select tests.login_service_role();
create temp table reclaimed on commit drop as select * from public.claim_extraction_jobs(50);
select tests.logout();
select ok(exists (select 1 from reclaimed where id = 'dc000000-0000-4000-8000-000000000016' and attempts = 2),
  'a stale job is requeued and claimed again (attempt 2)');
select is(tests.job('dc000000-0000-4000-8000-000000000010'), 'failed/3/max_attempts', 'a stale job on its third attempt fails');
select is(tests.job('dc000000-0000-4000-8000-000000000012'), 'processing/1/-', 'a job under 15 minutes is left alone');
update public.documents set extraction_status = 'queued', extraction_attempts = 3 where id = 'dc000000-0000-4000-8000-000000000013';
select tests.login_service_role();
select is((select count(*)::int from public.claim_extraction_jobs(50) where id = 'dc000000-0000-4000-8000-000000000013'), 0,
  'a queued job with no attempts left is not claimed');
select tests.logout();
select is(tests.job('dc000000-0000-4000-8000-000000000013'), 'failed/3/max_attempts', 'it fails instead');

-- Correcting the type before extraction recomputes eligibility.
select tests.login('a0000000-0000-4000-8000-00000000000a', 'aal2');
update public.documents set doc_type = 'appraisal' where id = 'dc000000-0000-4000-8000-000000000005';
select is(tests.job('dc000000-0000-4000-8000-000000000005'), 'queued/0/-', 'a clean lease corrected to appraisal is queued');
update public.documents set doc_type = 'lease' where id = 'dc000000-0000-4000-8000-000000000005';
select is(tests.job('dc000000-0000-4000-8000-000000000005'), 'skipped/0/-', 'and skipped again when corrected back');
update public.documents set doc_type = 'inspection' where id = 'dc000000-0000-4000-8000-000000000012';
select is(tests.job('dc000000-0000-4000-8000-000000000012'), 'processing/1/-', 'a job already running is not changed by a type correction');
select tests.logout();

-- Admins can put a failed job back in the queue.
select tests.login('a0000000-0000-4000-8000-00000000000b', 'aal2');
select throws_ok($$select public.requeue_extraction('dc000000-0000-4000-8000-000000000010')$$, '42501', null, 'agent cannot requeue');
select tests.logout();
select tests.login('a0000000-0000-4000-8000-00000000000a', 'aal1');
select throws_ok($$select public.requeue_extraction('dc000000-0000-4000-8000-000000000010')$$, '42501', null, 'aal1 admin cannot requeue');
select tests.logout();
select tests.login('a0000000-0000-4000-8000-00000000000a', 'aal2');
select is(public.requeue_extraction('dc000000-0000-4000-8000-000000000010'), true, 'admin requeues a failed job');
select is(public.requeue_extraction('dc000000-0000-4000-8000-000000000005'), false, 'a lease cannot be queued');
select is(public.requeue_extraction('dc000000-0000-4000-8000-000000000016'), false, 'a job already processing is not requeued');
select tests.logout();
select is(tests.job('dc000000-0000-4000-8000-000000000010'), 'queued/0/-', 'with fresh attempts');

select * from finish();
rollback;
