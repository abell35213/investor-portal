-- Phase 2: deal_internal. The company's own numbers for a deal: what it paid for the
-- property, the rehab budget and actual cost, and its margin.
--
-- ADMIN ONLY. No investor, agent or crew policy exists, no view selects from this table,
-- and no function callable by a non-admin reads it (checked in
-- supabase/tests/090_deal_internal_rls.test.sql). It must never reach an investor route
-- or investor-facing AI (CLAUDE.md).

create table public.deal_internal (
  deal_id uuid primary key,
  org_id uuid not null references public.organizations (id),
  acquisition_price_cents bigint check (acquisition_price_cents >= 0),
  rehab_budget_cents bigint check (rehab_budget_cents >= 0),
  rehab_actual_cents bigint check (rehab_actual_cents >= 0),
  margin_cents bigint, -- may be negative
  notes text check (char_length(notes) <= 4000),
  updated_by uuid references public.profiles (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (deal_id, org_id) references public.deals (id, org_id)
);
create index deal_internal_deal_id_org_id_idx on public.deal_internal (deal_id, org_id);
create index deal_internal_org_id_idx on public.deal_internal (org_id);
create index deal_internal_updated_by_idx on public.deal_internal (updated_by);
comment on table public.deal_internal is
  'INTERNAL, admin only: acquisition price, rehab budget and actual, margin (cents). Never shown to investors, agents or crew.';

create trigger deal_internal_set_updated_at
  before update on public.deal_internal
  for each row execute function private.set_updated_at();

-------------------------------------------------------------------------------
-- Grants (RLS below limits every one of them to admins)
-------------------------------------------------------------------------------
revoke all on public.deal_internal from anon, authenticated;
grant select on public.deal_internal to authenticated;
grant insert (deal_id, org_id, acquisition_price_cents, rehab_budget_cents, rehab_actual_cents, margin_cents,
              notes, updated_by)
  on public.deal_internal to authenticated;
grant update (acquisition_price_cents, rehab_budget_cents, rehab_actual_cents, margin_cents, notes, updated_by)
  on public.deal_internal to authenticated;

-------------------------------------------------------------------------------
-- RLS: admins of the organization, nobody else
-------------------------------------------------------------------------------
alter table public.deal_internal enable row level security;

create policy deal_internal_require_aal2
  on public.deal_internal
  as restrictive
  for all
  to authenticated
  using (((select auth.jwt()) ->> 'aal') = 'aal2')
  with check (((select auth.jwt()) ->> 'aal') = 'aal2');

create policy deal_internal_select_admins
  on public.deal_internal
  for select
  to authenticated
  using ((select private.has_org_role(org_id, array['admin']::public.org_role[])));

create policy deal_internal_insert_admins
  on public.deal_internal
  for insert
  to authenticated
  with check (
    (select private.has_org_role(org_id, array['admin']::public.org_role[]))
    and updated_by = (select auth.uid())
  );

create policy deal_internal_update_admins
  on public.deal_internal
  for update
  to authenticated
  using ((select private.has_org_role(org_id, array['admin']::public.org_role[])))
  with check (
    (select private.has_org_role(org_id, array['admin']::public.org_role[]))
    and updated_by = (select auth.uid())
  );
