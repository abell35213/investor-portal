-- Phase 2: properties, deals and staff assignments.
--
-- Who reaches what (enforced here, in the database):
--   * Investors reach a deal only through entity_members of the deal's entity.
--   * Agents reach only deals they are actively assigned to, and may change only its stage.
--   * Crew reach only the PROPERTIES of live crew assignments (access_expires_at in the
--     future and not ended). Crew get no rows from deals, which hold the contract price.
--     They read properties through the crew_properties view (a later migration).
--   * Admins reach everything in their organization.
-- Money is stored in cents. Deals are never deleted (record retention).

create type public.deal_stage as enum (
  'reserved',
  'financing_preapproved',
  'under_contract',
  'renovation',
  'leased',
  'appraisal',
  'clear_to_close',
  'closed',
  'managed'
);
create type public.assignment_role as enum ('agent', 'crew');

-------------------------------------------------------------------------------
-- Tables
-------------------------------------------------------------------------------
create table public.properties (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id),
  address_line1 text not null check (char_length(btrim(address_line1)) between 1 and 200),
  address_line2 text check (char_length(address_line2) <= 200),
  city text not null check (char_length(btrim(city)) between 1 and 100),
  county text check (char_length(county) <= 100),
  state text not null check (state in ('AL', 'MS')),
  postal_code text not null check (postal_code ~ '^[0-9]{5}(-[0-9]{4})?$'),
  beds smallint check (beds between 0 and 50),
  baths numeric(3, 1) check (baths between 0 and 50),
  sqft integer check (sqft between 1 and 100000),
  year_built smallint check (year_built between 1800 and 2100),
  created_by uuid references public.profiles (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, org_id)
);
create index properties_org_id_idx on public.properties (org_id);
create index properties_created_by_idx on public.properties (created_by);
comment on table public.properties is
  'The house. Holds no money: crew may read the properties they are assigned to.';

create trigger properties_set_updated_at
  before update on public.properties
  for each row execute function private.set_updated_at();

create table public.deals (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id),
  property_id uuid not null,
  entity_id uuid not null,
  stage public.deal_stage not null default 'reserved',
  stage_entered_at timestamptz not null default now(),
  reserved_on date,
  contract_price_cents bigint check (contract_price_cents >= 0),
  target_close_date date,
  closed_on date,
  created_by uuid references public.profiles (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, org_id),
  -- Lets deal_assignments carry the property of its deal (crew access is per property).
  unique (id, property_id),
  foreign key (property_id, org_id) references public.properties (id, org_id),
  foreign key (entity_id, org_id) references public.investing_entities (id, org_id)
);
create index deals_property_id_org_id_idx on public.deals (property_id, org_id);
create index deals_entity_id_org_id_idx on public.deals (entity_id, org_id);
create index deals_org_id_stage_idx on public.deals (org_id, stage);
create index deals_created_by_idx on public.deals (created_by);
comment on table public.deals is
  'An investing entity buying a property. Investor-facing: never put internal numbers here (see deal_internal).';
comment on column public.deals.contract_price_cents is 'The investor''s contract price, in cents.';

create trigger deals_set_updated_at
  before update on public.deals
  for each row execute function private.set_updated_at();

create table public.deal_assignments (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id),
  deal_id uuid not null,
  -- Must be the deal's property (the composite foreign key below enforces it); filled from
  -- the deal when left out, and follows the deal if its property changes.
  property_id uuid not null,
  profile_id uuid not null,
  role public.assignment_role not null,
  access_expires_at timestamptz,
  -- true: the expiry is the default and moves to "Renovation complete + 7 days" when the
  -- deal leaves Renovation. false: an admin set the date by hand.
  expiry_follows_renovation boolean not null default true,
  ended_at timestamptz,
  ended_reason text check (ended_reason in ('expired', 'removed')),
  created_by uuid references public.profiles (id),
  created_at timestamptz not null default now(),
  foreign key (deal_id, org_id) references public.deals (id, org_id),
  foreign key (deal_id, property_id) references public.deals (id, property_id) on update cascade,
  foreign key (profile_id, org_id) references public.profiles (id, org_id),
  constraint deal_assignments_crew_has_expiry check (role <> 'crew' or access_expires_at is not null),
  constraint deal_assignments_ended_has_reason check ((ended_at is null) = (ended_reason is null))
);
create index deal_assignments_deal_id_org_id_idx on public.deal_assignments (deal_id, org_id);
create index deal_assignments_deal_id_property_id_idx on public.deal_assignments (deal_id, property_id);
create index deal_assignments_profile_id_org_id_idx on public.deal_assignments (profile_id, org_id);
create index deal_assignments_property_id_idx on public.deal_assignments (property_id);
create index deal_assignments_created_by_idx on public.deal_assignments (created_by);
-- One live assignment per person, deal and role.
create unique index deal_assignments_one_live
  on public.deal_assignments (deal_id, profile_id, role)
  where ended_at is null;
comment on table public.deal_assignments is
  'Agents and crew on a deal. Crew access ends at access_expires_at (RLS) and the nightly job records the end.';

-------------------------------------------------------------------------------
-- Assignment integrity
-------------------------------------------------------------------------------
-- Fills property_id from the deal when it is left out. A wrong value can't get in either
-- way: foreign key (deal_id, property_id) -> deals (id, property_id) rejects it.
create function private.deal_assignments_set_property()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.property_id is null then
    select d.property_id into new.property_id from public.deals d where d.id = new.deal_id;
  end if;
  return new;
end;
$$;
revoke all on function private.deal_assignments_set_property() from public, anon, authenticated;

create trigger deal_assignments_set_property
  before insert on public.deal_assignments
  for each row execute function private.deal_assignments_set_property();

-- The person's organization role must match the assignment role. An AFTER trigger, so RLS
-- rejects a non-admin's insert first and the check can't be used to probe other users' roles.
create function private.deal_assignments_require_matching_role()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not exists (
    select 1 from public.profiles p
    where p.id = new.profile_id and p.role::text = new.role::text
  ) then
    raise exception 'only % accounts can hold a % assignment', new.role, new.role
      using errcode = '23514';
  end if;
  return null;
end;
$$;
revoke all on function private.deal_assignments_require_matching_role() from public, anon, authenticated;

create trigger deal_assignments_require_matching_role
  after insert or update of profile_id, role on public.deal_assignments
  for each row execute function private.deal_assignments_require_matching_role();

-------------------------------------------------------------------------------
-- RLS helpers (SECURITY DEFINER, empty search_path, deactivated users get nothing)
-------------------------------------------------------------------------------
-- The current user holds a live agent assignment on the deal.
create function private.is_active_agent(p_deal_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.deal_assignments a
    join public.profiles p on p.id = a.profile_id
    where a.deal_id = p_deal_id
      and a.profile_id = (select auth.uid())
      and a.role = 'agent'
      and p.role = 'agent'
      and p.deactivated_at is null
      and a.ended_at is null
      and (a.access_expires_at is null or a.access_expires_at > now())
  );
$$;

-- The current user holds a live crew assignment on the property.
create function private.is_active_crew(p_property_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.deal_assignments a
    join public.profiles p on p.id = a.profile_id
    where a.property_id = p_property_id
      and a.profile_id = (select auth.uid())
      and a.role = 'crew'
      and p.role = 'crew'
      and p.deactivated_at is null
      and a.ended_at is null
      and a.access_expires_at > now()
  );
$$;

-- Admin of the deal's organization, a member of its entity, or its live agent.
-- Crew are deliberately excluded: they never read deals.
create function private.can_read_deal(p_deal_id uuid)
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
        or private.is_active_agent(d.id)
      )
  );
$$;

-- Anyone who can read a deal on the property, or live crew on the property.
create function private.can_read_property(p_property_id uuid)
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
        or private.is_active_crew(pr.id)
        or exists (
          select 1 from public.deals d
          where d.property_id = pr.id
            and (
              private.is_entity_member(d.entity_id, array['owner', 'co_owner', 'viewer']::public.entity_role[])
              or private.is_active_agent(d.id)
            )
        )
      )
  );
$$;

revoke all on function private.is_active_agent(uuid) from public, anon;
revoke all on function private.is_active_crew(uuid) from public, anon;
revoke all on function private.can_read_deal(uuid) from public, anon;
revoke all on function private.can_read_property(uuid) from public, anon;
grant execute on function private.is_active_agent(uuid) to authenticated;
grant execute on function private.is_active_crew(uuid) to authenticated;
grant execute on function private.can_read_deal(uuid) to authenticated;
grant execute on function private.can_read_property(uuid) to authenticated;

-------------------------------------------------------------------------------
-- Deals: column guard and stage bookkeeping. BEFORE triggers fire in name order:
-- deals_a_guard_columns, then deals_b_stage_bookkeeping, then deals_set_updated_at.
-------------------------------------------------------------------------------
create function private.guard_deal_columns()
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
     or new.closed_on is distinct from old.closed_on then
    raise exception 'only the stage can be changed by an agent' using errcode = '42501';
  end if;
  return new;
end;
$$;
revoke all on function private.guard_deal_columns() from public, anon, authenticated;

create trigger deals_a_guard_columns
  before update on public.deals
  for each row execute function private.guard_deal_columns();

create function private.deal_stage_bookkeeping()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' or new.stage is distinct from old.stage then
    new.stage_entered_at := now();
    if new.stage in ('closed', 'managed') and new.closed_on is null then
      new.closed_on := (now() at time zone 'America/Chicago')::date;
    end if;
  end if;
  return new;
end;
$$;
revoke all on function private.deal_stage_bookkeeping() from public, anon, authenticated;

create trigger deals_b_stage_bookkeeping
  before insert or update on public.deals
  for each row execute function private.deal_stage_bookkeeping();

-------------------------------------------------------------------------------
-- Grants
-------------------------------------------------------------------------------
revoke all on public.properties from anon, authenticated;
revoke all on public.deals from anon, authenticated;
revoke all on public.deal_assignments from anon, authenticated;

grant select on public.properties to authenticated;
grant insert (org_id, address_line1, address_line2, city, county, state, postal_code, beds, baths, sqft,
              year_built, created_by)
  on public.properties to authenticated;
grant update (address_line1, address_line2, city, county, state, postal_code, beds, baths, sqft, year_built)
  on public.properties to authenticated;

grant select on public.deals to authenticated;
grant insert (org_id, property_id, entity_id, stage, reserved_on, contract_price_cents, target_close_date,
              closed_on, created_by)
  on public.deals to authenticated;
grant update (property_id, entity_id, stage, reserved_on, contract_price_cents, target_close_date, closed_on)
  on public.deals to authenticated;

grant select on public.deal_assignments to authenticated;
grant insert (org_id, deal_id, property_id, profile_id, role, access_expires_at, expiry_follows_renovation, created_by)
  on public.deal_assignments to authenticated;
grant update (access_expires_at, expiry_follows_renovation, ended_at, ended_reason)
  on public.deal_assignments to authenticated;

grant usage on type public.deal_stage to authenticated;
grant usage on type public.assignment_role to authenticated;

-------------------------------------------------------------------------------
-- RLS: properties
-------------------------------------------------------------------------------
alter table public.properties enable row level security;

create policy properties_require_aal2
  on public.properties
  as restrictive
  for all
  to authenticated
  using (((select auth.jwt()) ->> 'aal') = 'aal2')
  with check (((select auth.jwt()) ->> 'aal') = 'aal2');

create policy properties_select_deal_readers_and_crew
  on public.properties
  for select
  to authenticated
  using ((select private.can_read_property(id)));

create policy properties_insert_admins
  on public.properties
  for insert
  to authenticated
  with check (
    (select private.has_org_role(org_id, array['admin']::public.org_role[]))
    and created_by = (select auth.uid())
  );

create policy properties_update_admins
  on public.properties
  for update
  to authenticated
  using ((select private.has_org_role(org_id, array['admin']::public.org_role[])))
  with check ((select private.has_org_role(org_id, array['admin']::public.org_role[])));

-------------------------------------------------------------------------------
-- RLS: deals
-------------------------------------------------------------------------------
alter table public.deals enable row level security;

create policy deals_require_aal2
  on public.deals
  as restrictive
  for all
  to authenticated
  using (((select auth.jwt()) ->> 'aal') = 'aal2')
  with check (((select auth.jwt()) ->> 'aal') = 'aal2');

create policy deals_select_admins
  on public.deals
  for select
  to authenticated
  using ((select private.has_org_role(org_id, array['admin']::public.org_role[])));

create policy deals_select_entity_members
  on public.deals
  for select
  to authenticated
  using ((select private.is_entity_member(entity_id, array['owner', 'co_owner', 'viewer']::public.entity_role[])));

create policy deals_select_assigned_agents
  on public.deals
  for select
  to authenticated
  using ((select private.is_active_agent(id)));

create policy deals_insert_admins
  on public.deals
  for insert
  to authenticated
  with check (
    (select private.has_org_role(org_id, array['admin']::public.org_role[]))
    and created_by = (select auth.uid())
  );

create policy deals_update_admins
  on public.deals
  for update
  to authenticated
  using ((select private.has_org_role(org_id, array['admin']::public.org_role[])))
  with check ((select private.has_org_role(org_id, array['admin']::public.org_role[])));

-- Agents move the stage of their own deals; private.guard_deal_columns() blocks every
-- other column.
create policy deals_update_assigned_agents
  on public.deals
  for update
  to authenticated
  using ((select private.is_active_agent(id)))
  with check ((select private.is_active_agent(id)));

-------------------------------------------------------------------------------
-- RLS: deal_assignments
-------------------------------------------------------------------------------
alter table public.deal_assignments enable row level security;

create policy deal_assignments_require_aal2
  on public.deal_assignments
  as restrictive
  for all
  to authenticated
  using (((select auth.jwt()) ->> 'aal') = 'aal2')
  with check (((select auth.jwt()) ->> 'aal') = 'aal2');

create policy deal_assignments_select_admins
  on public.deal_assignments
  for select
  to authenticated
  using ((select private.has_org_role(org_id, array['admin']::public.org_role[])));

-- Agents and crew see their own assignment rows (deal, property and end date only).
create policy deal_assignments_select_own
  on public.deal_assignments
  for select
  to authenticated
  using (profile_id = (select auth.uid()) and (select private.is_org_member(org_id)));

create policy deal_assignments_insert_admins
  on public.deal_assignments
  for insert
  to authenticated
  with check (
    (select private.has_org_role(org_id, array['admin']::public.org_role[]))
    and created_by = (select auth.uid())
  );

create policy deal_assignments_update_admins
  on public.deal_assignments
  for update
  to authenticated
  using ((select private.has_org_role(org_id, array['admin']::public.org_role[])))
  with check ((select private.has_org_role(org_id, array['admin']::public.org_role[])));
