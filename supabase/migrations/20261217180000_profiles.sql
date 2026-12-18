-- Phase 1: profiles. One row per auth user, holding the user's organization and
-- staff/investor role. profiles replaces org_members as the single source of truth
-- for roles; org_members held no rows and is dropped at the end of this migration.
--
-- Rules (CLAUDE.md, docs/SPEC.md):
--   * Role is never read from user_metadata (users can edit it). New profiles take
--     org_id, role, full_name and phone from raw_app_meta_data, which only the
--     service role can write. A user without them cannot be created at all.
--   * Users may update only their own full_name and phone.
--   * deactivated_at set => every RLS helper treats the user as a non-member, so
--     database access ends at once even while an access token is still valid.

-------------------------------------------------------------------------------
-- Table
-------------------------------------------------------------------------------
create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  org_id uuid not null references public.organizations (id),
  full_name text not null check (char_length(btrim(full_name)) between 1 and 200),
  email text not null check (email = lower(email) and email like '%_@_%'),
  phone text check (phone ~ '^\+?[0-9 ().-]{7,25}$'),
  role public.org_role not null,
  deactivated_at timestamptz,
  last_mfa_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  -- Lets other tables reference (user, org) pairs so rows can't cross organizations.
  unique (id, org_id),
  unique (email)
);
create index profiles_org_id_idx on public.profiles (org_id);
comment on table public.profiles is
  'One per auth user: organization, role (admin, agent, crew, investor) and contact details. Role is set by the server only.';

create trigger profiles_set_updated_at
  before update on public.profiles
  for each row execute function private.set_updated_at();

-------------------------------------------------------------------------------
-- New auth user => profile, from app_metadata only
-------------------------------------------------------------------------------
create function private.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org_id uuid;
  v_role public.org_role;
  v_full_name text;
begin
  -- Only app_metadata is read here; the user-editable metadata is ignored.
  begin
    v_org_id := (new.raw_app_meta_data ->> 'org_id')::uuid;
    v_role := (new.raw_app_meta_data ->> 'role')::public.org_role;
  exception when invalid_text_representation then
    raise exception 'new user % has an invalid org_id or role in app_metadata', new.id
      using errcode = '22023';
  end;

  if v_org_id is null or v_role is null then
    raise exception 'accounts are created by invitation only (app_metadata.org_id and app_metadata.role are required)'
      using errcode = '42501';
  end if;

  v_full_name := coalesce(nullif(btrim(new.raw_app_meta_data ->> 'full_name'), ''), split_part(new.email, '@', 1));

  insert into public.profiles (id, org_id, full_name, email, phone, role)
  values (
    new.id,
    v_org_id,
    v_full_name,
    lower(new.email),
    nullif(btrim(new.raw_app_meta_data ->> 'phone'), ''),
    v_role
  );
  return new;
end;
$$;
revoke all on function private.handle_new_user() from public, anon, authenticated;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function private.handle_new_user();

-- Keep profiles.email in step when Auth changes a user's email.
create function private.sync_profile_email()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.profiles set email = lower(new.email) where id = new.id;
  return new;
end;
$$;
revoke all on function private.sync_profile_email() from public, anon, authenticated;

create trigger on_auth_user_email_changed
  after update of email on auth.users
  for each row
  when (old.email is distinct from new.email)
  execute function private.sync_profile_email();

-------------------------------------------------------------------------------
-- Defence in depth: only trusted roles may change protected columns, even if a
-- future migration widens the column grants by mistake.
-------------------------------------------------------------------------------
create function private.guard_profile_protected_columns()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if current_user in ('postgres', 'service_role', 'supabase_admin', 'supabase_auth_admin') then
    return new;
  end if;
  if new.id is distinct from old.id
     or new.org_id is distinct from old.org_id
     or new.role is distinct from old.role
     or new.email is distinct from old.email
     or new.deactivated_at is distinct from old.deactivated_at
     or new.last_mfa_at is distinct from old.last_mfa_at
     or new.created_at is distinct from old.created_at then
    raise exception 'only full_name and phone can be changed by the user'
      using errcode = '42501';
  end if;
  return new;
end;
$$;
revoke all on function private.guard_profile_protected_columns() from public, anon, authenticated;

create trigger profiles_guard_protected_columns
  before update on public.profiles
  for each row execute function private.guard_profile_protected_columns();

-------------------------------------------------------------------------------
-- RLS helpers now read profiles, and ignore deactivated users.
-------------------------------------------------------------------------------
create or replace function private.is_org_member(p_org_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.profiles p
    where p.id = (select auth.uid())
      and p.org_id = p_org_id
      and p.deactivated_at is null
  );
$$;

create or replace function private.has_org_role(p_org_id uuid, p_roles public.org_role[])
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.profiles p
    where p.id = (select auth.uid())
      and p.org_id = p_org_id
      and p.role = any (p_roles)
      and p.deactivated_at is null
  );
$$;

drop table public.org_members;

-------------------------------------------------------------------------------
-- Grants
-------------------------------------------------------------------------------
revoke all on public.profiles from anon, authenticated;
grant select on public.profiles to authenticated;
grant update (full_name, phone) on public.profiles to authenticated;

-------------------------------------------------------------------------------
-- RLS
-------------------------------------------------------------------------------
alter table public.profiles enable row level security;

create policy profiles_require_aal2
  on public.profiles
  as restrictive
  for all
  to authenticated
  using (((select auth.jwt()) ->> 'aal') = 'aal2')
  with check (((select auth.jwt()) ->> 'aal') = 'aal2');

-- A user always sees their own profile (also when deactivated, so the app can
-- tell them why they were signed out).
create policy profiles_select_self
  on public.profiles
  for select
  to authenticated
  using (id = (select auth.uid()));

create policy profiles_select_admins
  on public.profiles
  for select
  to authenticated
  using ((select private.has_org_role(org_id, array['admin']::public.org_role[])));

create policy profiles_update_self
  on public.profiles
  for update
  to authenticated
  using (id = (select auth.uid()) and deactivated_at is null)
  with check (id = (select auth.uid()));
