-- Phase 2: how crew see their work, and how their access ends.
--
--   * crew_properties: the crew screens read this view only. It joins the crew member's own
--     live assignments to the property, and has no money columns (it never touches deals or
--     deal_internal). security_invoker = true, so the caller's own RLS applies underneath:
--     once access_expires_at passes, the property policy stops matching and the view is empty.
--   * end_expired_crew_access(): run nightly by the server (service role only). RLS already
--     ends access at expiry; this records the end (ended_at, ended_reason = 'expired') so the
--     assignment shows as finished and the server can write audit_log for each one.

create view public.crew_properties
with (security_invoker = true)
as
select
  a.id as assignment_id,
  a.org_id,
  a.deal_id,
  a.access_expires_at,
  p.id as property_id,
  p.address_line1,
  p.address_line2,
  p.city,
  p.county,
  p.state,
  p.postal_code,
  p.beds,
  p.baths,
  p.sqft,
  p.year_built
from public.deal_assignments a
join public.properties p on p.id = a.property_id and p.org_id = a.org_id
where a.profile_id = (select auth.uid())
  and a.role = 'crew'
  and a.ended_at is null
  and a.access_expires_at > now();

comment on view public.crew_properties is
  'Crew-facing: the caller''s live crew assignments and their properties. No money fields, by design.';

revoke all on public.crew_properties from anon, authenticated;
grant select on public.crew_properties to authenticated;

create function public.end_expired_crew_access()
returns table (assignment_id uuid, org_id uuid, deal_id uuid, profile_id uuid, access_expires_at timestamptz)
language sql
volatile
security definer
set search_path = ''
as $$
  update public.deal_assignments a
     set ended_at = now(),
         ended_reason = 'expired'
   where a.role = 'crew'
     and a.ended_at is null
     and a.access_expires_at <= now()
  returning a.id, a.org_id, a.deal_id, a.profile_id, a.access_expires_at;
$$;
revoke all on function public.end_expired_crew_access() from public, anon, authenticated;
grant execute on function public.end_expired_crew_access() to service_role;
comment on function public.end_expired_crew_access() is
  'Service role only (nightly job): marks expired crew assignments as ended and returns them.';
