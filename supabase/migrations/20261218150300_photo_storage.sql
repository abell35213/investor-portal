-- Phase 4: the property-photos bucket.
--
--   property-photos  Clean, re-encoded renovation photos (JPEG, at most 2000 px) and their
--                    thumbnails. Private, JPEG only, 10 MB cap.
--
-- Uploads land in the existing quarantine bucket first (path photos/<org>/<photo id>), which no
-- session role can read. No session role may insert, update or delete objects in property-photos:
-- the server writes after the malware scan and removes files when an admin deletes a photo.
-- Reads go through photos: an object is readable only when a clean photos row names it as its
-- storage_path or thumb_path and the caller may read that photo (private.can_read_photo). The
-- restrictive aal2 policy from Phase 1 (storage_objects_require_aal2) applies on top.

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types) values
  ('property-photos', 'property-photos', false, 10485760, array['image/jpeg']);

create function private.can_read_photo_object(p_bucket text, p_name text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.photos ph
    where p_bucket = 'property-photos'
      and (ph.storage_path = p_name or ph.thumb_path = p_name)
      and ph.scan_status = 'clean'
      and private.can_read_photo(ph.id)
  );
$$;
revoke all on function private.can_read_photo_object(text, text) from public, anon;
grant execute on function private.can_read_photo_object(text, text) to authenticated;

create policy photo_objects_select_readers
  on storage.objects
  for select
  to authenticated
  using (
    bucket_id = 'property-photos'
    and (select private.can_read_photo_object(bucket_id, name))
  );
