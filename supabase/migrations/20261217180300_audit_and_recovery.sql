-- Phase 1: audit log, two-factor recovery codes and recovery events.

-------------------------------------------------------------------------------
-- audit_log: insert-only. Written by the server helper logAudit() (service role);
-- read by admins. No role can update or delete a row, not even the service role.
-------------------------------------------------------------------------------
create table public.audit_log (
  id bigint generated always as identity primary key,
  org_id uuid not null references public.organizations (id),
  actor_id uuid,           -- no FK: the trail must outlive any profile change
  action text not null check (action ~ '^[a-z][a-z0-9_.]{2,80}$'),
  entity text,
  entity_id text,
  ip inet,
  user_agent text check (char_length(user_agent) <= 1000),
  aal text check (aal in ('aal1', 'aal2')),
  before jsonb,
  after jsonb,
  created_at timestamptz not null default now()
);
create index audit_log_org_created_idx on public.audit_log (org_id, created_at desc);
create index audit_log_actor_idx on public.audit_log (actor_id);
create index audit_log_entity_idx on public.audit_log (entity, entity_id);
comment on table public.audit_log is
  'Append-only record of security-relevant actions. Inserted by src/lib/audit.ts (logAudit) only.';

create function private.audit_log_is_append_only()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  raise exception 'audit_log is append-only' using errcode = '42501';
end;
$$;
revoke all on function private.audit_log_is_append_only() from public, anon, authenticated;

create trigger audit_log_no_update_or_delete
  before update or delete on public.audit_log
  for each row execute function private.audit_log_is_append_only();
create trigger audit_log_no_truncate
  before truncate on public.audit_log
  for each statement execute function private.audit_log_is_append_only();

revoke all on public.audit_log from anon, authenticated;
revoke update, delete, truncate on public.audit_log from service_role;
grant select on public.audit_log to authenticated;

alter table public.audit_log enable row level security;

create policy audit_log_require_aal2
  on public.audit_log
  as restrictive
  for all
  to authenticated
  using (((select auth.jwt()) ->> 'aal') = 'aal2')
  with check (((select auth.jwt()) ->> 'aal') = 'aal2');

create policy audit_log_select_admins
  on public.audit_log
  for select
  to authenticated
  using ((select private.has_org_role(org_id, array['admin']::public.org_role[])));

-------------------------------------------------------------------------------
-- mfa_recovery_codes: 10 one-time codes per user, scrypt-hashed by the server.
-- Hashes are never readable through the API; users see only how many are left.
-------------------------------------------------------------------------------
create table public.mfa_recovery_codes (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null,
  user_id uuid not null,
  code_hash text not null,
  used_at timestamptz,
  created_at timestamptz not null default now(),
  foreign key (user_id, org_id) references public.profiles (id, org_id) on delete cascade
);
create index mfa_recovery_codes_user_idx on public.mfa_recovery_codes (user_id);
comment on table public.mfa_recovery_codes is
  'Hashed one-time two-factor recovery codes. Written and checked by server code only.';

revoke all on public.mfa_recovery_codes from anon, authenticated;
grant select (id, org_id, user_id, used_at, created_at) on public.mfa_recovery_codes to authenticated;

alter table public.mfa_recovery_codes enable row level security;

create policy mfa_recovery_codes_require_aal2
  on public.mfa_recovery_codes
  as restrictive
  for all
  to authenticated
  using (((select auth.jwt()) ->> 'aal') = 'aal2')
  with check (((select auth.jwt()) ->> 'aal') = 'aal2');

create policy mfa_recovery_codes_select_self
  on public.mfa_recovery_codes
  for select
  to authenticated
  using (user_id = (select auth.uid()));

create policy mfa_recovery_codes_select_admins
  on public.mfa_recovery_codes
  for select
  to authenticated
  using ((select private.has_org_role(org_id, array['admin']::public.org_role[])));

-------------------------------------------------------------------------------
-- recovery_events: every two-factor reset (self-service code or admin-assisted).
-------------------------------------------------------------------------------
create type public.recovery_method as enum ('recovery_code', 'admin_phone');

create table public.recovery_events (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null,
  user_id uuid not null,
  method public.recovery_method not null,
  verified_by uuid references public.profiles (id),
  note text check (char_length(note) <= 1000),
  created_at timestamptz not null default now(),
  foreign key (user_id, org_id) references public.profiles (id, org_id),
  -- An admin-assisted reset always names the admin who checked identity by phone.
  constraint recovery_events_admin_phone_has_verifier check (
    method <> 'admin_phone' or verified_by is not null
  )
);
create index recovery_events_user_idx on public.recovery_events (user_id);
create index recovery_events_org_idx on public.recovery_events (org_id, created_at desc);
comment on table public.recovery_events is 'Two-factor resets. Inserted by server code only.';

revoke all on public.recovery_events from anon, authenticated;
grant select on public.recovery_events to authenticated;
grant usage on type public.recovery_method to authenticated;

alter table public.recovery_events enable row level security;

create policy recovery_events_require_aal2
  on public.recovery_events
  as restrictive
  for all
  to authenticated
  using (((select auth.jwt()) ->> 'aal') = 'aal2')
  with check (((select auth.jwt()) ->> 'aal') = 'aal2');

create policy recovery_events_select_self
  on public.recovery_events
  for select
  to authenticated
  using (user_id = (select auth.uid()));

create policy recovery_events_select_admins
  on public.recovery_events
  for select
  to authenticated
  using ((select private.has_org_role(org_id, array['admin']::public.org_role[])));
