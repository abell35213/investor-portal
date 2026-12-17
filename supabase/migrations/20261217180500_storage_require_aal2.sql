-- Phase 1: Storage is gated by two-factor too. No buckets exist yet (Phase 3 adds
-- them with their own permissive policies); this restrictive policy means that any
-- future storage policy only ever applies to aal2 sessions.

create policy storage_objects_require_aal2
  on storage.objects
  as restrictive
  for all
  to authenticated
  using (((select auth.jwt()) ->> 'aal') = 'aal2')
  with check (((select auth.jwt()) ->> 'aal') = 'aal2');

create policy storage_buckets_require_aal2
  on storage.buckets
  as restrictive
  for all
  to authenticated
  using (((select auth.jwt()) ->> 'aal') = 'aal2')
  with check (((select auth.jwt()) ->> 'aal') = 'aal2');
