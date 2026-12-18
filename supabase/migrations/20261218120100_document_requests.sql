-- Phase 3: document requests. Staff ask for an item ("W-9 for Magnolia Holdings LLC, due
-- Jan 5"); the entity's owner or co-owner uploads into it; an admin approves it or rejects it
-- with a reason; reminders go out on the due date and every 3 days after.
--
-- Who reaches what:
--   * Admins: every request in their organization; they create and review.
--   * Agents: requests on deals they are actively assigned to; they may create those (never
--     for W-9 or proof of funds, which hold redacted tax and bank details).
--   * Investors: every request of their own entities (viewers read only). Uploading is the
--     only way an investor changes a request, and the server records it (status submitted).
--   * Crew: nothing.

create table public.document_requests (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id),
  entity_id uuid not null,
  deal_id uuid,
  doc_type public.document_type not null,
  instructions text check (char_length(instructions) <= 2000),
  due_at timestamptz,
  status public.request_status not null default 'open',
  reject_reason public.request_reject_reason,
  reviewer_note text check (char_length(reviewer_note) <= 2000),
  requested_by uuid references public.profiles (id),
  submitted_at timestamptz,
  reviewed_by uuid references public.profiles (id),
  reviewed_at timestamptz,
  -- Calendar day (America/Chicago) of the last reminder email; the job sends at most one a day.
  last_reminded_on date,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, org_id),
  -- Lets documents carry the request's entity with a composite foreign key.
  unique (id, entity_id),
  foreign key (entity_id, org_id) references public.investing_entities (id, org_id),
  foreign key (deal_id, entity_id) references public.deals (id, entity_id) on update cascade,
  -- A rejection always says why, in a category and in words the investor can act on.
  constraint document_requests_rejection_explained check (
    status <> 'rejected' or (reject_reason is not null and char_length(btrim(reviewer_note)) > 0)
  )
);
create index document_requests_entity_id_org_id_idx on public.document_requests (entity_id, org_id);
create index document_requests_deal_id_entity_id_idx on public.document_requests (deal_id, entity_id);
create index document_requests_org_id_status_idx on public.document_requests (org_id, status);
create index document_requests_requested_by_idx on public.document_requests (requested_by);
create index document_requests_reviewed_by_idx on public.document_requests (reviewed_by);
comment on table public.document_requests is
  'Items staff ask an investing entity for. Investors upload into them; admins approve or reject with a reason.';

create trigger document_requests_set_updated_at
  before update on public.document_requests
  for each row execute function private.set_updated_at();

-------------------------------------------------------------------------------
-- Status rules. BEFORE UPDATE, fires before document_requests_set_updated_at (name order).
--   open | rejected -> submitted   server only (after a clean upload)
--   submitted -> approved | rejected   admins (RLS limits updates to admins)
-- Reviews stamp who and when; nothing goes back to open.
-------------------------------------------------------------------------------
create function private.document_requests_status_rules()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  privileged boolean := current_user in ('postgres', 'service_role', 'supabase_admin');
begin
  if new.org_id is distinct from old.org_id
     or new.entity_id is distinct from old.entity_id and not privileged
     or new.doc_type is distinct from old.doc_type
     or new.requested_by is distinct from old.requested_by
     or new.created_at is distinct from old.created_at then
    raise exception 'that request column cannot be changed' using errcode = '42501';
  end if;

  if new.status is distinct from old.status then
    if new.status = 'submitted' then
      if not privileged then
        raise exception 'a request is submitted by uploading a document' using errcode = '42501';
      end if;
      if old.status not in ('open', 'rejected') then
        raise exception 'only an open or rejected request can be submitted' using errcode = '23514';
      end if;
      new.submitted_at := now();
    elsif new.status in ('approved', 'rejected') then
      if old.status <> 'submitted' then
        raise exception 'only a submitted request can be reviewed' using errcode = '23514';
      end if;
      new.reviewed_by := coalesce((select auth.uid()), new.reviewed_by);
      new.reviewed_at := now();
      if new.status = 'approved' then
        new.reject_reason := null;
      end if;
    else
      raise exception 'a request cannot go back to open' using errcode = '23514';
    end if;
  elsif not privileged and (new.reviewed_by is distinct from old.reviewed_by
                            or new.reviewed_at is distinct from old.reviewed_at) then
    raise exception 'review fields are set by the review itself' using errcode = '42501';
  end if;
  return new;
end;
$$;
revoke all on function private.document_requests_status_rules() from public, anon, authenticated;

create trigger document_requests_a_status_rules
  before update on public.document_requests
  for each row execute function private.document_requests_status_rules();

-------------------------------------------------------------------------------
-- Grants
-------------------------------------------------------------------------------
revoke all on public.document_requests from anon, authenticated;
grant select on public.document_requests to authenticated;
grant insert (id, org_id, entity_id, deal_id, doc_type, instructions, due_at, requested_by)
  on public.document_requests to authenticated;
grant update (status, reject_reason, reviewer_note, instructions, due_at)
  on public.document_requests to authenticated;

-------------------------------------------------------------------------------
-- RLS
-------------------------------------------------------------------------------
alter table public.document_requests enable row level security;

create policy document_requests_require_aal2
  on public.document_requests
  as restrictive
  for all
  to authenticated
  using (((select auth.jwt()) ->> 'aal') = 'aal2')
  with check (((select auth.jwt()) ->> 'aal') = 'aal2');

create policy document_requests_select_admins
  on public.document_requests
  for select
  to authenticated
  using ((select private.has_org_role(org_id, array['admin']::public.org_role[])));

create policy document_requests_select_assigned_agents
  on public.document_requests
  for select
  to authenticated
  using (deal_id is not null and (select private.is_active_agent(deal_id)));

create policy document_requests_select_entity_members
  on public.document_requests
  for select
  to authenticated
  using ((select private.is_entity_member(entity_id, array['owner', 'co_owner', 'viewer']::public.entity_role[])));

create policy document_requests_insert_admins
  on public.document_requests
  for insert
  to authenticated
  with check (
    (select private.has_org_role(org_id, array['admin']::public.org_role[]))
    and requested_by = (select auth.uid())
  );

create policy document_requests_insert_assigned_agents
  on public.document_requests
  for insert
  to authenticated
  with check (
    deal_id is not null
    and (select private.is_active_agent(deal_id))
    and (select private.is_org_member(org_id))
    and doc_type not in ('w9', 'proof_of_funds')
    and requested_by = (select auth.uid())
  );

create policy document_requests_update_admins
  on public.document_requests
  for update
  to authenticated
  using ((select private.has_org_role(org_id, array['admin']::public.org_role[])))
  with check ((select private.has_org_role(org_id, array['admin']::public.org_role[])));
