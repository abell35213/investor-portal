-- Phase 2: deal timeline.
--
--   * milestone_templates / milestone_template_steps: the organization's default timeline
--     (admin only). The default follows docs/SPEC.md: the tenant is placed before the
--     investor closes.
--   * milestones: each new deal copies the default template. Admins edit them per deal
--     (labels, due dates, who owns each step, extra custom steps).
--   * milestone_events: one row per stage the deal has been in, with entered_at, exited_at
--     and the actor. Written only by triggers, for days-in-stage reporting.
--
-- The deal's stage (deals.stage) is the single source of truth. Moving it (admin, or the
-- assigned agent) closes the open event, opens the next, recomputes the stage milestones
-- and, on leaving Renovation, sets crew access to end 7 days later.

create type public.milestone_status as enum ('pending', 'current', 'done', 'skipped');
create type public.milestone_party as enum (
  'investor',
  'agent',
  'company',
  'crew',
  'lender',
  'title_company',
  'property_manager'
);

-------------------------------------------------------------------------------
-- Templates
-------------------------------------------------------------------------------
create table public.milestone_templates (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id),
  name text not null check (char_length(btrim(name)) between 1 and 200),
  is_default boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, org_id)
);
create index milestone_templates_org_id_idx on public.milestone_templates (org_id);
create unique index milestone_templates_one_default_per_org
  on public.milestone_templates (org_id) where is_default;
comment on table public.milestone_templates is 'Timelines copied into each new deal. Admin only.';

create trigger milestone_templates_set_updated_at
  before update on public.milestone_templates
  for each row execute function private.set_updated_at();

create table public.milestone_template_steps (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id),
  template_id uuid not null,
  stage public.deal_stage,
  label text not null check (char_length(btrim(label)) between 1 and 200),
  sort_order integer not null check (sort_order between 0 and 10000),
  responsible public.milestone_party not null,
  investor_description text check (char_length(investor_description) <= 1000),
  created_at timestamptz not null default now(),
  foreign key (template_id, org_id) references public.milestone_templates (id, org_id) on delete cascade
);
create index milestone_template_steps_template_id_org_id_idx
  on public.milestone_template_steps (template_id, org_id);
create index milestone_template_steps_org_id_idx on public.milestone_template_steps (org_id);
create unique index milestone_template_steps_one_per_stage
  on public.milestone_template_steps (template_id, stage) where stage is not null;
comment on table public.milestone_template_steps is 'Ordered steps of a milestone template. Admin only.';

-------------------------------------------------------------------------------
-- Per-deal milestones and stage events
-------------------------------------------------------------------------------
create table public.milestones (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id),
  deal_id uuid not null,
  stage public.deal_stage, -- null for a custom step an admin added
  label text not null check (char_length(btrim(label)) between 1 and 200),
  sort_order integer not null check (sort_order between 0 and 10000),
  status public.milestone_status not null default 'pending',
  responsible public.milestone_party not null,
  investor_description text check (char_length(investor_description) <= 1000),
  due_on date,
  completed_on date,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (deal_id, org_id) references public.deals (id, org_id)
);
create index milestones_deal_id_org_id_idx on public.milestones (deal_id, org_id);
create index milestones_org_id_idx on public.milestones (org_id);
create unique index milestones_one_per_stage on public.milestones (deal_id, stage) where stage is not null;
comment on table public.milestones is
  'A deal''s timeline, copied from the default template. Stage steps follow deals.stage; custom steps are ticked by admins.';

create trigger milestones_set_updated_at
  before update on public.milestones
  for each row execute function private.set_updated_at();

create table public.milestone_events (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id),
  deal_id uuid not null,
  stage public.deal_stage not null,
  entered_at timestamptz not null default now(),
  exited_at timestamptz,
  actor_id uuid references public.profiles (id), -- null: system or service job
  actor_role public.org_role,
  foreign key (deal_id, org_id) references public.deals (id, org_id),
  constraint milestone_events_exit_after_entry check (exited_at is null or exited_at >= entered_at)
);
create index milestone_events_deal_id_org_id_idx on public.milestone_events (deal_id, org_id);
create index milestone_events_deal_entered_idx on public.milestone_events (deal_id, entered_at desc);
create index milestone_events_org_id_stage_idx on public.milestone_events (org_id, stage);
create index milestone_events_actor_id_idx on public.milestone_events (actor_id);
create unique index milestone_events_one_open_per_deal
  on public.milestone_events (deal_id) where exited_at is null;
comment on table public.milestone_events is
  'Every stage a deal entered, with entry and exit times and who moved it. Trigger-written only.';

-------------------------------------------------------------------------------
-- The default timeline for the organization
-------------------------------------------------------------------------------
insert into public.milestone_templates (id, org_id, name, is_default)
values ('7e000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000001', 'Standard turnkey timeline', true);

insert into public.milestone_template_steps
  (org_id, template_id, stage, label, sort_order, responsible, investor_description)
values
  ('00000000-0000-4000-8000-000000000001', '7e000000-0000-4000-8000-000000000001', 'reserved',
   'Reserved (fee and earnest money received)', 10, 'investor',
   'Your facilitation fee and earnest money are received, and the property is held for you.'),
  ('00000000-0000-4000-8000-000000000001', '7e000000-0000-4000-8000-000000000001', 'financing_preapproved',
   'Financing pre-approved', 20, 'investor',
   'Your lender confirms your pre-approval. Upload the letter when you have it.'),
  ('00000000-0000-4000-8000-000000000001', '7e000000-0000-4000-8000-000000000001', 'under_contract',
   'Under contract', 30, 'agent',
   'The purchase contract is signed by both sides.'),
  ('00000000-0000-4000-8000-000000000001', '7e000000-0000-4000-8000-000000000001', 'renovation',
   'Renovation', 40, 'company',
   'Our renovation team completes the agreed scope of work.'),
  ('00000000-0000-4000-8000-000000000001', '7e000000-0000-4000-8000-000000000001', 'leased',
   'Leased (tenant placed)', 50, 'property_manager',
   'A tenant signs a lease before you close.'),
  ('00000000-0000-4000-8000-000000000001', '7e000000-0000-4000-8000-000000000001', 'appraisal',
   'Appraisal', 60, 'lender',
   'Your lender''s appraiser inspects and values the property.'),
  ('00000000-0000-4000-8000-000000000001', '7e000000-0000-4000-8000-000000000001', 'clear_to_close',
   'Clear to close', 70, 'lender',
   'Your lender approves the loan for closing.'),
  ('00000000-0000-4000-8000-000000000001', '7e000000-0000-4000-8000-000000000001', 'closed',
   'Closed', 80, 'title_company',
   'You sign at the title company and the property is recorded in your entity''s name.'),
  ('00000000-0000-4000-8000-000000000001', '7e000000-0000-4000-8000-000000000001', 'managed',
   'Managed', 90, 'property_manager',
   'Your property manager runs the property after closing.');

-------------------------------------------------------------------------------
-- Trigger functions (SECURITY DEFINER: they write tables clients cannot write)
-------------------------------------------------------------------------------
-- Stage milestones before the current stage are done, the current one is current, later
-- ones are pending. Skipped steps stay skipped unless they become current.
create function private.sync_stage_milestones(p_deal_id uuid, p_stage public.deal_stage)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_current_order integer;
  v_today date := (now() at time zone 'America/Chicago')::date;
begin
  select m.sort_order into v_current_order
  from public.milestones m
  where m.deal_id = p_deal_id and m.stage = p_stage;

  update public.milestones m
     set status = x.new_status,
         completed_on = case when x.new_status = 'done' then coalesce(m.completed_on, v_today) else null end
    from (
      select s.id,
             case
               when s.stage = p_stage then 'current'::public.milestone_status
               when s.status = 'skipped' then 'skipped'::public.milestone_status
               when v_current_order is not null and s.sort_order < v_current_order then 'done'::public.milestone_status
               else 'pending'::public.milestone_status
             end as new_status
      from public.milestones s
      where s.deal_id = p_deal_id and s.stage is not null
    ) x
   where m.id = x.id
     and (m.status is distinct from x.new_status
          or (x.new_status = 'done' and m.completed_on is null)
          or (x.new_status <> 'done' and m.completed_on is not null));
end;
$$;
revoke all on function private.sync_stage_milestones(uuid, public.deal_stage) from public, anon, authenticated;

-- The actor of a change: the signed-in user and their role, or null for the service role.
create function private.current_actor_role()
returns public.org_role
language sql
stable
security definer
set search_path = ''
as $$
  select p.role from public.profiles p where p.id = (select auth.uid());
$$;
revoke all on function private.current_actor_role() from public, anon, authenticated;

create function private.deal_after_insert()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_template uuid;
begin
  select t.id into v_template
  from public.milestone_templates t
  where t.org_id = new.org_id and t.is_default;
  if v_template is null then
    raise exception 'organization % has no default milestone template', new.org_id using errcode = '23514';
  end if;

  insert into public.milestones (org_id, deal_id, stage, label, sort_order, responsible, investor_description)
  select new.org_id, new.id, s.stage, s.label, s.sort_order, s.responsible, s.investor_description
  from public.milestone_template_steps s
  where s.template_id = v_template;

  perform private.sync_stage_milestones(new.id, new.stage);

  insert into public.milestone_events (org_id, deal_id, stage, entered_at, actor_id, actor_role)
  values (new.org_id, new.id, new.stage, new.stage_entered_at, (select auth.uid()), private.current_actor_role());
  return null;
end;
$$;
revoke all on function private.deal_after_insert() from public, anon, authenticated;

create trigger deals_after_insert_copy_template
  after insert on public.deals
  for each row execute function private.deal_after_insert();

create function private.deal_after_stage_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.milestone_events
     set exited_at = new.stage_entered_at
   where deal_id = new.id and exited_at is null;

  insert into public.milestone_events (org_id, deal_id, stage, entered_at, actor_id, actor_role)
  values (new.org_id, new.id, new.stage, new.stage_entered_at, (select auth.uid()), private.current_actor_role());

  perform private.sync_stage_milestones(new.id, new.stage);

  -- Renovation complete: crew access on the default schedule ends 7 days from now.
  if old.stage = 'renovation' and new.stage > old.stage then
    update public.deal_assignments
       set access_expires_at = new.stage_entered_at + interval '7 days'
     where deal_id = new.id
       and role = 'crew'
       and ended_at is null
       and expiry_follows_renovation;
  end if;
  return null;
end;
$$;
revoke all on function private.deal_after_stage_change() from public, anon, authenticated;

create trigger deals_after_stage_change
  after update of stage on public.deals
  for each row
  when (old.stage is distinct from new.stage)
  execute function private.deal_after_stage_change();

-------------------------------------------------------------------------------
-- Contact card. Investors cannot read staff profiles, so this returns only the name,
-- email and phone of the deal's live agents, and only to someone who can read the deal
-- in an aal2 session (a SECURITY DEFINER function bypasses RLS, so it checks both itself).
-------------------------------------------------------------------------------
create function public.deal_contacts(p_deal_id uuid)
returns table (role public.assignment_role, full_name text, email text, phone text)
language sql
stable
security definer
set search_path = ''
as $$
  select a.role, p.full_name, p.email, p.phone
  from public.deal_assignments a
  join public.profiles p on p.id = a.profile_id
  where a.deal_id = p_deal_id
    and a.role = 'agent'
    and a.ended_at is null
    and (a.access_expires_at is null or a.access_expires_at > now())
    and p.deactivated_at is null
    and ((select auth.jwt()) ->> 'aal') = 'aal2'
    and private.can_read_deal(p_deal_id)
  order by p.full_name;
$$;
revoke all on function public.deal_contacts(uuid) from public, anon;
grant execute on function public.deal_contacts(uuid) to authenticated;
comment on function public.deal_contacts(uuid) is
  'Name, email and phone of the live agents on a deal, for anyone who can read the deal (aal2 only).';

-------------------------------------------------------------------------------
-- Grants
-------------------------------------------------------------------------------
revoke all on public.milestone_templates from anon, authenticated;
revoke all on public.milestone_template_steps from anon, authenticated;
revoke all on public.milestones from anon, authenticated;
revoke all on public.milestone_events from anon, authenticated;

grant select, delete on public.milestone_templates to authenticated;
grant insert (org_id, name, is_default) on public.milestone_templates to authenticated;
grant update (name, is_default) on public.milestone_templates to authenticated;

grant select, delete on public.milestone_template_steps to authenticated;
grant insert (org_id, template_id, stage, label, sort_order, responsible, investor_description)
  on public.milestone_template_steps to authenticated;
grant update (label, sort_order, responsible, investor_description)
  on public.milestone_template_steps to authenticated;

grant select, delete on public.milestones to authenticated;
-- No stage on insert: admins add custom steps only; stage steps come from the template.
grant insert (org_id, deal_id, label, sort_order, status, responsible, investor_description, due_on)
  on public.milestones to authenticated;
grant update (label, sort_order, status, responsible, investor_description, due_on, completed_on)
  on public.milestones to authenticated;

grant select on public.milestone_events to authenticated; -- no client writes

grant usage on type public.milestone_status to authenticated;
grant usage on type public.milestone_party to authenticated;

-------------------------------------------------------------------------------
-- RLS: templates (admins only)
-------------------------------------------------------------------------------
alter table public.milestone_templates enable row level security;
alter table public.milestone_template_steps enable row level security;

create policy milestone_templates_require_aal2
  on public.milestone_templates
  as restrictive
  for all
  to authenticated
  using (((select auth.jwt()) ->> 'aal') = 'aal2')
  with check (((select auth.jwt()) ->> 'aal') = 'aal2');

create policy milestone_templates_all_admins
  on public.milestone_templates
  for all
  to authenticated
  using ((select private.has_org_role(org_id, array['admin']::public.org_role[])))
  with check ((select private.has_org_role(org_id, array['admin']::public.org_role[])));

create policy milestone_template_steps_require_aal2
  on public.milestone_template_steps
  as restrictive
  for all
  to authenticated
  using (((select auth.jwt()) ->> 'aal') = 'aal2')
  with check (((select auth.jwt()) ->> 'aal') = 'aal2');

create policy milestone_template_steps_all_admins
  on public.milestone_template_steps
  for all
  to authenticated
  using ((select private.has_org_role(org_id, array['admin']::public.org_role[])))
  with check ((select private.has_org_role(org_id, array['admin']::public.org_role[])));

-------------------------------------------------------------------------------
-- RLS: milestones
-------------------------------------------------------------------------------
alter table public.milestones enable row level security;

create policy milestones_require_aal2
  on public.milestones
  as restrictive
  for all
  to authenticated
  using (((select auth.jwt()) ->> 'aal') = 'aal2')
  with check (((select auth.jwt()) ->> 'aal') = 'aal2');

create policy milestones_select_deal_readers
  on public.milestones
  for select
  to authenticated
  using ((select private.can_read_deal(deal_id)));

create policy milestones_insert_admins
  on public.milestones
  for insert
  to authenticated
  with check ((select private.has_org_role(org_id, array['admin']::public.org_role[])));

create policy milestones_update_admins
  on public.milestones
  for update
  to authenticated
  using ((select private.has_org_role(org_id, array['admin']::public.org_role[])))
  with check ((select private.has_org_role(org_id, array['admin']::public.org_role[])));

-- Stage steps are skipped, never deleted; only custom steps can be removed.
create policy milestones_delete_admins_custom_only
  on public.milestones
  for delete
  to authenticated
  using (
    stage is null
    and (select private.has_org_role(org_id, array['admin']::public.org_role[]))
  );

-------------------------------------------------------------------------------
-- RLS: milestone_events (read only)
-------------------------------------------------------------------------------
alter table public.milestone_events enable row level security;

create policy milestone_events_require_aal2
  on public.milestone_events
  as restrictive
  for all
  to authenticated
  using (((select auth.jwt()) ->> 'aal') = 'aal2')
  with check (((select auth.jwt()) ->> 'aal') = 'aal2');

create policy milestone_events_select_deal_readers
  on public.milestone_events
  for select
  to authenticated
  using ((select private.can_read_deal(deal_id)));
