-- Phase 3: acknowledgments. One row each time a user accepts a disclosure (first-login screen)
-- or signs a receipt (the estimated closing statement), with the exact version accepted, the
-- time, IP address and browser.
--
--   * Insert-only: no role can update or delete a row, not even the service role.
--   * Inserted by the server (src/lib/server/acknowledgments.ts, service role) after it has
--     checked the user, so the IP address and user agent come from the request and can't be
--     typed in by the user. Clients have no INSERT grant.
--   * Users read their own rows; admins read every row of their organization.

create table public.acknowledgments (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id),
  user_id uuid not null,
  disclosure_key text not null check (disclosure_key ~ '^[a-z][a-z0-9_]{2,80}$'),
  version integer not null check (version >= 1),
  -- Set for a receipt: the document (and so the document version) that was received.
  document_id uuid,
  -- Typed full name, for signed receipts.
  signature_name text check (char_length(btrim(signature_name)) between 1 and 200),
  ip inet,
  user_agent text check (char_length(user_agent) <= 1000),
  accepted_at timestamptz not null default now(),
  foreign key (user_id, org_id) references public.profiles (id, org_id),
  foreign key (document_id, org_id) references public.documents (id, org_id),
  -- Accepting the same version twice adds nothing.
  constraint acknowledgments_once unique nulls not distinct (user_id, disclosure_key, version, document_id),
  constraint acknowledgments_receipt_signed check (document_id is null or signature_name is not null)
);
create index acknowledgments_user_id_org_id_idx on public.acknowledgments (user_id, org_id);
create index acknowledgments_document_id_org_id_idx on public.acknowledgments (document_id, org_id);
create index acknowledgments_org_id_accepted_at_idx on public.acknowledgments (org_id, accepted_at desc);
comment on table public.acknowledgments is
  'Append-only record of accepted disclosures and signed receipts, with version, time, IP and user agent.';

create function private.acknowledgments_are_append_only()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  raise exception 'acknowledgments are append-only' using errcode = '42501';
end;
$$;
revoke all on function private.acknowledgments_are_append_only() from public, anon, authenticated;

create trigger acknowledgments_no_update_or_delete
  before update or delete on public.acknowledgments
  for each row execute function private.acknowledgments_are_append_only();
create trigger acknowledgments_no_truncate
  before truncate on public.acknowledgments
  for each statement execute function private.acknowledgments_are_append_only();

revoke all on public.acknowledgments from anon, authenticated;
revoke update, delete, truncate on public.acknowledgments from service_role;
grant select on public.acknowledgments to authenticated;

alter table public.acknowledgments enable row level security;

create policy acknowledgments_require_aal2
  on public.acknowledgments
  as restrictive
  for all
  to authenticated
  using (((select auth.jwt()) ->> 'aal') = 'aal2')
  with check (((select auth.jwt()) ->> 'aal') = 'aal2');

create policy acknowledgments_select_self
  on public.acknowledgments
  for select
  to authenticated
  using (user_id = (select auth.uid()));

create policy acknowledgments_select_admins
  on public.acknowledgments
  for select
  to authenticated
  using ((select private.has_org_role(org_id, array['admin']::public.org_role[])));
