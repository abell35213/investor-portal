-- Phase 1: investing entities and their members.
-- Investors reach deals through an entity (individual, joint, LLC, trust, SDIRA)
-- as owner, co-owner or viewer. Only the last 4 digits of an EIN are ever stored.

create type public.entity_type as enum ('individual', 'joint', 'llc', 'trust', 'sdira');
create type public.entity_role as enum ('owner', 'co_owner', 'viewer');

-------------------------------------------------------------------------------
-- Tables
-------------------------------------------------------------------------------
create table public.investing_entities (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id),
  type public.entity_type not null,
  legal_name text not null check (char_length(btrim(legal_name)) between 1 and 200),
  state text not null check (state ~ '^[A-Z]{2}$'),
  ein_last4 text check (ein_last4 ~ '^[0-9]{4}$'),
  created_by uuid references public.profiles (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, org_id)
);
create index investing_entities_org_id_idx on public.investing_entities (org_id);
comment on table public.investing_entities is
  'The legal owner of deals. Never holds a full EIN: last 4 digits only.';
comment on column public.investing_entities.ein_last4 is 'Last 4 digits of the EIN only. Never store the full EIN.';

create trigger investing_entities_set_updated_at
  before update on public.investing_entities
  for each row execute function private.set_updated_at();

create table public.entity_members (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id),
  entity_id uuid not null,
  user_id uuid not null,
  role public.entity_role not null,
  invited_by uuid references public.profiles (id),
  accepted_at timestamptz,
  created_at timestamptz not null default now(),
  unique (entity_id, user_id),
  -- Entity, member and row must all be in the same organization.
  foreign key (entity_id, org_id) references public.investing_entities (id, org_id) on delete cascade,
  foreign key (user_id, org_id) references public.profiles (id, org_id) on delete cascade
);
create index entity_members_user_id_idx on public.entity_members (user_id);
create index entity_members_org_id_idx on public.entity_members (org_id);
comment on table public.entity_members is
  'Who can reach an entity''s deals, as owner, co-owner or viewer. Investors only.';

-- Only investor profiles can be entity members. An AFTER trigger, so RLS rejects a
-- non-admin's insert first and the check can't be used to probe other users' roles.
create function private.entity_members_require_investor()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not exists (select 1 from public.profiles p where p.id = new.user_id and p.role = 'investor') then
    raise exception 'only investor accounts can be members of an investing entity'
      using errcode = '23514';
  end if;
  return null;
end;
$$;
revoke all on function private.entity_members_require_investor() from public, anon, authenticated;

create trigger entity_members_require_investor
  after insert or update of user_id on public.entity_members
  for each row execute function private.entity_members_require_investor();

-------------------------------------------------------------------------------
-- RLS helpers
-------------------------------------------------------------------------------
-- True if the current (active) user holds one of p_roles on the entity.
create function private.is_entity_member(p_entity_id uuid, p_roles public.entity_role[])
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.entity_members m
    join public.profiles p on p.id = m.user_id
    where m.entity_id = p_entity_id
      and m.user_id = (select auth.uid())
      and m.role = any (p_roles)
      and p.deactivated_at is null
  );
$$;

-- True if the current (active) user shares at least one entity with p_user.
create function private.shares_entity_with(p_user uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.entity_members mine
    join public.entity_members theirs on theirs.entity_id = mine.entity_id
    join public.profiles me on me.id = mine.user_id
    where mine.user_id = (select auth.uid())
      and theirs.user_id = p_user
      and me.deactivated_at is null
  );
$$;

revoke all on function private.is_entity_member(uuid, public.entity_role[]) from public, anon;
revoke all on function private.shares_entity_with(uuid) from public, anon;
grant execute on function private.is_entity_member(uuid, public.entity_role[]) to authenticated;
grant execute on function private.shares_entity_with(uuid) to authenticated;

-------------------------------------------------------------------------------
-- Grants
-------------------------------------------------------------------------------
revoke all on public.investing_entities from anon, authenticated;
revoke all on public.entity_members from anon, authenticated;

grant select on public.investing_entities to authenticated;
grant insert (org_id, type, legal_name, state, ein_last4, created_by) on public.investing_entities to authenticated;
grant update (type, legal_name, state, ein_last4) on public.investing_entities to authenticated;

grant select on public.entity_members to authenticated;
grant insert (org_id, entity_id, user_id, role, invited_by, accepted_at) on public.entity_members to authenticated;
grant update (role) on public.entity_members to authenticated;
grant delete on public.entity_members to authenticated;

grant usage on type public.entity_type to authenticated;
grant usage on type public.entity_role to authenticated;

-------------------------------------------------------------------------------
-- RLS: investing_entities
-------------------------------------------------------------------------------
alter table public.investing_entities enable row level security;

create policy investing_entities_require_aal2
  on public.investing_entities
  as restrictive
  for all
  to authenticated
  using (((select auth.jwt()) ->> 'aal') = 'aal2')
  with check (((select auth.jwt()) ->> 'aal') = 'aal2');

create policy investing_entities_select_members
  on public.investing_entities
  for select
  to authenticated
  using ((select private.is_entity_member(id, array['owner', 'co_owner', 'viewer']::public.entity_role[])));

create policy investing_entities_select_admins
  on public.investing_entities
  for select
  to authenticated
  using ((select private.has_org_role(org_id, array['admin']::public.org_role[])));

create policy investing_entities_insert_admins
  on public.investing_entities
  for insert
  to authenticated
  with check (
    (select private.has_org_role(org_id, array['admin']::public.org_role[]))
    and created_by = (select auth.uid())
  );

create policy investing_entities_update_admins
  on public.investing_entities
  for update
  to authenticated
  using ((select private.has_org_role(org_id, array['admin']::public.org_role[])))
  with check ((select private.has_org_role(org_id, array['admin']::public.org_role[])));

-------------------------------------------------------------------------------
-- RLS: entity_members
-------------------------------------------------------------------------------
alter table public.entity_members enable row level security;

create policy entity_members_require_aal2
  on public.entity_members
  as restrictive
  for all
  to authenticated
  using (((select auth.jwt()) ->> 'aal') = 'aal2')
  with check (((select auth.jwt()) ->> 'aal') = 'aal2');

create policy entity_members_select_same_entity
  on public.entity_members
  for select
  to authenticated
  using ((select private.is_entity_member(entity_id, array['owner', 'co_owner', 'viewer']::public.entity_role[])));

create policy entity_members_select_admins
  on public.entity_members
  for select
  to authenticated
  using ((select private.has_org_role(org_id, array['admin']::public.org_role[])));

create policy entity_members_insert_admins
  on public.entity_members
  for insert
  to authenticated
  with check ((select private.has_org_role(org_id, array['admin']::public.org_role[])));

create policy entity_members_update_admins
  on public.entity_members
  for update
  to authenticated
  using ((select private.has_org_role(org_id, array['admin']::public.org_role[])))
  with check ((select private.has_org_role(org_id, array['admin']::public.org_role[])));

create policy entity_members_delete_admins
  on public.entity_members
  for delete
  to authenticated
  using ((select private.has_org_role(org_id, array['admin']::public.org_role[])));

-------------------------------------------------------------------------------
-- Profiles: members of the same entity can see each other's name and contact.
-------------------------------------------------------------------------------
create policy profiles_select_entity_comembers
  on public.profiles
  for select
  to authenticated
  using ((select private.shares_entity_with(id)));
