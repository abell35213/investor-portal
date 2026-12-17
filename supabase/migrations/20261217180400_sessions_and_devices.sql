-- Phase 1: app-level session tracking (30-minute idle timeout, 12-hour absolute
-- lifetime, sign out everywhere) and known devices (email on a new device).
--
-- A row in user_sessions is created by the server when a sign-in reaches aal2,
-- keyed by the Supabase Auth session id carried in the JWT (session_id claim).
-- src/proxy.ts reads it on every request and refreshes last_seen_at at most once
-- a minute. A missing, revoked, idle or expired row signs the user out.

create table public.user_devices (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null,
  user_id uuid not null,
  device_hash text not null check (device_hash ~ '^[0-9a-f]{64}$'),
  user_agent text check (char_length(user_agent) <= 1000),
  first_seen_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  unique (user_id, device_hash),
  foreign key (user_id, org_id) references public.profiles (id, org_id) on delete cascade
);
comment on table public.user_devices is
  'Browsers a user has completed two-factor sign-in from (hash of a random httpOnly cookie). Server writes only.';

create table public.user_sessions (
  id uuid primary key,  -- = auth.sessions.id (JWT session_id claim)
  org_id uuid not null,
  user_id uuid not null,
  device_id uuid references public.user_devices (id) on delete set null,
  ip inet,
  user_agent text check (char_length(user_agent) <= 1000),
  signed_in_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  revoked_at timestamptz,
  created_at timestamptz not null default now(),
  foreign key (user_id, org_id) references public.profiles (id, org_id) on delete cascade
);
create index user_sessions_user_idx on public.user_sessions (user_id);
comment on table public.user_sessions is
  'App-side view of each signed-in session, for idle and absolute timeouts and revocation. Server writes, except last_seen_at.';

-------------------------------------------------------------------------------
-- Ending every session of a user (deactivation, admin two-factor reset, removal
-- from an entity). The Auth admin API can only sign out with the user's own JWT,
-- so this deletes the user's Auth sessions (refresh tokens cascade) directly.
-- Callable by the service role only.
-------------------------------------------------------------------------------
create function public.revoke_user_sessions(p_user_id uuid)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  n integer;
begin
  update public.user_sessions
     set revoked_at = now()
   where user_id = p_user_id and revoked_at is null;
  delete from auth.sessions where user_id = p_user_id;
  get diagnostics n = row_count;
  return n;
end;
$$;
revoke all on function public.revoke_user_sessions(uuid) from public, anon, authenticated;
grant execute on function public.revoke_user_sessions(uuid) to service_role;
comment on function public.revoke_user_sessions(uuid) is
  'Service role only: ends every Auth session of a user and marks their app sessions revoked.';

-------------------------------------------------------------------------------
-- Grants
-------------------------------------------------------------------------------
revoke all on public.user_devices from anon, authenticated;
revoke all on public.user_sessions from anon, authenticated;
grant select on public.user_devices to authenticated;
grant select on public.user_sessions to authenticated;
grant update (last_seen_at) on public.user_sessions to authenticated;

-------------------------------------------------------------------------------
-- RLS
-------------------------------------------------------------------------------
alter table public.user_devices enable row level security;
alter table public.user_sessions enable row level security;

create policy user_devices_require_aal2
  on public.user_devices
  as restrictive
  for all
  to authenticated
  using (((select auth.jwt()) ->> 'aal') = 'aal2')
  with check (((select auth.jwt()) ->> 'aal') = 'aal2');

create policy user_devices_select_self
  on public.user_devices
  for select
  to authenticated
  using (user_id = (select auth.uid()));

create policy user_devices_select_admins
  on public.user_devices
  for select
  to authenticated
  using ((select private.has_org_role(org_id, array['admin']::public.org_role[])));

create policy user_sessions_require_aal2
  on public.user_sessions
  as restrictive
  for all
  to authenticated
  using (((select auth.jwt()) ->> 'aal') = 'aal2')
  with check (((select auth.jwt()) ->> 'aal') = 'aal2');

create policy user_sessions_select_self
  on public.user_sessions
  for select
  to authenticated
  using (user_id = (select auth.uid()));

create policy user_sessions_select_admins
  on public.user_sessions
  for select
  to authenticated
  using ((select private.has_org_role(org_id, array['admin']::public.org_role[])));

-- A user can only touch last_seen_at of their own live session, the one in their JWT,
-- and only to move it forward to "now".
create policy user_sessions_touch_own_current
  on public.user_sessions
  for update
  to authenticated
  using (
    user_id = (select auth.uid())
    and id = (((select auth.jwt()) ->> 'session_id')::uuid)
    and revoked_at is null
  )
  with check (
    user_id = (select auth.uid())
    and revoked_at is null
    and last_seen_at <= now() + interval '5 seconds'
  );
