-- Phase 0: organizations and organization membership.
--
-- Security model (see CLAUDE.md):
--   * RLS is on for every table, with a RESTRICTIVE policy that requires an
--     MFA-verified (aal2) session for any access by signed-in users.
--   * Every table carries org_id (organizations.id is itself the org id).
--   * Nothing is granted to anon. Grants to authenticated are explicit and minimal.
--   * Helper functions live in the `private` schema, which the Data API does not expose.

-------------------------------------------------------------------------------
-- Default privileges: stop auto-granting new public objects to API roles.
-- Every later migration must GRANT exactly what it needs to `authenticated`.
-------------------------------------------------------------------------------
alter default privileges in schema public revoke all on tables from anon, authenticated;
alter default privileges in schema public revoke all on sequences from anon, authenticated;
alter default privileges in schema public revoke all on functions from anon, authenticated, public;

-------------------------------------------------------------------------------
-- private schema for RLS helper functions
-------------------------------------------------------------------------------
create schema if not exists private;
revoke all on schema private from public, anon;
grant usage on schema private to authenticated;

-------------------------------------------------------------------------------
-- Types
-------------------------------------------------------------------------------
-- Organization-level roles. Investor roles on an investing entity
-- (owner / co-owner / viewer) are modelled separately when entities arrive.
create type public.org_role as enum ('admin', 'agent', 'crew', 'investor');

-------------------------------------------------------------------------------
-- Tables
-------------------------------------------------------------------------------
create table public.organizations (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(btrim(name)) between 1 and 200),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
comment on table public.organizations is
  'The operating company. organizations.id is the org_id carried by every other table.';

create table public.org_members (
  org_id uuid not null references public.organizations (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  role public.org_role not null,
  created_at timestamptz not null default now(),
  primary key (org_id, user_id)
);
create index org_members_user_id_idx on public.org_members (user_id);
comment on table public.org_members is
  'Who belongs to which organization, and their staff/investor role. Written only by server code using the service role.';

-------------------------------------------------------------------------------
-- updated_at trigger
-------------------------------------------------------------------------------
create function private.set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;
revoke all on function private.set_updated_at() from public, anon, authenticated;

create trigger organizations_set_updated_at
  before update on public.organizations
  for each row execute function private.set_updated_at();

-------------------------------------------------------------------------------
-- RLS helper functions. SECURITY DEFINER so policies on org_members can
-- consult org_members without recursing into its own policies.
-- search_path is empty and every name is schema-qualified.
-------------------------------------------------------------------------------
create function private.is_org_member(p_org_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.org_members m
    where m.org_id = p_org_id
      and m.user_id = (select auth.uid())
  );
$$;

create function private.has_org_role(p_org_id uuid, p_roles public.org_role[])
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.org_members m
    where m.org_id = p_org_id
      and m.user_id = (select auth.uid())
      and m.role = any (p_roles)
  );
$$;

revoke all on function private.is_org_member(uuid) from public, anon;
revoke all on function private.has_org_role(uuid, public.org_role[]) from public, anon;
grant execute on function private.is_org_member(uuid) to authenticated;
grant execute on function private.has_org_role(uuid, public.org_role[]) to authenticated;

-------------------------------------------------------------------------------
-- Grants (explicit and minimal)
-------------------------------------------------------------------------------
revoke all on public.organizations from anon, authenticated;
revoke all on public.org_members from anon, authenticated;

grant select on public.organizations to authenticated;
grant update (name) on public.organizations to authenticated;  -- only the name column

grant select on public.org_members to authenticated;            -- no client writes

grant usage on type public.org_role to authenticated;

-------------------------------------------------------------------------------
-- Row Level Security: organizations
-------------------------------------------------------------------------------
alter table public.organizations enable row level security;

create policy organizations_require_aal2
  on public.organizations
  as restrictive
  for all
  to authenticated
  using (((select auth.jwt()) ->> 'aal') = 'aal2')
  with check (((select auth.jwt()) ->> 'aal') = 'aal2');

create policy organizations_select_members
  on public.organizations
  for select
  to authenticated
  using ((select private.is_org_member(id)));

create policy organizations_update_admins
  on public.organizations
  for update
  to authenticated
  using ((select private.has_org_role(id, array['admin']::public.org_role[])))
  with check ((select private.has_org_role(id, array['admin']::public.org_role[])));

-------------------------------------------------------------------------------
-- Row Level Security: org_members
-------------------------------------------------------------------------------
alter table public.org_members enable row level security;

create policy org_members_require_aal2
  on public.org_members
  as restrictive
  for all
  to authenticated
  using (((select auth.jwt()) ->> 'aal') = 'aal2')
  with check (((select auth.jwt()) ->> 'aal') = 'aal2');

create policy org_members_select_self_or_admin
  on public.org_members
  for select
  to authenticated
  using (
    user_id = (select auth.uid())
    or (select private.has_org_role(org_id, array['admin']::public.org_role[]))
  );

-------------------------------------------------------------------------------
-- The one organization. Rename it from the admin screen (or a later migration).
-------------------------------------------------------------------------------
insert into public.organizations (id, name)
values ('00000000-0000-4000-8000-000000000001', 'Turnkey Investor Portal');
