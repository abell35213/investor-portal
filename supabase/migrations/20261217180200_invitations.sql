-- Phase 1: invitations. The only way to get an account (public sign-up is off).
--
--   * Admins invite staff (admin, agent, crew) or an investor to an entity with an
--     entity role. The row is created as 'sent' with a token hash and a 72-hour expiry.
--   * An entity owner can ask to add a co-owner or viewer: the row starts as
--     'pending_approval' with no token. An admin approves it (=> 'sent', token,
--     expiry) or revokes it.
--   * The raw token exists only in the emailed link. The database stores its
--     SHA-256 hash, which no API role can read back. Acceptance is done by server
--     code with the service role, looking the invitation up by hash.

create type public.invitation_status as enum ('pending_approval', 'sent', 'accepted', 'revoked');

create table public.invitations (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id),
  email text not null check (email = lower(btrim(email)) and email like '%_@_%' and char_length(email) <= 320),
  org_role public.org_role not null,
  entity_id uuid,
  entity_role public.entity_role,
  status public.invitation_status not null default 'pending_approval',
  token_hash text unique check (token_hash ~ '^[0-9a-f]{64}$'),
  sent_at timestamptz,
  expires_at timestamptz,
  used_at timestamptz,
  accepted_user_id uuid references public.profiles (id),
  requested_by uuid not null default auth.uid() references public.profiles (id),
  approved_by uuid references public.profiles (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),

  foreign key (entity_id, org_id) references public.investing_entities (id, org_id) on delete cascade,

  -- Investor invitations name an entity and an entity role; staff invitations don't.
  constraint invitations_investor_has_entity check (
    (org_role = 'investor' and entity_id is not null and entity_role is not null)
    or (org_role <> 'investor' and entity_id is null and entity_role is null)
  ),
  -- A pending request has no token yet.
  constraint invitations_pending_has_no_token check (
    status <> 'pending_approval' or (token_hash is null and sent_at is null and expires_at is null)
  ),
  -- A sent or accepted invitation has a token and expires at most 72 hours after sending.
  constraint invitations_sent_has_token_and_expiry check (
    status not in ('sent', 'accepted')
    or (token_hash is not null and sent_at is not null and expires_at is not null
        and expires_at > sent_at and expires_at <= sent_at + interval '72 hours')
  ),
  constraint invitations_accepted_is_used check (
    (status = 'accepted') = (used_at is not null)
  )
);
create index invitations_org_id_idx on public.invitations (org_id);
create index invitations_entity_id_idx on public.invitations (entity_id);
-- At most one open invitation per email and entity (or per email, for staff).
create unique index invitations_one_open_per_email
  on public.invitations (org_id, email, entity_id) nulls not distinct
  where status in ('pending_approval', 'sent');
comment on table public.invitations is
  'Invite-only access. token_hash is the SHA-256 of the emailed token and is never readable through the API.';

create trigger invitations_set_updated_at
  before update on public.invitations
  for each row execute function private.set_updated_at();

-------------------------------------------------------------------------------
-- Grants: token_hash can be written by an admin but never read by any API role.
-------------------------------------------------------------------------------
revoke all on public.invitations from anon, authenticated;
grant select (id, org_id, email, org_role, entity_id, entity_role, status, sent_at, expires_at,
              used_at, accepted_user_id, requested_by, approved_by, created_at, updated_at)
  on public.invitations to authenticated;
grant insert (org_id, email, org_role, entity_id, entity_role, status, token_hash, sent_at,
              expires_at, requested_by, approved_by)
  on public.invitations to authenticated;
grant update (status, token_hash, sent_at, expires_at, approved_by)
  on public.invitations to authenticated;
grant usage on type public.invitation_status to authenticated;

-------------------------------------------------------------------------------
-- RLS
-------------------------------------------------------------------------------
alter table public.invitations enable row level security;

create policy invitations_require_aal2
  on public.invitations
  as restrictive
  for all
  to authenticated
  using (((select auth.jwt()) ->> 'aal') = 'aal2')
  with check (((select auth.jwt()) ->> 'aal') = 'aal2');

create policy invitations_select_admins
  on public.invitations
  for select
  to authenticated
  using ((select private.has_org_role(org_id, array['admin']::public.org_role[])));

-- Owners see the invitations and requests for their own entities.
create policy invitations_select_entity_owners
  on public.invitations
  for select
  to authenticated
  using (
    entity_id is not null
    and (select private.is_entity_member(entity_id, array['owner']::public.entity_role[]))
  );

create policy invitations_insert_admins
  on public.invitations
  for insert
  to authenticated
  with check (
    (select private.has_org_role(org_id, array['admin']::public.org_role[]))
    and requested_by = (select auth.uid())
  );

-- Owners may only ASK to add a co-owner or viewer to an entity they own.
create policy invitations_insert_owner_requests
  on public.invitations
  for insert
  to authenticated
  with check (
    status = 'pending_approval'
    and org_role = 'investor'
    and entity_role in ('co_owner', 'viewer')
    and requested_by = (select auth.uid())
    and approved_by is null
    and (select private.is_org_member(org_id))
    and (select private.is_entity_member(entity_id, array['owner']::public.entity_role[]))
  );

create policy invitations_update_admins
  on public.invitations
  for update
  to authenticated
  using ((select private.has_org_role(org_id, array['admin']::public.org_role[])))
  with check ((select private.has_org_role(org_id, array['admin']::public.org_role[])));
