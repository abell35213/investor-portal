-- Phase 3: storage buckets for documents.
--
--   quarantine     Every upload lands here (through a one-time signed upload URL the server
--                  issues). NO policy exists for it, so no signed-in user, admin included, can
--                  read, list or overwrite it. Only the server (service role) reads it to scan.
--   investor-docs  Clean files of every audience except internal.
--   internal-docs  Clean internal files. Only admins can read them.
--
-- All three are private, capped at 25 MB, and accept only PDF, JPEG and PNG.
-- No session role may insert, update or delete objects in any bucket: the server writes
-- after the malware scan. Reads go through documents: an object is readable only when a
-- clean documents row points at it and the caller may read that row (private.can_read_document),
-- and objects in internal-docs need an admin on top. The restrictive aal2 policy from
-- Phase 1 (storage_objects_require_aal2) applies to all of it.

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types) values
  ('quarantine',    'quarantine',    false, 26214400, array['application/pdf', 'image/jpeg', 'image/png']),
  ('investor-docs', 'investor-docs', false, 26214400, array['application/pdf', 'image/jpeg', 'image/png']),
  ('internal-docs', 'internal-docs', false, 26214400, array['application/pdf', 'image/jpeg', 'image/png']);

create function private.can_read_document_object(p_bucket text, p_name text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.documents d
    where p_bucket in ('investor-docs', 'internal-docs')
      and d.storage_bucket = p_bucket
      and d.storage_path = p_name
      and d.scan_status = 'clean'
      and private.can_read_document(d.id)
      and (p_bucket <> 'internal-docs'
           or (d.audience = 'internal' and private.has_org_role(d.org_id, array['admin']::public.org_role[])))
  );
$$;
revoke all on function private.can_read_document_object(text, text) from public, anon;
grant execute on function private.can_read_document_object(text, text) to authenticated;

create policy document_objects_select_readers
  on storage.objects
  for select
  to authenticated
  using (
    bucket_id in ('investor-docs', 'internal-docs')
    and (select private.can_read_document_object(bucket_id, name))
  );
