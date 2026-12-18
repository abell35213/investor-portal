-- Phase 4: the home's systems and their warranties (roof, HVAC, water heater and others).
--
-- Who reaches what:
--   * Admins: read and write every row in their organization.
--   * Investor owners and co-owners, and the live agent, of a deal on the property: read.
--   * Viewers, crew and everyone else: nothing.
-- warranty_doc_id points at the warranty in the document vault. The link is shown only when the
-- reader may read that document: the documents RLS decides, not this table.

create type public.property_system as enum (
  'roof', 'hvac', 'water_heater', 'electrical', 'plumbing', 'appliances', 'other'
);
grant usage on type public.property_system to authenticated;

create table public.property_systems (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id),
  property_id uuid not null,
  system public.property_system not null,
  install_year smallint check (install_year between 1900 and 2100),
  make_model text check (char_length(make_model) <= 200),
  warranty_expires_at date,
  warranty_doc_id uuid,
  notes text check (char_length(notes) <= 1000),
  updated_by uuid references public.profiles (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (property_id, org_id) references public.properties (id, org_id),
  -- set null: a purged document leaves the system row in place.
  foreign key (warranty_doc_id, org_id) references public.documents (id, org_id) on delete set null (warranty_doc_id)
);
create index property_systems_property_id_org_id_idx on public.property_systems (property_id, org_id);
create index property_systems_warranty_doc_id_org_id_idx on public.property_systems (warranty_doc_id, org_id);
create index property_systems_org_id_idx on public.property_systems (org_id);
create index property_systems_updated_by_idx on public.property_systems (updated_by);
comment on table public.property_systems is
  'Systems and warranties per property. Readers: admins, and owners, co-owners and live agents of a deal on the property.';

create trigger property_systems_set_updated_at
  before update on public.property_systems
  for each row execute function private.set_updated_at();

-- Identity columns never change.
create function private.property_systems_guard_update()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.id is distinct from old.id
     or new.org_id is distinct from old.org_id
     or new.property_id is distinct from old.property_id
     or new.created_at is distinct from old.created_at then
    raise exception 'that system column cannot be changed' using errcode = '42501';
  end if;
  return new;
end;
$$;
revoke all on function private.property_systems_guard_update() from public, anon, authenticated;

create trigger property_systems_a_guard_update
  before update on public.property_systems
  for each row execute function private.property_systems_guard_update();

-------------------------------------------------------------------------------
-- RLS helper: renovation data of a property (admins; owners, co-owners and live agents of a
-- deal on it). Crew and viewers are deliberately left out.
-------------------------------------------------------------------------------
create function private.can_read_property_renovation(p_property_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.properties pr
    where pr.id = p_property_id
      and (
        private.has_org_role(pr.org_id, array['admin']::public.org_role[])
        or exists (
          select 1 from public.deals d
          where d.property_id = pr.id
            and (
              private.is_entity_member(d.entity_id, array['owner', 'co_owner']::public.entity_role[])
              or private.is_active_agent(d.id)
            )
        )
      )
  );
$$;
revoke all on function private.can_read_property_renovation(uuid) from public, anon;
grant execute on function private.can_read_property_renovation(uuid) to authenticated;

-------------------------------------------------------------------------------
-- Grants
-------------------------------------------------------------------------------
revoke all on public.property_systems from anon, authenticated;
grant select, delete on public.property_systems to authenticated;
grant insert (org_id, property_id, system, install_year, make_model, warranty_expires_at, warranty_doc_id, notes, updated_by)
  on public.property_systems to authenticated;
grant update (system, install_year, make_model, warranty_expires_at, warranty_doc_id, notes, updated_by)
  on public.property_systems to authenticated;

-------------------------------------------------------------------------------
-- RLS
-------------------------------------------------------------------------------
alter table public.property_systems enable row level security;

create policy property_systems_require_aal2
  on public.property_systems
  as restrictive
  for all
  to authenticated
  using (((select auth.jwt()) ->> 'aal') = 'aal2')
  with check (((select auth.jwt()) ->> 'aal') = 'aal2');

create policy property_systems_select_renovation_readers
  on public.property_systems
  for select
  to authenticated
  using ((select private.can_read_property_renovation(property_id)));

create policy property_systems_insert_admins
  on public.property_systems
  for insert
  to authenticated
  with check (
    (select private.has_org_role(org_id, array['admin']::public.org_role[]))
    and updated_by = (select auth.uid())
  );

create policy property_systems_update_admins
  on public.property_systems
  for update
  to authenticated
  using ((select private.has_org_role(org_id, array['admin']::public.org_role[])))
  with check (
    (select private.has_org_role(org_id, array['admin']::public.org_role[]))
    and updated_by = (select auth.uid())
  );

create policy property_systems_delete_admins
  on public.property_systems
  for delete
  to authenticated
  using ((select private.has_org_role(org_id, array['admin']::public.org_role[])));
