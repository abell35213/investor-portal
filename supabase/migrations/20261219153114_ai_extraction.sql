-- Phase 5: the AI extraction pipeline.
--
-- What AI reads: only closing statements, estimated closing statements and appraisals (PDF or
-- image). Every other document type starts with extraction_status = 'skipped', so it never reaches
-- the AI. W-9 and proof of funds were already skipped.
--
-- The job lives on documents:
--   not_started -> queued (when the file passes the malware scan)
--   queued -> processing (claimed by public.claim_extraction_jobs, one UPDATE ... RETURNING)
--   processing -> extracted | failed | queued (retry); stale after 15 minutes; 3 attempts at most.
--
-- What the AI returns is stored in document_extractions (ADMINS ONLY). Deterministic checks run in
-- the database (private.run_extraction_checks) and are re-run inside approve_extraction, so an
-- extraction with a failed check can't be approved by any route, and a CHECK constraint refuses an
-- approved row without passed checks even for the service role.
--
-- Approval writes values:
--   investor-audience closing statement or appraisal -> deal_financials (buyer side only)
--   internal-audience closing statement              -> deal_internal.acquisition_price_cents only
--   lender audience, internal appraisals, estimates  -> nothing (values stay in the admin-only row)
-- Investors never read extractions; they see approved values only through deal_financials.
--
-- ai_usage records model, tokens and cost of every AI call (service-role insert, admin read,
-- append-only).

-------------------------------------------------------------------------------
-- Settings
-------------------------------------------------------------------------------
alter table public.organizations
  add column extraction_tolerance_cents smallint not null default 1
    constraint organizations_extraction_tolerance check (extraction_tolerance_cents between 0 and 100);
comment on column public.organizations.extraction_tolerance_cents is
  'How far apart (in cents) two amounts may be and still pass an extraction math check.';
grant update (extraction_tolerance_cents) on public.organizations to authenticated;

-------------------------------------------------------------------------------
-- Job columns on documents
-------------------------------------------------------------------------------
alter table public.documents
  add column extraction_started_at timestamptz,
  add column extraction_attempts smallint not null default 0
    constraint documents_extraction_attempts_range check (extraction_attempts between 0 and 10),
  add column extraction_error_code text
    constraint documents_extraction_error_code_format check (extraction_error_code ~ '^[a-z0-9_]{1,40}$');
comment on column public.documents.extraction_error_code is
  'Why the last extraction failed, as a code (never document text or values).';
create index documents_extraction_queue_idx on public.documents (updated_at)
  where extraction_status in ('queued', 'processing');

-- The document types the AI reads (docs/SPEC.md "Extraction"; owner statements come in Phase 9).
create function private.extraction_eligible(p_doc_type public.document_type)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select p_doc_type in ('closing_statement', 'estimated_closing_statement', 'appraisal');
$$;
revoke all on function private.extraction_eligible(public.document_type) from public, anon;
-- The documents update guard runs as the caller (an admin correcting doc_type).
grant execute on function private.extraction_eligible(public.document_type) to authenticated;

-- Same as Phase 3, except the starting extraction status follows eligibility and the job columns
-- start empty.
create or replace function private.documents_prepare_insert()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  head public.documents%rowtype;
begin
  new.storage_bucket := case when new.audience = 'internal' then 'internal-docs' else 'investor-docs' end;
  new.quarantine_path := new.org_id::text || '/' || new.id::text;
  new.storage_path := null;
  new.sha256 := null;
  new.scan_status := 'pending';
  new.scanned_at := null;
  new.visible_to_investor := (new.source = 'investor' and new.audience = 'investor');
  new.legal_hold := false;
  new.prohibited_content_flagged_at := null;
  new.extraction_status := case when private.extraction_eligible(new.doc_type) then 'not_started' else 'skipped' end;
  new.extraction_started_at := null;
  new.extraction_attempts := 0;
  new.extraction_error_code := null;
  new.retain_until := private.document_retain_until(new.org_id, new.entity_id, new.deal_id);

  if new.version_group_id is null or new.version_group_id = new.id then
    new.version_group_id := new.id;
    new.version := 1;
  else
    perform pg_advisory_xact_lock(hashtextextended(new.version_group_id::text, 0));
    select * into head from public.documents where id = new.version_group_id;
    if not found
       or head.org_id <> new.org_id
       or head.entity_id <> new.entity_id
       or head.deal_id is distinct from new.deal_id
       or head.audience <> new.audience
       or (new.source = 'investor' and head.request_id is distinct from new.request_id) then
      raise exception 'a new version must belong to the same document' using errcode = '23514';
    end if;
    select coalesce(max(d.version), 0) + 1 into new.version
    from public.documents d where d.version_group_id = new.version_group_id;
  end if;
  return new;
end;
$$;

-- Same as Phase 3, plus: a file that becomes clean is queued for extraction, and correcting
-- doc_type before extraction starts recomputes whether the AI reads it.
create or replace function private.documents_guard_update()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.id is distinct from old.id
     or new.org_id is distinct from old.org_id
     or new.source is distinct from old.source
     or new.uploaded_by is distinct from old.uploaded_by
     or new.created_at is distinct from old.created_at
     or new.version is distinct from old.version
     or new.version_group_id is distinct from old.version_group_id then
    raise exception 'that document column cannot be changed' using errcode = '42501';
  end if;
  if new.audience is distinct from old.audience and 'internal' in (old.audience, new.audience) then
    raise exception 'a document cannot move into or out of the internal audience; upload it again'
      using errcode = '42501';
  end if;
  if new.storage_bucket is distinct from old.storage_bucket then
    raise exception 'a document cannot change bucket' using errcode = '42501';
  end if;
  if old.scan_status = 'clean' and (new.scan_status <> 'clean'
                                    or new.storage_path is distinct from old.storage_path
                                    or new.sha256 is distinct from old.sha256) then
    raise exception 'a clean document''s file cannot be replaced; upload a new version' using errcode = '42501';
  end if;
  if new.deal_id is distinct from old.deal_id or new.entity_id is distinct from old.entity_id then
    new.retain_until := private.document_retain_until(new.org_id, new.entity_id, new.deal_id);
  elsif new.retain_until is distinct from old.retain_until
        and current_user not in ('postgres', 'service_role', 'supabase_admin') then
    raise exception 'retain_until is computed' using errcode = '42501';
  end if;

  -- Extraction eligibility follows a corrected type until the job has started.
  if new.doc_type is distinct from old.doc_type and old.extraction_status in ('not_started', 'queued', 'skipped') then
    new.extraction_status := case
      when not private.extraction_eligible(new.doc_type) then 'skipped'
      when new.scan_status = 'clean' then 'queued'
      else 'not_started'
    end;
    new.extraction_attempts := 0;
    new.extraction_error_code := null;
  end if;
  -- A file that just passed the scan is queued for the AI.
  if new.scan_status = 'clean' and old.scan_status <> 'clean' and new.extraction_status = 'not_started' then
    new.extraction_status := 'queued';
  end if;
  return new;
end;
$$;

-- Existing rows: other types never reach the AI; eligible clean files join the queue.
update public.documents set extraction_status = 'skipped'
 where extraction_status = 'not_started' and not private.extraction_eligible(doc_type);
update public.documents set extraction_status = 'queued'
 where extraction_status = 'not_started' and scan_status = 'clean' and private.extraction_eligible(doc_type);

-------------------------------------------------------------------------------
-- Types
-------------------------------------------------------------------------------
create type public.extraction_doc_type as enum (
  'alta_settlement',
  'hud1',
  'closing_disclosure',
  'appraisal_1004_1007',
  'urar_uad36',
  'owner_statement',
  'other'
);
create type public.extraction_review_status as enum ('pending', 'needs_review', 'approved', 'rejected', 'superseded');
create type public.extraction_validation_status as enum ('not_run', 'passed', 'failed');
grant usage on type public.extraction_doc_type to authenticated;
grant usage on type public.extraction_review_status to authenticated;
grant usage on type public.extraction_validation_status to authenticated;

-------------------------------------------------------------------------------
-- Field definitions per schema version. Mirrors src/lib/ai/schemas/*.ts.
--   cents         integer >= 0          signed_cents  integer (cash to close can go to the buyer)
--   date          'YYYY-MM-DD'          text          1-120 characters, no tax or account numbers
--   count         integer 0-1000
-------------------------------------------------------------------------------
create function private.extraction_field_kinds(p_schema_version text)
returns jsonb
language sql
immutable
set search_path = ''
as $$
  select case p_schema_version
    when 'settlement.v1' then jsonb_build_object(
      'contract_price', 'cents', 'loan_amount', 'cents', 'cash_to_close', 'signed_cents',
      'total_closing_costs', 'cents', 'earnest_money_credit', 'cents', 'seller_credits', 'cents',
      'prorations', 'signed_cents', 'closing_date', 'date', 'lender', 'text', 'title_company', 'text',
      'buyer_total_debits', 'cents', 'buyer_total_credits', 'cents',
      'seller_total_debits', 'cents', 'seller_total_credits', 'cents')
    when 'appraisal.v1' then jsonb_build_object(
      'appraised_value', 'cents', 'effective_date', 'date', 'report_date', 'date',
      'appraiser_name', 'text', 'market_rent', 'cents', 'comparable_count', 'count')
  end;
$$;
revoke all on function private.extraction_field_kinds(text) from public, anon, authenticated;

-- Refuses (22023) anything but the schema's fields, each null or {value, page}. p_partial: an
-- edit may send some of the fields; a new extraction must send all of them.
create function private.validate_extraction_fields(p_schema_version text, p_fields jsonb, p_partial boolean)
returns void
language plpgsql
immutable
set search_path = ''
as $$
declare
  kinds jsonb := private.extraction_field_kinds(p_schema_version);
  k text;
  v jsonb;
  kind text;
  val jsonb;
  num numeric;
  page_type text;
begin
  if kinds is null then
    raise exception 'unknown extraction schema' using errcode = '22023';
  end if;
  if jsonb_typeof(p_fields) is distinct from 'object' then
    raise exception 'fields must be an object' using errcode = '22023';
  end if;
  for k, v in select e.key, e.value from jsonb_each(p_fields) e loop
    kind := kinds ->> k;
    if kind is null then
      raise exception 'unknown field %', k using errcode = '22023';
    end if;
    continue when jsonb_typeof(v) = 'null';
    if jsonb_typeof(v) <> 'object' or exists (select 1 from jsonb_object_keys(v) o where o not in ('value', 'page')) then
      raise exception 'field % must be {value, page}', k using errcode = '22023';
    end if;
    page_type := coalesce(jsonb_typeof(v -> 'page'), 'null');
    if page_type <> 'null' then
      if page_type <> 'number' then
        raise exception 'page of % must be a whole number', k using errcode = '22023';
      end if;
      num := (v ->> 'page')::numeric;
      if num <> trunc(num) or num < 1 or num > 10000 then
        raise exception 'page of % must be a whole number', k using errcode = '22023';
      end if;
    end if;
    val := v -> 'value';
    if kind in ('cents', 'signed_cents', 'count') then
      if coalesce(jsonb_typeof(val), 'null') <> 'number' then
        raise exception 'field % must be a number', k using errcode = '22023';
      end if;
      num := (val #>> '{}')::numeric;
      if num <> trunc(num)
         or (kind = 'cents' and (num < 0 or num > 10000000000000))
         or (kind = 'signed_cents' and abs(num) > 10000000000000)
         or (kind = 'count' and (num < 0 or num > 1000)) then
        raise exception 'field % is out of range', k using errcode = '22023';
      end if;
    elsif kind = 'date' then
      if coalesce(jsonb_typeof(val), 'null') <> 'string' or (val #>> '{}') !~ '^\d{4}-\d{2}-\d{2}$' then
        raise exception 'field % must be a date', k using errcode = '22023';
      end if;
      begin
        perform (val #>> '{}')::date;
      exception when others then
        raise exception 'field % must be a date', k using errcode = '22023';
      end;
    elsif kind = 'text' then
      if coalesce(jsonb_typeof(val), 'null') <> 'string' or char_length(btrim(val #>> '{}')) not between 1 and 120 then
        raise exception 'field % must be 1-120 characters', k using errcode = '22023';
      end if;
      -- CLAUDE.md: never store Social Security, tax or account numbers.
      if (val #>> '{}') ~ '\d{3}-?\d{2}-?\d{4}' or (val #>> '{}') ~ '\d{9,}' then
        raise exception 'field % looks like a tax or account number', k using errcode = '22023';
      end if;
    end if;
  end loop;
  if not p_partial then
    for k in select jsonb_object_keys(kinds) loop
      if not p_fields ? k then
        raise exception 'field % is missing', k using errcode = '22023';
      end if;
    end loop;
  end if;
end;
$$;
revoke all on function private.validate_extraction_fields(text, jsonb, boolean) from public, anon, authenticated;

create function private.xf_cents(p_fields jsonb, p_key text)
returns bigint
language sql
immutable
set search_path = ''
as $$
  select case when jsonb_typeof(p_fields -> p_key -> 'value') = 'number'
              then (p_fields -> p_key ->> 'value')::numeric::bigint end;
$$;

create function private.xf_date(p_fields jsonb, p_key text)
returns date
language sql
immutable
set search_path = ''
as $$
  select case when jsonb_typeof(p_fields -> p_key -> 'value') = 'string'
                   and (p_fields -> p_key ->> 'value') ~ '^\d{4}-\d{2}-\d{2}$'
              then (p_fields -> p_key ->> 'value')::date end;
$$;

create function private.xf_text(p_fields jsonb, p_key text)
returns text
language sql
immutable
set search_path = ''
as $$
  select case when jsonb_typeof(p_fields -> p_key -> 'value') = 'string' then p_fields -> p_key ->> 'value' end;
$$;
revoke all on function private.xf_cents(jsonb, text) from public, anon, authenticated;
revoke all on function private.xf_date(jsonb, text) from public, anon, authenticated;
revoke all on function private.xf_text(jsonb, text) from public, anon, authenticated;

-------------------------------------------------------------------------------
-- document_extractions: what the AI read from one section of a document. ADMINS ONLY.
-------------------------------------------------------------------------------
create table public.document_extractions (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id),
  document_id uuid not null,
  doc_type_detected public.extraction_doc_type not null,
  page_start integer not null check (page_start >= 1),
  page_end integer not null,
  schema_version text not null check (schema_version ~ '^(settlement|appraisal)\.v[0-9]+$'),
  model_id text not null check (char_length(model_id) between 1 and 100),
  classifier_model_id text check (char_length(classifier_model_id) between 1 and 100),
  -- As the model returned it (after the scrubber). Never changes once reviewed.
  model_fields jsonb not null check (jsonb_typeof(model_fields) = 'object'),
  -- What the admin approves: the model's values plus any corrections.
  fields jsonb not null check (jsonb_typeof(fields) = 'object'),
  rent_schedule_detected boolean not null default false,
  -- The job run that produced it: sections of one run never supersede each other.
  run_id uuid,
  -- [{kind: instruction_text | sensitive_number_removed | conflict, field?, pages?}]. Codes only.
  flags jsonb not null default '[]'::jsonb check (jsonb_typeof(flags) = 'array'),
  status public.extraction_review_status not null default 'pending',
  validation_status public.extraction_validation_status not null default 'not_run',
  fields_edited_by uuid references public.profiles (id),
  fields_edited_at timestamptz,
  reviewed_by uuid references public.profiles (id),
  reviewed_at timestamptz,
  reject_reason text check (char_length(btrim(reject_reason)) between 1 and 500),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, org_id),
  foreign key (document_id, org_id) references public.documents (id, org_id) on delete cascade,
  constraint document_extractions_pages_ordered check (page_end >= page_start),
  -- The one rule that makes approval with failed checks impossible, for every role.
  constraint document_extractions_approved_needs_passed_checks check (
    status <> 'approved' or validation_status = 'passed'
  ),
  constraint document_extractions_schema_matches_type check (
    (doc_type_detected in ('alta_settlement', 'hud1', 'closing_disclosure') and schema_version like 'settlement.v%')
    or (doc_type_detected in ('appraisal_1004_1007', 'urar_uad36') and schema_version like 'appraisal.v%')
  )
);
create index document_extractions_document_id_org_id_idx on public.document_extractions (document_id, org_id);
create index document_extractions_org_status_idx on public.document_extractions (org_id, status, created_at desc);
create index document_extractions_fields_edited_by_idx on public.document_extractions (fields_edited_by);
create index document_extractions_reviewed_by_idx on public.document_extractions (reviewed_by);
comment on table public.document_extractions is
  'AI extraction of one document section. Admins only. Approval requires passed checks (CHECK constraint).';

create trigger document_extractions_set_updated_at
  before update on public.document_extractions
  for each row execute function private.set_updated_at();

-- Holds for every role, service role and postgres included.
create function private.document_extractions_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'DELETE' then
    -- Only when the document itself is deleted (its retention ended): the cascade removes it.
    if exists (select 1 from public.documents d where d.id = old.document_id) then
      raise exception 'extractions are kept with their document' using errcode = '42501';
    end if;
    return old;
  end if;
  if new.id is distinct from old.id
     or new.org_id is distinct from old.org_id
     or new.document_id is distinct from old.document_id
     or new.doc_type_detected is distinct from old.doc_type_detected
     or new.page_start is distinct from old.page_start
     or new.page_end is distinct from old.page_end
     or new.schema_version is distinct from old.schema_version
     or new.model_id is distinct from old.model_id
     or new.classifier_model_id is distinct from old.classifier_model_id
     or new.rent_schedule_detected is distinct from old.rent_schedule_detected
     or new.run_id is distinct from old.run_id
     or new.created_at is distinct from old.created_at then
    raise exception 'that extraction column cannot be changed' using errcode = '42501';
  end if;
  if new.model_fields is distinct from old.model_fields and old.status <> 'pending' then
    raise exception 'what the model returned cannot be changed' using errcode = '42501';
  end if;
  if old.status in ('rejected', 'superseded') then
    raise exception 'this extraction is closed' using errcode = '42501';
  end if;
  if old.status = 'approved' then
    if new.status <> 'superseded'
       or new.fields is distinct from old.fields
       or new.flags is distinct from old.flags
       or new.validation_status is distinct from old.validation_status
       or new.reviewed_by is distinct from old.reviewed_by
       or new.reviewed_at is distinct from old.reviewed_at then
      raise exception 'an approved extraction cannot be changed' using errcode = '42501';
    end if;
  end if;
  if new.status = 'approved' and old.status <> 'needs_review' then
    raise exception 'only an extraction waiting for review can be approved' using errcode = '42501';
  end if;
  if new.status = 'approved'
     and exists (select 1 from public.extraction_validations v where v.extraction_id = new.id and v.passed = false) then
    raise exception 'an extraction with a failed check cannot be approved' using errcode = '42501';
  end if;
  return new;
end;
$$;
revoke all on function private.document_extractions_guard() from public, anon, authenticated;

create trigger document_extractions_a_guard
  before update or delete on public.document_extractions
  for each row execute function private.document_extractions_guard();

-------------------------------------------------------------------------------
-- extraction_validations: result of each deterministic check. Admins only.
-- passed: true, false, or null = not checked (e.g. the deal record has no contract price).
-------------------------------------------------------------------------------
create table public.extraction_validations (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id),
  extraction_id uuid not null,
  check_name text not null check (check_name ~ '^[a-z0-9_]{1,60}$'),
  passed boolean,
  expected text check (char_length(expected) <= 200),
  actual text check (char_length(actual) <= 200),
  -- Fields to highlight on the review screen.
  fields text[] not null default '{}',
  created_at timestamptz not null default now(),
  foreign key (extraction_id, org_id) references public.document_extractions (id, org_id) on delete cascade
);
create index extraction_validations_extraction_id_org_id_idx on public.extraction_validations (extraction_id, org_id);
create index extraction_validations_org_id_idx on public.extraction_validations (org_id);
comment on table public.extraction_validations is
  'Math and consistency checks of an extraction. Written only by private.run_extraction_checks. Admins only.';

-------------------------------------------------------------------------------
-- ai_usage: one row per AI call. Admin read; service-role insert; append-only.
-------------------------------------------------------------------------------
create table public.ai_usage (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id),
  feature text not null check (feature ~ '^[a-z_]{1,40}$'),
  model_id text not null check (char_length(model_id) between 1 and 100),
  input_tokens integer not null check (input_tokens >= 0),
  output_tokens integer not null check (output_tokens >= 0),
  cached_tokens integer not null default 0 check (cached_tokens >= 0),
  cache_write_tokens integer not null default 0 check (cache_write_tokens >= 0),
  -- Null when the model has no price in src/lib/ai/pricing.ts.
  cost_usd numeric(12, 6) check (cost_usd >= 0),
  user_id uuid references public.profiles (id),
  -- Not a foreign key: usage rows outlive the documents they were about.
  document_id uuid,
  created_at timestamptz not null default now()
);
create index ai_usage_org_created_idx on public.ai_usage (org_id, created_at desc);
create index ai_usage_user_id_idx on public.ai_usage (user_id);
comment on table public.ai_usage is 'Model, tokens and cost of every AI call. Append-only.';

create function private.ai_usage_is_append_only()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  raise exception 'ai_usage is append-only' using errcode = '42501';
end;
$$;
revoke all on function private.ai_usage_is_append_only() from public, anon, authenticated;

create trigger ai_usage_no_update_or_delete
  before update or delete on public.ai_usage
  for each row execute function private.ai_usage_is_append_only();
create trigger ai_usage_no_truncate
  before truncate on public.ai_usage
  for each statement execute function private.ai_usage_is_append_only();

-------------------------------------------------------------------------------
-- deal_financials: approved, investor-audience, buyer-side values per deal. Written only by
-- public.approve_extraction. Phase 6 adds basis, as-of date, taxes, insurance and vacancy.
-------------------------------------------------------------------------------
create table public.deal_financials (
  deal_id uuid primary key,
  org_id uuid not null references public.organizations (id),
  purchase_price_cents bigint check (purchase_price_cents >= 0),
  loan_amount_cents bigint check (loan_amount_cents >= 0),
  cash_to_close_cents bigint,
  closing_costs_cents bigint check (closing_costs_cents >= 0),
  earnest_money_credit_cents bigint check (earnest_money_credit_cents >= 0),
  seller_credits_cents bigint check (seller_credits_cents >= 0),
  closing_date date,
  appraised_value_cents bigint check (appraised_value_cents >= 0),
  appraisal_effective_date date,
  -- The appraiser's market rent estimate, not the lease rent.
  market_rent_cents bigint check (market_rent_cents >= 0),
  settlement_extraction_id uuid references public.document_extractions (id) on delete set null,
  appraisal_extraction_id uuid references public.document_extractions (id) on delete set null,
  approved_by uuid references public.profiles (id),
  approved_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (deal_id, org_id) references public.deals (id, org_id)
);
create index deal_financials_deal_id_org_id_idx on public.deal_financials (deal_id, org_id);
create index deal_financials_org_id_idx on public.deal_financials (org_id);
create index deal_financials_settlement_extraction_id_idx on public.deal_financials (settlement_extraction_id);
create index deal_financials_appraisal_extraction_id_idx on public.deal_financials (appraisal_extraction_id);
create index deal_financials_approved_by_idx on public.deal_financials (approved_by);
comment on table public.deal_financials is
  'Approved figures from the investor''s own documents (buyer side). Written only by approve_extraction.';

create trigger deal_financials_set_updated_at
  before update on public.deal_financials
  for each row execute function private.set_updated_at();

-- Admins of the deal's organization and the entity's owner, co-owner and viewers.
create function private.can_read_deal_financials(p_deal_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.deals d
    where d.id = p_deal_id
      and (
        private.has_org_role(d.org_id, array['admin']::public.org_role[])
        or private.is_entity_member(d.entity_id, array['owner', 'co_owner', 'viewer']::public.entity_role[])
      )
  );
$$;
revoke all on function private.can_read_deal_financials(uuid) from public, anon;
grant execute on function private.can_read_deal_financials(uuid) to authenticated;

-------------------------------------------------------------------------------
-- Checks. Rewrites the extraction's validations and sets validation_status. A check that does
-- not apply to the form is not run (no row); a check whose inputs are missing fails.
-------------------------------------------------------------------------------
create function private.add_extraction_check(
  p_extraction_id uuid, p_org_id uuid, p_name text, p_passed boolean,
  p_expected text, p_actual text, p_fields text[])
returns void
language sql
security definer
set search_path = ''
as $$
  insert into public.extraction_validations (org_id, extraction_id, check_name, passed, expected, actual, fields)
  values (p_org_id, p_extraction_id, p_name, p_passed, p_expected, p_actual, p_fields);
$$;
revoke all on function private.add_extraction_check(uuid, uuid, text, boolean, text, text, text[]) from public, anon, authenticated;

create function private.run_extraction_checks(p_extraction_id uuid)
returns public.extraction_validation_status
language plpgsql
security definer
set search_path = ''
as $$
declare
  x public.document_extractions%rowtype;
  doc public.documents%rowtype;
  tol bigint;
  f jsonb;
  debits bigint;
  credits bigint;
  cash bigint;
  price bigint;
  record_price bigint;
  eff date;
  rep date;
  conflict record;
  result public.extraction_validation_status;
begin
  select * into x from public.document_extractions where id = p_extraction_id for update;
  if not found then
    raise exception 'extraction not found' using errcode = 'P0002';
  end if;
  if x.status not in ('pending', 'needs_review') then
    return x.validation_status;
  end if;
  select * into doc from public.documents where id = x.document_id;
  select o.extraction_tolerance_cents into tol from public.organizations o where o.id = x.org_id;
  f := x.fields;
  delete from public.extraction_validations where extraction_id = x.id;

  if x.schema_version like 'settlement.%' then
    debits := private.xf_cents(f, 'buyer_total_debits');
    credits := private.xf_cents(f, 'buyer_total_credits');
    cash := private.xf_cents(f, 'cash_to_close');

    if x.doc_type_detected = 'alta_settlement' then
      perform private.add_extraction_check(x.id, x.org_id, 'buyer_debits_equal_credits',
        debits is not null and credits is not null and abs(debits - credits) <= tol,
        credits::text, debits::text, array['buyer_total_debits', 'buyer_total_credits']);
      debits := private.xf_cents(f, 'seller_total_debits');
      credits := private.xf_cents(f, 'seller_total_credits');
      perform private.add_extraction_check(x.id, x.org_id, 'seller_debits_equal_credits',
        debits is not null and credits is not null and abs(debits - credits) <= tol,
        credits::text, debits::text, array['seller_total_debits', 'seller_total_credits']);
    elsif x.doc_type_detected = 'hud1' then
      -- Line 120 (gross amount due from borrower) - line 220 (paid by or for borrower) = line 303.
      perform private.add_extraction_check(x.id, x.org_id, 'hud1_line_120_minus_220_equals_303',
        debits is not null and credits is not null and cash is not null and abs((debits - credits) - cash) <= tol,
        (debits - credits)::text, cash::text, array['buyer_total_debits', 'buyer_total_credits', 'cash_to_close']);
    elsif x.doc_type_detected = 'closing_disclosure' then
      -- Due from borrower at closing - paid already by or on behalf of borrower = cash to close.
      perform private.add_extraction_check(x.id, x.org_id, 'cd_due_minus_paid_equals_cash_to_close',
        debits is not null and credits is not null and cash is not null and abs((debits - credits) - cash) <= tol,
        (debits - credits)::text, cash::text, array['buyer_total_debits', 'buyer_total_credits', 'cash_to_close']);
    end if;

    -- The contract price against the deal record. Internal documents are the company's own
    -- purchase, so they are compared with the acquisition price.
    price := private.xf_cents(f, 'contract_price');
    if doc.audience = 'internal' then
      select i.acquisition_price_cents into record_price from public.deal_internal i where i.deal_id = doc.deal_id;
    else
      select d.contract_price_cents into record_price from public.deals d where d.id = doc.deal_id;
    end if;
    perform private.add_extraction_check(x.id, x.org_id, 'contract_price_matches_deal',
      case when record_price is null then null
           else price is not null and abs(price - record_price) <= tol end,
      record_price::text, price::text, array['contract_price']);

  elsif x.schema_version like 'appraisal.%' then
    eff := private.xf_date(f, 'effective_date');
    rep := private.xf_date(f, 'report_date');
    perform private.add_extraction_check(x.id, x.org_id, 'effective_date_on_or_before_report_date',
      eff is not null and rep is not null and eff <= rep,
      rep::text, eff::text, array['effective_date', 'report_date']);
    if x.rent_schedule_detected then
      perform private.add_extraction_check(x.id, x.org_id, 'market_rent_present_with_rent_schedule',
        private.xf_cents(f, 'market_rent') is not null,
        null, private.xf_cents(f, 'market_rent')::text, array['market_rent']);
    end if;
  end if;

  -- Parts of a long document that disagreed on a field, until an admin sets that field.
  for conflict in
    select e ->> 'field' as field from jsonb_array_elements(x.flags) e where e ->> 'kind' = 'conflict'
  loop
    perform private.add_extraction_check(x.id, x.org_id, 'no_conflicting_values', false,
      null, null, array[conflict.field]);
  end loop;

  result := case
    when exists (select 1 from public.extraction_validations v where v.extraction_id = x.id and v.passed = false)
      then 'failed'::public.extraction_validation_status
    else 'passed'::public.extraction_validation_status
  end;
  update public.document_extractions set validation_status = result where id = x.id;
  return result;
end;
$$;
revoke all on function private.run_extraction_checks(uuid) from public, anon, authenticated;

-- Raises 42501 unless the caller is an active admin of the organization on a two-factor session.
create function private.require_extraction_admin(p_org_id uuid)
returns void
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if ((select auth.jwt()) ->> 'aal') is distinct from 'aal2'
     or not private.has_org_role(p_org_id, array['admin']::public.org_role[])
     or not exists (select 1 from public.profiles p where p.id = (select auth.uid()) and p.deactivated_at is null) then
    raise exception 'only an active admin with two-factor can review extractions' using errcode = '42501';
  end if;
end;
$$;
revoke all on function private.require_extraction_admin(uuid) from public, anon, authenticated;

-------------------------------------------------------------------------------
-- Pipeline functions: service role only.
-------------------------------------------------------------------------------

-- Saves one extraction, supersedes earlier unreviewed ones of the same document and schema
-- from other runs (a file can hold two statements; one run records both), runs the checks and
-- leaves it waiting for review. Returns its id.
create function public.record_extraction(
  p_document_id uuid,
  p_doc_type_detected public.extraction_doc_type,
  p_page_start integer,
  p_page_end integer,
  p_schema_version text,
  p_model_id text,
  p_classifier_model_id text,
  p_fields jsonb,
  p_flags jsonb,
  p_rent_schedule_detected boolean,
  p_id uuid default null,
  p_run_id uuid default null)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  doc public.documents%rowtype;
  new_id uuid := coalesce(p_id, gen_random_uuid());
begin
  select * into doc from public.documents where id = p_document_id;
  if not found or not private.extraction_eligible(doc.doc_type) or doc.scan_status <> 'clean' then
    raise exception 'that document is not extracted' using errcode = '22023';
  end if;
  perform private.validate_extraction_fields(p_schema_version, p_fields, false);
  if jsonb_typeof(coalesce(p_flags, '[]'::jsonb)) <> 'array' then
    raise exception 'flags must be an array' using errcode = '22023';
  end if;

  update public.document_extractions e
     set status = 'superseded'
   where e.document_id = p_document_id
     and e.status in ('pending', 'needs_review')
     and split_part(e.schema_version, '.', 1) = split_part(p_schema_version, '.', 1)
     and (p_run_id is null or e.run_id is distinct from p_run_id);

  insert into public.document_extractions (
    id, org_id, document_id, doc_type_detected, page_start, page_end, schema_version, model_id,
    classifier_model_id, model_fields, fields, rent_schedule_detected, run_id, flags, status)
  values (
    new_id, doc.org_id, doc.id, p_doc_type_detected, p_page_start, p_page_end, p_schema_version, p_model_id,
    p_classifier_model_id, p_fields, p_fields, coalesce(p_rent_schedule_detected, false), p_run_id, coalesce(p_flags, '[]'::jsonb),
    'pending');
  perform private.run_extraction_checks(new_id);
  update public.document_extractions set status = 'needs_review' where id = new_id;
  return new_id;
end;
$$;
revoke all on function public.record_extraction(uuid, public.extraction_doc_type, integer, integer, text, text, text, jsonb, jsonb, boolean, uuid, uuid)
  from public, anon, authenticated;
grant execute on function public.record_extraction(uuid, public.extraction_doc_type, integer, integer, text, text, text, jsonb, jsonb, boolean, uuid, uuid)
  to service_role;

-- Claims up to p_limit queued documents (or just p_document_id) in one UPDATE ... RETURNING.
-- First, jobs stuck in processing for 15 minutes go back to the queue, and jobs that used their
-- 3 attempts fail with max_attempts.
create function public.claim_extraction_jobs(p_limit integer default 5, p_document_id uuid default null)
returns table (id uuid, org_id uuid, attempts smallint)
language plpgsql
security definer
set search_path = ''
as $$
#variable_conflict use_column
begin
  update public.documents d
     set extraction_status = case when d.extraction_attempts >= 3 then 'failed' else 'queued' end::public.extraction_status,
         extraction_error_code = case when d.extraction_attempts >= 3 then 'max_attempts' else 'stale' end
   where d.extraction_status = 'processing'
     and d.extraction_started_at < now() - interval '15 minutes';
  update public.documents d
     set extraction_status = 'failed', extraction_error_code = 'max_attempts'
   where d.extraction_status = 'queued' and d.extraction_attempts >= 3;

  return query
  update public.documents d
     set extraction_status = 'processing',
         extraction_started_at = now(),
         extraction_attempts = d.extraction_attempts + 1
   where d.id in (
     select q.id from public.documents q
      where q.extraction_status = 'queued'
        and q.scan_status = 'clean'
        and (p_document_id is null or q.id = p_document_id)
      order by q.updated_at
      limit greatest(1, least(coalesce(p_limit, 5), 50))
      for update skip locked)
     and d.extraction_status = 'queued'
  returning d.id, d.org_id, d.extraction_attempts;
end;
$$;
revoke all on function public.claim_extraction_jobs(integer, uuid) from public, anon, authenticated;
grant execute on function public.claim_extraction_jobs(integer, uuid) to service_role;

-------------------------------------------------------------------------------
-- Review functions: active admins with two-factor, through their own session.
-------------------------------------------------------------------------------

-- Corrects some fields of an extraction waiting for review and re-runs the checks.
create function public.update_extraction_fields(p_extraction_id uuid, p_fields jsonb)
returns public.extraction_validation_status
language plpgsql
security definer
set search_path = ''
as $$
declare
  x public.document_extractions%rowtype;
begin
  select * into x from public.document_extractions where id = p_extraction_id for update;
  if not found then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  perform private.require_extraction_admin(x.org_id);
  if x.status <> 'needs_review' then
    raise exception 'only an extraction waiting for review can be edited' using errcode = '55000';
  end if;
  perform private.validate_extraction_fields(x.schema_version, p_fields, true);
  update public.document_extractions
     set fields = x.fields || p_fields,
         -- A conflict is settled once an admin sets the field.
         flags = coalesce((
           select jsonb_agg(e) from jsonb_array_elements(x.flags) e
            where not (e ->> 'kind' = 'conflict' and p_fields ? (e ->> 'field'))), '[]'::jsonb),
         fields_edited_by = (select auth.uid()),
         fields_edited_at = now()
   where id = x.id;
  return private.run_extraction_checks(x.id);
end;
$$;

-- Approves an extraction whose checks pass right now, then writes its values (see the header).
-- Returns 'approved', 'checks_failed' (the re-run checks are saved) or 'flags_not_reviewed'.
create function public.approve_extraction(p_extraction_id uuid, p_flags_reviewed boolean default false)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  x public.document_extractions%rowtype;
  doc public.documents%rowtype;
  f jsonb;
  actor uuid := (select auth.uid());
begin
  select * into x from public.document_extractions where id = p_extraction_id for update;
  if not found then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  perform private.require_extraction_admin(x.org_id);
  if x.status <> 'needs_review' then
    raise exception 'only an extraction waiting for review can be approved' using errcode = '55000';
  end if;
  -- Two statements on purpose: one SQL expression would read the check rows from before the re-run.
  if private.run_extraction_checks(x.id) <> 'passed' then
    return 'checks_failed';
  end if;
  if exists (select 1 from public.extraction_validations v where v.extraction_id = x.id and v.passed = false) then
    return 'checks_failed';
  end if;
  if not coalesce(p_flags_reviewed, false)
     and exists (select 1 from jsonb_array_elements(x.flags) e where e ->> 'kind' in ('instruction_text', 'sensitive_number_removed')) then
    return 'flags_not_reviewed';
  end if;

  update public.document_extractions e
     set status = 'superseded'
   where e.document_id = x.document_id
     and e.status = 'approved'
     and split_part(e.schema_version, '.', 1) = split_part(x.schema_version, '.', 1)
     and e.id <> x.id;
  update public.document_extractions
     set status = 'approved', reviewed_by = actor, reviewed_at = now()
   where id = x.id;

  select * into doc from public.documents where id = x.document_id;
  f := x.fields;
  -- Estimates never overwrite actual figures.
  if doc.deal_id is null or doc.doc_type = 'estimated_closing_statement' then
    return 'approved';
  end if;

  if doc.audience = 'investor' and x.schema_version like 'settlement.%' then
    insert into public.deal_financials as t (
      deal_id, org_id, purchase_price_cents, loan_amount_cents, cash_to_close_cents, closing_costs_cents,
      earnest_money_credit_cents, seller_credits_cents, closing_date, settlement_extraction_id, approved_by, approved_at)
    values (
      doc.deal_id, doc.org_id, private.xf_cents(f, 'contract_price'), private.xf_cents(f, 'loan_amount'),
      private.xf_cents(f, 'cash_to_close'), private.xf_cents(f, 'total_closing_costs'),
      private.xf_cents(f, 'earnest_money_credit'), private.xf_cents(f, 'seller_credits'),
      private.xf_date(f, 'closing_date'), x.id, actor, now())
    on conflict (deal_id) do update set
      purchase_price_cents = excluded.purchase_price_cents,
      loan_amount_cents = excluded.loan_amount_cents,
      cash_to_close_cents = excluded.cash_to_close_cents,
      closing_costs_cents = excluded.closing_costs_cents,
      earnest_money_credit_cents = excluded.earnest_money_credit_cents,
      seller_credits_cents = excluded.seller_credits_cents,
      closing_date = excluded.closing_date,
      settlement_extraction_id = excluded.settlement_extraction_id,
      approved_by = excluded.approved_by,
      approved_at = excluded.approved_at;
  elsif doc.audience = 'investor' and x.schema_version like 'appraisal.%' then
    insert into public.deal_financials as t (
      deal_id, org_id, appraised_value_cents, appraisal_effective_date, market_rent_cents,
      appraisal_extraction_id, approved_by, approved_at)
    values (
      doc.deal_id, doc.org_id, private.xf_cents(f, 'appraised_value'), private.xf_date(f, 'effective_date'),
      private.xf_cents(f, 'market_rent'), x.id, actor, now())
    on conflict (deal_id) do update set
      appraised_value_cents = excluded.appraised_value_cents,
      appraisal_effective_date = excluded.appraisal_effective_date,
      market_rent_cents = excluded.market_rent_cents,
      appraisal_extraction_id = excluded.appraisal_extraction_id,
      approved_by = excluded.approved_by,
      approved_at = excluded.approved_at;
  elsif doc.audience = 'internal' and x.schema_version like 'settlement.%' then
    insert into public.deal_internal as t (deal_id, org_id, acquisition_price_cents, updated_by)
    values (doc.deal_id, doc.org_id, private.xf_cents(f, 'contract_price'), actor)
    on conflict (deal_id) do update set
      acquisition_price_cents = excluded.acquisition_price_cents,
      updated_by = excluded.updated_by;
  end if;
  -- Lender-audience documents and internal appraisals: values stay in the admin-only extraction.
  return 'approved';
end;
$$;

create function public.reject_extraction(p_extraction_id uuid, p_reason text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  x public.document_extractions%rowtype;
begin
  select * into x from public.document_extractions where id = p_extraction_id for update;
  if not found then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  perform private.require_extraction_admin(x.org_id);
  if x.status <> 'needs_review' then
    raise exception 'only an extraction waiting for review can be rejected' using errcode = '55000';
  end if;
  update public.document_extractions
     set status = 'rejected', reject_reason = btrim(p_reason), reviewed_by = (select auth.uid()), reviewed_at = now()
   where id = x.id;
end;
$$;

-- Puts a failed or finished document back in the queue with fresh attempts.
create function public.requeue_extraction(p_document_id uuid)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  doc public.documents%rowtype;
begin
  select * into doc from public.documents where id = p_document_id for update;
  if not found then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  perform private.require_extraction_admin(doc.org_id);
  if not private.extraction_eligible(doc.doc_type) or doc.scan_status <> 'clean'
     or doc.extraction_status not in ('failed', 'extracted', 'not_started') then
    return false;
  end if;
  update public.documents
     set extraction_status = 'queued', extraction_attempts = 0, extraction_error_code = null
   where id = doc.id;
  return true;
end;
$$;

revoke all on function public.update_extraction_fields(uuid, jsonb) from public, anon;
revoke all on function public.approve_extraction(uuid, boolean) from public, anon;
revoke all on function public.reject_extraction(uuid, text) from public, anon;
revoke all on function public.requeue_extraction(uuid) from public, anon;
grant execute on function public.update_extraction_fields(uuid, jsonb) to authenticated;
grant execute on function public.approve_extraction(uuid, boolean) to authenticated;
grant execute on function public.reject_extraction(uuid, text) to authenticated;
grant execute on function public.requeue_extraction(uuid) to authenticated;

-------------------------------------------------------------------------------
-- Grants: reads only. Every write goes through the functions above or the service role.
-------------------------------------------------------------------------------
revoke all on public.document_extractions from anon, authenticated;
revoke all on public.extraction_validations from anon, authenticated;
revoke all on public.ai_usage from anon, authenticated;
revoke all on public.deal_financials from anon, authenticated;
-- The service role writes these only through record_extraction (the pipeline); approval and
-- edits go through the admin functions. No direct writes, so no route can skip the checks.
revoke insert, update, delete, truncate on public.document_extractions, public.extraction_validations, public.deal_financials
  from service_role;
revoke update, delete, truncate on public.ai_usage from service_role;
grant select on public.document_extractions to authenticated;
grant select on public.extraction_validations to authenticated;
grant select on public.ai_usage to authenticated;
grant select on public.deal_financials to authenticated;

-------------------------------------------------------------------------------
-- RLS
-------------------------------------------------------------------------------
alter table public.document_extractions enable row level security;
alter table public.extraction_validations enable row level security;
alter table public.ai_usage enable row level security;
alter table public.deal_financials enable row level security;

create policy document_extractions_require_aal2
  on public.document_extractions as restrictive for all to authenticated
  using (((select auth.jwt()) ->> 'aal') = 'aal2')
  with check (((select auth.jwt()) ->> 'aal') = 'aal2');

create policy document_extractions_select_admins
  on public.document_extractions for select to authenticated
  using ((select private.has_org_role(org_id, array['admin']::public.org_role[])));

create policy extraction_validations_require_aal2
  on public.extraction_validations as restrictive for all to authenticated
  using (((select auth.jwt()) ->> 'aal') = 'aal2')
  with check (((select auth.jwt()) ->> 'aal') = 'aal2');

create policy extraction_validations_select_admins
  on public.extraction_validations for select to authenticated
  using ((select private.has_org_role(org_id, array['admin']::public.org_role[])));

create policy ai_usage_require_aal2
  on public.ai_usage as restrictive for all to authenticated
  using (((select auth.jwt()) ->> 'aal') = 'aal2')
  with check (((select auth.jwt()) ->> 'aal') = 'aal2');

create policy ai_usage_select_admins
  on public.ai_usage for select to authenticated
  using ((select private.has_org_role(org_id, array['admin']::public.org_role[])));

create policy deal_financials_require_aal2
  on public.deal_financials as restrictive for all to authenticated
  using (((select auth.jwt()) ->> 'aal') = 'aal2')
  with check (((select auth.jwt()) ->> 'aal') = 'aal2');

create policy deal_financials_select_admins_and_members
  on public.deal_financials for select to authenticated
  using ((select private.can_read_deal_financials(deal_id)));
