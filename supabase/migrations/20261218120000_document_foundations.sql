-- Phase 3: types and settings shared by the document vault, document requests and
-- retention.
--
--   * Enums for documents and document requests.
--   * organizations.retention_years: how long records are kept after a deal closes or is
--     terminated. Default 7 (docs/SPEC.md), never below 3 (Alabama § 34-27-36(a)(31) and
--     MREC Rule 3.2 require at least 3 years).
--   * deals.terminated_on: the date a deal fell through. Failed deals are transaction records
--     too, so their retention clock starts here.
--   * unique deals (id, entity_id): lets documents and requests carry the deal's entity with a
--     composite foreign key, so a document of a deal can never point at another entity.

create type public.document_type as enum (
  'purchase_contract',
  'estimated_closing_statement',
  'closing_statement',
  'appraisal',
  'inspection',
  'insurance',
  'lease',
  'entity_document',
  'proof_of_funds',
  'preapproval',
  'w9',
  'tax',
  'owner_statement',
  'other'
);
-- internal: the company's own files (internal-docs bucket, admins only).
-- crew: reserved for Phase 4; no crew policy exists yet.
create type public.document_audience as enum ('internal', 'investor', 'lender', 'crew');
create type public.document_source as enum ('crew', 'admin', 'agent', 'investor');
-- rejected: the file failed the content-type or size check and was never stored.
create type public.scan_status as enum ('pending', 'clean', 'infected', 'rejected');
create type public.extraction_status as enum ('not_started', 'queued', 'extracted', 'failed', 'skipped');
create type public.request_status as enum ('open', 'submitted', 'approved', 'rejected');
create type public.request_reject_reason as enum (
  'incomplete',
  'wrong_document',
  'illegible',
  'expired',
  'prohibited_content',
  'other'
);

grant usage on type public.document_type to authenticated;
grant usage on type public.document_audience to authenticated;
grant usage on type public.document_source to authenticated;
grant usage on type public.scan_status to authenticated;
grant usage on type public.extraction_status to authenticated;
grant usage on type public.request_status to authenticated;
grant usage on type public.request_reject_reason to authenticated;

-------------------------------------------------------------------------------
-- Retention setting (admins change it through the existing organizations_update_admins policy)
-------------------------------------------------------------------------------
alter table public.organizations
  add column retention_years smallint not null default 7
    constraint organizations_retention_years_minimum check (retention_years between 3 and 99);
comment on column public.organizations.retention_years is
  'Years to keep records after a deal closes or is terminated. Never below 3.';

grant update (retention_years) on public.organizations to authenticated;

-------------------------------------------------------------------------------
-- Deal termination date
-------------------------------------------------------------------------------
alter table public.deals add column terminated_on date;
comment on column public.deals.terminated_on is
  'The date the deal fell through. Starts the retention clock for a deal that never closed.';

alter table public.deals add constraint deals_id_entity_id_key unique (id, entity_id);

grant insert (terminated_on) on public.deals to authenticated;
grant update (terminated_on) on public.deals to authenticated;

-- Same guard as Phase 2, with terminated_on added to the columns an agent may not change.
create or replace function private.guard_deal_columns()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if current_user in ('postgres', 'service_role', 'supabase_admin') then
    return new;
  end if;
  -- Nobody changes identity or provenance columns.
  if new.id is distinct from old.id
     or new.org_id is distinct from old.org_id
     or new.created_by is distinct from old.created_by
     or new.created_at is distinct from old.created_at
     or new.stage_entered_at is distinct from old.stage_entered_at then
    raise exception 'that deal column cannot be changed' using errcode = '42501';
  end if;
  if private.has_org_role(old.org_id, array['admin']::public.org_role[]) then
    return new;
  end if;
  -- Everyone else (an assigned agent) may move the stage and nothing more.
  if new.property_id is distinct from old.property_id
     or new.entity_id is distinct from old.entity_id
     or new.reserved_on is distinct from old.reserved_on
     or new.contract_price_cents is distinct from old.contract_price_cents
     or new.target_close_date is distinct from old.target_close_date
     or new.closed_on is distinct from old.closed_on
     or new.terminated_on is distinct from old.terminated_on then
    raise exception 'only the stage can be changed by an agent' using errcode = '42501';
  end if;
  return new;
end;
$$;
