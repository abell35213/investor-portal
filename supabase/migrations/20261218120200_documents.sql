-- Phase 3: the document vault.
--
-- A row per uploaded file version. The bytes live in Storage:
--   quarantine     every upload lands here first; no session role can read it (no policies).
--   investor-docs  clean files of every audience except internal.
--   internal-docs  clean internal files (acquisition statement, rehab budget, invoices). Admins only.
-- A CHECK ties audience = 'internal' to the internal-docs bucket, and no update can move a
-- document into or out of the internal audience: that takes a new upload.
--
-- Who reads a row (docs/SPEC.md "Row-level security rules"):
--   * Admins: every document in their organization.
--   * Agents: non-internal documents of deals they are actively assigned to, except W-9 and
--     proof of funds.
--   * Investors (owner, co-owner, viewer of the entity): only when audience = 'investor',
--     visible_to_investor = true and scan_status = 'clean'. W-9 and proof of funds: owner and
--     co-owner only (viewers never).
--   * Crew: nothing (Phase 4 adds photos, not documents).
--
-- Who writes:
--   * Admins upload anything; agents upload investor or lender documents on assigned deals;
--     investor owners and co-owners upload only into an open or rejected request of their
--     entity. Every new row starts pending; only the server (service role, after the malware
--     scan) sets the scan result, fingerprint and final storage path.
--   * Admins flip visible_to_investor and legal_hold and correct doc_type.
--
-- Retention: retain_until = closing or termination date + organizations.retention_years.
-- A trigger refuses every delete (any role, service role and postgres included) before
-- retain_until, while it is unknown (deal still open), or under legal hold. The one exception:
-- a W-9 or proof of funds an admin flagged for showing full tax or bank numbers, within 30
-- days of upload and never under legal hold, so it can be purged (CLAUDE.md: never store them).

create table public.documents (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id),
  entity_id uuid not null,
  deal_id uuid,
  request_id uuid,
  doc_type public.document_type not null,
  audience public.document_audience not null,
  source public.document_source not null,
  file_name text not null check (char_length(btrim(file_name)) between 1 and 255),
  mime_type text not null check (mime_type in ('application/pdf', 'image/jpeg', 'image/png')),
  size_bytes integer not null check (size_bytes between 1 and 26214400),  -- 25 MB
  -- Set by the insert trigger from the audience; the default only satisfies NOT NULL until then.
  storage_bucket text not null default 'investor-docs' check (storage_bucket in ('investor-docs', 'internal-docs')),
  storage_path text check (char_length(storage_path) <= 500),
  quarantine_path text check (char_length(quarantine_path) <= 500),
  sha256 text check (sha256 ~ '^[0-9a-f]{64}$'),
  version integer not null default 1 check (version >= 1),
  version_group_id uuid not null,
  visible_to_investor boolean not null default false,
  scan_status public.scan_status not null default 'pending',
  scanned_at timestamptz,
  retain_until date,
  legal_hold boolean not null default false,
  prohibited_content_flagged_at timestamptz,
  extraction_status public.extraction_status not null default 'not_started',
  uploaded_by uuid references public.profiles (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, org_id),
  unique (version_group_id, version),
  foreign key (entity_id, org_id) references public.investing_entities (id, org_id),
  foreign key (deal_id, entity_id) references public.deals (id, entity_id) on update cascade,
  foreign key (request_id, entity_id) references public.document_requests (id, entity_id) on update cascade,
  constraint documents_internal_in_internal_bucket check (
    (audience = 'internal') = (storage_bucket = 'internal-docs')
  ),
  constraint documents_internal_belongs_to_deal check (audience <> 'internal' or deal_id is not null),
  constraint documents_visible_only_investor_audience check (not visible_to_investor or audience = 'investor'),
  constraint documents_clean_has_file check (
    scan_status <> 'clean' or (storage_path is not null and sha256 is not null)
  ),
  constraint documents_flag_only_sensitive check (
    prohibited_content_flagged_at is null or doc_type in ('w9', 'proof_of_funds')
  )
);
create unique index documents_storage_object_key on public.documents (storage_bucket, storage_path)
  where storage_path is not null;
create index documents_entity_id_org_id_idx on public.documents (entity_id, org_id);
create index documents_deal_id_entity_id_idx on public.documents (deal_id, entity_id);
create index documents_request_id_entity_id_idx on public.documents (request_id, entity_id);
create index documents_org_id_idx on public.documents (org_id);
create index documents_uploaded_by_idx on public.documents (uploaded_by);
create index documents_scan_pending_idx on public.documents (created_at) where scan_status = 'pending';
comment on table public.documents is
  'Document vault. Investors read only audience=investor, visible_to_investor and scan_status=clean rows.';
comment on column public.documents.sha256 is 'SHA-256 of the stored (sanitized) file.';
comment on column public.documents.retain_until is
  'Deletes are refused before this date, while it is null (deal still open) and under legal hold.';

create trigger documents_set_updated_at
  before update on public.documents
  for each row execute function private.set_updated_at();

-------------------------------------------------------------------------------
-- Retention date: closing or termination + the organization's retention years.
--   deal document:   that deal's date; null while the deal is open.
--   entity document: the latest date among the entity's deals; null while any is open or
--                    the entity has no deal yet.
-------------------------------------------------------------------------------
create function private.document_retain_until(p_org_id uuid, p_entity_id uuid, p_deal_id uuid)
returns date
language sql
stable
security definer
set search_path = ''
as $$
  with years as (
    select o.retention_years from public.organizations o where o.id = p_org_id
  ),
  ended as (
    select coalesce(d.closed_on, d.terminated_on) as ended_on
    from public.deals d
    where (p_deal_id is not null and d.id = p_deal_id)
       or (p_deal_id is null and d.entity_id = p_entity_id)
  )
  select case
    when not exists (select 1 from ended) or exists (select 1 from ended where ended_on is null) then null
    else ((select max(ended_on) from ended) + make_interval(years => (select retention_years from years)))::date
  end;
$$;
revoke all on function private.document_retain_until(uuid, uuid, uuid) from public, anon, authenticated;

-------------------------------------------------------------------------------
-- Read helper, used by the storage policy and the server. SECURITY DEFINER, empty search_path.
-------------------------------------------------------------------------------
create function private.can_read_document(p_document_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.documents d
    where d.id = p_document_id
      and (
        private.has_org_role(d.org_id, array['admin']::public.org_role[])
        or (
          d.audience <> 'internal'
          and d.doc_type not in ('w9', 'proof_of_funds')
          and d.deal_id is not null
          and private.is_active_agent(d.deal_id)
        )
        or (
          d.audience = 'investor'
          and d.visible_to_investor
          and d.scan_status = 'clean'
          and private.is_entity_member(
            d.entity_id,
            case when d.doc_type in ('w9', 'proof_of_funds')
              then array['owner', 'co_owner']::public.entity_role[]
              else array['owner', 'co_owner', 'viewer']::public.entity_role[]
            end)
        )
      )
  );
$$;

-- An investor owner or co-owner may upload into this request: it belongs to their entity,
-- matches the document's deal and type, and is waiting for an upload (open or rejected).
create function private.can_upload_to_request(
  p_request_id uuid, p_entity_id uuid, p_deal_id uuid, p_doc_type public.document_type)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.document_requests r
    where r.id = p_request_id
      and r.entity_id = p_entity_id
      and r.deal_id is not distinct from p_deal_id
      and r.doc_type = p_doc_type
      and r.status in ('open', 'rejected')
      and private.is_entity_member(r.entity_id, array['owner', 'co_owner']::public.entity_role[])
  );
$$;

revoke all on function private.can_read_document(uuid) from public, anon;
revoke all on function private.can_upload_to_request(uuid, uuid, uuid, public.document_type) from public, anon;
grant execute on function private.can_read_document(uuid) to authenticated;
grant execute on function private.can_upload_to_request(uuid, uuid, uuid, public.document_type) to authenticated;

-------------------------------------------------------------------------------
-- New rows. BEFORE INSERT, SECURITY DEFINER (reads earlier versions the caller may not see).
-- Whatever the caller sends, a new document starts pending, hidden unless it is the
-- investor's own upload, outside any final storage path, and with a computed retention date.
-------------------------------------------------------------------------------
create function private.documents_prepare_insert()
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
  new.extraction_status := case when new.doc_type in ('w9', 'proof_of_funds') then 'skipped' else 'not_started' end;
  new.retain_until := private.document_retain_until(new.org_id, new.entity_id, new.deal_id);

  -- Versions: no group means a new document (version 1). A group must be an earlier
  -- document of the same entity, deal and audience; investors may only add versions within
  -- the same request. Numbering is serialized per group.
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
revoke all on function private.documents_prepare_insert() from public, anon, authenticated;

create trigger documents_a_prepare_insert
  before insert on public.documents
  for each row execute function private.documents_prepare_insert();

-------------------------------------------------------------------------------
-- Updates. Column grants already limit clients to visible_to_investor, legal_hold, doc_type
-- and the prohibited-content flag; this guard holds for every role, service role included.
-------------------------------------------------------------------------------
create function private.documents_guard_update()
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
  -- A clean file stays clean: its stored bytes and fingerprint never change.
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
  return new;
end;
$$;
revoke all on function private.documents_guard_update() from public, anon, authenticated;

create trigger documents_a_guard_update
  before update on public.documents
  for each row execute function private.documents_guard_update();

-------------------------------------------------------------------------------
-- Deletes and truncation: retention and legal hold. Applies to every role.
-------------------------------------------------------------------------------
create function private.documents_enforce_retention()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'TRUNCATE' then
    raise exception 'documents cannot be truncated (record retention)' using errcode = '42501';
  end if;
  if old.legal_hold then
    raise exception 'document % is under legal hold', old.id using errcode = '42501';
  end if;
  -- The purge exception: a flagged W-9 or proof of funds within 30 days of upload.
  if old.prohibited_content_flagged_at is not null
     and old.doc_type in ('w9', 'proof_of_funds')
     and old.created_at > now() - interval '30 days' then
    return old;
  end if;
  if old.retain_until is null then
    raise exception 'document % must be kept: its deal has not closed or been terminated', old.id
      using errcode = '42501';
  end if;
  if current_date < old.retain_until then
    raise exception 'document % must be kept until %', old.id, old.retain_until using errcode = '42501';
  end if;
  return old;
end;
$$;
revoke all on function private.documents_enforce_retention() from public, anon, authenticated;

create trigger documents_enforce_retention
  before delete on public.documents
  for each row execute function private.documents_enforce_retention();
create trigger documents_no_truncate
  before truncate on public.documents
  for each statement execute function private.documents_enforce_retention();

-------------------------------------------------------------------------------
-- Keep retain_until current when a deal closes or ends, or the organization's setting changes.
-------------------------------------------------------------------------------
create function private.documents_retention_follow_deal()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.documents d
     set retain_until = private.document_retain_until(d.org_id, d.entity_id, d.deal_id)
   where d.deal_id = new.id
      or (d.deal_id is null and d.entity_id in (old.entity_id, new.entity_id));
  return null;
end;
$$;
revoke all on function private.documents_retention_follow_deal() from public, anon, authenticated;

create trigger deals_documents_retention
  after update of closed_on, terminated_on, entity_id on public.deals
  for each row execute function private.documents_retention_follow_deal();

-- A new deal for an entity reopens the clock on its entity-level documents.
create trigger deals_documents_retention_on_insert
  after insert on public.deals
  for each row execute function private.documents_retention_follow_deal();

create function private.documents_retention_follow_org()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.documents d
     set retain_until = private.document_retain_until(d.org_id, d.entity_id, d.deal_id)
   where d.org_id = new.id;
  return null;
end;
$$;
revoke all on function private.documents_retention_follow_org() from public, anon, authenticated;

create trigger organizations_documents_retention
  after update of retention_years on public.organizations
  for each row execute function private.documents_retention_follow_org();

-------------------------------------------------------------------------------
-- Grants
-------------------------------------------------------------------------------
revoke all on public.documents from anon, authenticated;
revoke truncate on public.documents from service_role;
grant select on public.documents to authenticated;
grant insert (id, org_id, entity_id, deal_id, request_id, doc_type, audience, source, file_name, mime_type,
              size_bytes, version_group_id, uploaded_by)
  on public.documents to authenticated;
grant update (visible_to_investor, legal_hold, doc_type, prohibited_content_flagged_at)
  on public.documents to authenticated;
grant delete on public.documents to authenticated;

-------------------------------------------------------------------------------
-- RLS
-------------------------------------------------------------------------------
alter table public.documents enable row level security;

create policy documents_require_aal2
  on public.documents
  as restrictive
  for all
  to authenticated
  using (((select auth.jwt()) ->> 'aal') = 'aal2')
  with check (((select auth.jwt()) ->> 'aal') = 'aal2');

create policy documents_select_admins
  on public.documents
  for select
  to authenticated
  using ((select private.has_org_role(org_id, array['admin']::public.org_role[])));

create policy documents_select_assigned_agents
  on public.documents
  for select
  to authenticated
  using (
    audience <> 'internal'
    and doc_type not in ('w9', 'proof_of_funds')
    and deal_id is not null
    and (select private.is_active_agent(deal_id))
  );

create policy documents_select_entity_members
  on public.documents
  for select
  to authenticated
  using (
    audience = 'investor'
    and visible_to_investor
    and scan_status = 'clean'
    and (select private.is_entity_member(
      entity_id,
      case when doc_type in ('w9', 'proof_of_funds')
        then array['owner', 'co_owner']::public.entity_role[]
        else array['owner', 'co_owner', 'viewer']::public.entity_role[]
      end))
  );

create policy documents_insert_admins
  on public.documents
  for insert
  to authenticated
  with check (
    (select private.has_org_role(org_id, array['admin']::public.org_role[]))
    and source = 'admin'
    and uploaded_by = (select auth.uid())
  );

create policy documents_insert_assigned_agents
  on public.documents
  for insert
  to authenticated
  with check (
    source = 'agent'
    and uploaded_by = (select auth.uid())
    and (select private.is_org_member(org_id))
    and deal_id is not null
    and (select private.is_active_agent(deal_id))
    and audience in ('investor', 'lender')
    and doc_type not in ('w9', 'proof_of_funds')
  );

create policy documents_insert_investors_into_requests
  on public.documents
  for insert
  to authenticated
  with check (
    source = 'investor'
    and uploaded_by = (select auth.uid())
    and audience = 'investor'
    and request_id is not null
    and (select private.can_upload_to_request(request_id, entity_id, deal_id, doc_type))
  );

create policy documents_update_admins
  on public.documents
  for update
  to authenticated
  using ((select private.has_org_role(org_id, array['admin']::public.org_role[])))
  with check ((select private.has_org_role(org_id, array['admin']::public.org_role[])));

-- The retention trigger still decides: an admin delete before retain_until fails.
create policy documents_delete_admins
  on public.documents
  for delete
  to authenticated
  using ((select private.has_org_role(org_id, array['admin']::public.org_role[])));
