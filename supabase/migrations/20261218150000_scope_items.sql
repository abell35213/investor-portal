-- Phase 4: the renovation scope of a deal, item by item.
--
-- Who reaches what (enforced here, in the database):
--   * Admins: every item, every column, including planned_cost_cents.
--   * Investor owners and co-owners of the deal's entity, and the deal's live agent: every
--     item, never the cost. Viewers (CPA, advisor) get no renovation data (docs/SPEC.md: viewers
--     see documents and financials only).
--   * Crew: items of deals on properties they hold a live crew assignment for, never the cost.
--     They may change the status (in progress, done) and nothing else.
--
-- planned_cost_cents is internal (it is rehab cost). It is hidden by COLUMN PRIVILEGES, not only
-- by a view: `authenticated` holds SELECT on every column except planned_cost_cents, so any
-- session query naming it fails with 42501 whoever asks. Investors, agents and crew read through
-- the scope_item_checklist view. Admins read costs through public.admin_scope_item_costs(),
-- which returns rows only to an admin of the deal's organization in an aal2 session.

create type public.scope_status as enum ('planned', 'in_progress', 'done');
grant usage on type public.scope_status to authenticated;

create table public.scope_items (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id),
  deal_id uuid not null,
  -- The deal's property, filled from the deal when left out. The composite foreign key below
  -- rejects any other value and follows the deal if its property changes. Photos reference
  -- (id, property_id), so a photo can only be tied to a scope item of its own property.
  property_id uuid not null,
  room text not null check (char_length(btrim(room)) between 1 and 80),
  category text not null check (char_length(btrim(category)) between 1 and 80),
  description text not null check (char_length(btrim(description)) between 1 and 1000),
  status public.scope_status not null default 'planned',
  warranty_months smallint check (warranty_months between 0 and 600),
  planned_cost_cents bigint check (planned_cost_cents >= 0),
  sort_order integer not null default 0,
  completed_at timestamptz,
  completed_by uuid references public.profiles (id),
  created_by uuid references public.profiles (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, org_id),
  unique (id, property_id),
  foreign key (deal_id, org_id) references public.deals (id, org_id),
  foreign key (deal_id, property_id) references public.deals (id, property_id) on update cascade,
  constraint scope_items_done_has_time check ((status = 'done') = (completed_at is not null))
);
create index scope_items_deal_id_org_id_idx on public.scope_items (deal_id, org_id);
create index scope_items_deal_id_property_id_idx on public.scope_items (deal_id, property_id);
create index scope_items_org_id_idx on public.scope_items (org_id);
create index scope_items_completed_by_idx on public.scope_items (completed_by);
create index scope_items_created_by_idx on public.scope_items (created_by);
comment on table public.scope_items is
  'Renovation scope per deal. planned_cost_cents is admin only (column privilege); everyone else reads scope_item_checklist.';
comment on column public.scope_items.planned_cost_cents is
  'INTERNAL. No SELECT privilege for authenticated; admins read it through admin_scope_item_costs().';

create trigger scope_items_set_updated_at
  before update on public.scope_items
  for each row execute function private.set_updated_at();

-------------------------------------------------------------------------------
-- RLS helpers (SECURITY DEFINER, empty search_path)
-------------------------------------------------------------------------------
-- Renovation data of a deal: admins, owners and co-owners of its entity, its live agent.
create function private.can_read_renovation_deal(p_deal_id uuid)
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
        or private.is_entity_member(d.entity_id, array['owner', 'co_owner']::public.entity_role[])
        or private.is_active_agent(d.id)
      )
  );
$$;

-- The current user holds a live crew assignment on the deal's property.
create function private.is_active_crew_on_deal(p_deal_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.deals d
    where d.id = p_deal_id and private.is_active_crew(d.property_id)
  );
$$;

revoke all on function private.can_read_renovation_deal(uuid) from public, anon;
revoke all on function private.is_active_crew_on_deal(uuid) from public, anon;
grant execute on function private.can_read_renovation_deal(uuid) to authenticated;
grant execute on function private.is_active_crew_on_deal(uuid) to authenticated;

-------------------------------------------------------------------------------
-- Triggers
-------------------------------------------------------------------------------
create function private.scope_items_set_property()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.property_id is null then
    select d.property_id into new.property_id from public.deals d where d.id = new.deal_id;
  end if;
  if new.status = 'done' then
    new.completed_at := coalesce(new.completed_at, now());
    new.completed_by := coalesce(new.completed_by, (select auth.uid()));
  else
    new.completed_at := null;
    new.completed_by := null;
  end if;
  return new;
end;
$$;
revoke all on function private.scope_items_set_property() from public, anon, authenticated;

create trigger scope_items_a_prepare_insert
  before insert on public.scope_items
  for each row execute function private.scope_items_set_property();

-- Updates: nobody changes identity columns; anyone but an admin (that is, live crew) changes
-- the status only, and only to in progress or done. Completion is stamped here.
create function private.scope_items_guard_update()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.id is distinct from old.id
     or new.org_id is distinct from old.org_id
     or new.deal_id is distinct from old.deal_id
     or new.created_by is distinct from old.created_by
     or new.created_at is distinct from old.created_at then
    raise exception 'that scope item column cannot be changed' using errcode = '42501';
  end if;
  -- Nested, not AND: the server has no access to the private schema, and PL/pgSQL does not
  -- promise to skip the admin check when the first test is false.
  if current_user in ('postgres', 'service_role', 'supabase_admin') then
    null;
  elsif not private.has_org_role(old.org_id, array['admin']::public.org_role[]) then
    if new.room is distinct from old.room
       or new.category is distinct from old.category
       or new.description is distinct from old.description
       or new.warranty_months is distinct from old.warranty_months
       or new.planned_cost_cents is distinct from old.planned_cost_cents
       or new.sort_order is distinct from old.sort_order
       or new.property_id is distinct from old.property_id then
      raise exception 'crew can change only the status of a scope item' using errcode = '42501';
    end if;
    if new.status is distinct from old.status and new.status not in ('in_progress', 'done') then
      raise exception 'crew can mark a scope item in progress or done' using errcode = '42501';
    end if;
  end if;
  if new.status is distinct from old.status then
    if new.status = 'done' then
      new.completed_at := now();
      new.completed_by := (select auth.uid());
    else
      new.completed_at := null;
      new.completed_by := null;
    end if;
  else
    new.completed_at := old.completed_at;
    new.completed_by := old.completed_by;
  end if;
  return new;
end;
$$;
revoke all on function private.scope_items_guard_update() from public, anon, authenticated;

create trigger scope_items_a_guard_update
  before update on public.scope_items
  for each row execute function private.scope_items_guard_update();

-------------------------------------------------------------------------------
-- Investor-, agent- and crew-facing view: no cost column.
-------------------------------------------------------------------------------
create view public.scope_item_checklist
with (security_invoker = true)
as
select
  s.id,
  s.org_id,
  s.deal_id,
  s.property_id,
  s.room,
  s.category,
  s.description,
  s.status,
  s.warranty_months,
  s.sort_order,
  s.completed_at,
  s.updated_at
from public.scope_items s;
comment on view public.scope_item_checklist is
  'Renovation scope without planned costs. The caller''s RLS on scope_items applies underneath.';

-------------------------------------------------------------------------------
-- Admin cost read. SECURITY DEFINER bypasses RLS and column privileges, so it checks the admin
-- role of the deal's organization and the aal2 session itself.
-------------------------------------------------------------------------------
create function public.admin_scope_item_costs(p_deal_id uuid)
returns table (scope_item_id uuid, planned_cost_cents bigint)
language sql
stable
security definer
set search_path = ''
as $$
  select s.id, s.planned_cost_cents
  from public.scope_items s
  where s.deal_id = p_deal_id
    and ((select auth.jwt()) ->> 'aal') = 'aal2'
    and private.has_org_role(s.org_id, array['admin']::public.org_role[])
  order by s.sort_order, s.created_at;
$$;
revoke all on function public.admin_scope_item_costs(uuid) from public, anon;
grant execute on function public.admin_scope_item_costs(uuid) to authenticated;
comment on function public.admin_scope_item_costs(uuid) is
  'Planned costs of a deal''s scope items, for admins of its organization only (aal2). Everyone else gets no rows.';

-------------------------------------------------------------------------------
-- Grants. Note: SELECT lists every column except planned_cost_cents.
-------------------------------------------------------------------------------
revoke all on public.scope_items from anon, authenticated;
revoke all on public.scope_item_checklist from anon, authenticated;

grant select (id, org_id, deal_id, property_id, room, category, description, status, warranty_months,
              sort_order, completed_at, completed_by, created_by, created_at, updated_at)
  on public.scope_items to authenticated;
grant insert (org_id, deal_id, property_id, room, category, description, status, warranty_months,
              planned_cost_cents, sort_order, created_by)
  on public.scope_items to authenticated;
grant update (room, category, description, status, warranty_months, planned_cost_cents, sort_order)
  on public.scope_items to authenticated;
grant delete on public.scope_items to authenticated;

grant select on public.scope_item_checklist to authenticated;

-------------------------------------------------------------------------------
-- RLS
-------------------------------------------------------------------------------
alter table public.scope_items enable row level security;

create policy scope_items_require_aal2
  on public.scope_items
  as restrictive
  for all
  to authenticated
  using (((select auth.jwt()) ->> 'aal') = 'aal2')
  with check (((select auth.jwt()) ->> 'aal') = 'aal2');

create policy scope_items_select_renovation_readers
  on public.scope_items
  for select
  to authenticated
  using ((select private.can_read_renovation_deal(deal_id)));

create policy scope_items_select_live_crew
  on public.scope_items
  for select
  to authenticated
  using ((select private.is_active_crew_on_deal(deal_id)));

create policy scope_items_insert_admins
  on public.scope_items
  for insert
  to authenticated
  with check (
    (select private.has_org_role(org_id, array['admin']::public.org_role[]))
    and created_by = (select auth.uid())
  );

create policy scope_items_update_admins
  on public.scope_items
  for update
  to authenticated
  using ((select private.has_org_role(org_id, array['admin']::public.org_role[])))
  with check ((select private.has_org_role(org_id, array['admin']::public.org_role[])));

-- Live crew mark progress; private.scope_items_guard_update() blocks every other column.
create policy scope_items_update_live_crew
  on public.scope_items
  for update
  to authenticated
  using ((select private.is_active_crew_on_deal(deal_id)))
  with check ((select private.is_active_crew_on_deal(deal_id)));

create policy scope_items_delete_admins
  on public.scope_items
  for delete
  to authenticated
  using ((select private.has_org_role(org_id, array['admin']::public.org_role[])));
