-- Phase 4: renovation photos (before, during, after), taken by crew on their phones.
--
-- Upload pipeline (same shape as documents, Phase 3):
--   1. The crew member's own session inserts the row, so RLS decides: crew may insert only for a
--      property they hold a live crew assignment on (assigned, not ended, access_expires_at in the
--      future). Whatever the client sends, a new row starts pending, outside any final path, not a
--      cover and unpaired.
--   2. The browser uploads to the quarantine bucket through a one-time signed URL.
--   3. The server (service role) checks the type by content, scans for malware, re-encodes the
--      image (upright, at most 2000 px, no metadata, plus a thumbnail), stores both in the
--      property-photos bucket and marks the row clean. Only the service role writes the scan and
--      storage columns: they are not in the column grants.
--
-- Who reads a photo (only clean ones, admins excepted):
--   * Admins: every photo of their organization, pending and refused ones too.
--   * Investor owners and co-owners, and the live agent, of a deal on the property.
--   * Crew holding a live assignment on the property.
--   * Viewers get nothing (docs/SPEC.md: documents and financials only).
-- Who changes one:
--   * Admins relabel (room, phase, alt text), choose the cover, pair before and after, delete.
--   * Crew relabel their own photos (room, phase, alt text) while their access is live.
-- Photos are not transaction records: no retention rule; admins may delete them.

create type public.photo_phase as enum ('before', 'during', 'after');
grant usage on type public.photo_phase to authenticated;

create table public.photos (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id),
  property_id uuid not null,
  scope_item_id uuid,
  phase public.photo_phase not null,
  room text check (char_length(btrim(room)) between 1 and 80),
  -- Every image needs alt text (WCAG 2.2 AA). Filled from phase and room when left blank.
  alt_text text not null check (char_length(btrim(alt_text)) between 1 and 300),
  -- AI suggestions (Phase 5). Never shown as fact; crew and admins edit room and alt_text.
  ai_room text check (char_length(ai_room) <= 80),
  ai_confidence numeric(4, 3) check (ai_confidence between 0 and 1),
  pair_id uuid,
  is_cover boolean not null default false,
  source text not null check (source in ('crew', 'admin')),
  scan_status public.scan_status not null default 'pending',
  scanned_at timestamptz,
  quarantine_path text check (char_length(quarantine_path) <= 500),
  storage_path text check (char_length(storage_path) <= 500),
  thumb_path text check (char_length(thumb_path) <= 500),
  sha256 text check (sha256 ~ '^[0-9a-f]{64}$'),
  width integer check (width between 1 and 20000),
  height integer check (height between 1 and 20000),
  size_bytes integer check (size_bytes between 1 and 26214400),
  captured_at timestamptz,
  uploaded_by uuid references public.profiles (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, org_id),
  foreign key (property_id, org_id) references public.properties (id, org_id),
  -- A photo can only point at a scope item of its own property.
  foreign key (scope_item_id, property_id) references public.scope_items (id, property_id)
    on delete set null (scope_item_id),
  constraint photos_clean_has_files check (
    scan_status <> 'clean' or (storage_path is not null and thumb_path is not null and sha256 is not null)
  ),
  constraint photos_pair_before_after check (pair_id is null or phase in ('before', 'after')),
  constraint photos_curated_only_clean check ((not is_cover and pair_id is null) or scan_status = 'clean')
);
create unique index photos_one_cover_per_property on public.photos (property_id) where is_cover;
create unique index photos_pair_phase_key on public.photos (pair_id, phase) where pair_id is not null;
create unique index photos_storage_path_key on public.photos (storage_path) where storage_path is not null;
create unique index photos_thumb_path_key on public.photos (thumb_path) where thumb_path is not null;
create index photos_property_id_org_id_idx on public.photos (property_id, org_id);
create index photos_scope_item_id_property_id_idx on public.photos (scope_item_id, property_id);
create index photos_org_id_idx on public.photos (org_id);
create index photos_uploaded_by_idx on public.photos (uploaded_by);
create index photos_scan_pending_idx on public.photos (created_at) where scan_status = 'pending';
comment on table public.photos is
  'Renovation photos. Crew insert for live assignments only; readers see clean photos; the server writes scan and storage columns.';

create trigger photos_set_updated_at
  before update on public.photos
  for each row execute function private.set_updated_at();

-------------------------------------------------------------------------------
-- Alt text from phase and room ("Before: kitchen"), used when none is given.
-------------------------------------------------------------------------------
create function private.photo_default_alt(p_phase public.photo_phase, p_room text)
returns text
language sql
immutable
set search_path = ''
as $$
  select initcap(p_phase::text) || ' photo: ' || coalesce(nullif(btrim(p_room), ''), 'the property');
$$;
revoke all on function private.photo_default_alt(public.photo_phase, text) from public, anon;
-- The insert and update triggers run as the caller, so signed-in users need to execute it.
grant execute on function private.photo_default_alt(public.photo_phase, text) to authenticated;

-------------------------------------------------------------------------------
-- New rows: pending, in quarantine, not curated. Whatever the client sends.
-------------------------------------------------------------------------------
create function private.photos_prepare_insert()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.alt_text is null or btrim(new.alt_text) = '' then
    new.alt_text := private.photo_default_alt(new.phase, new.room);
  end if;
  if current_user in ('postgres', 'service_role', 'supabase_admin') then
    return new; -- the server and seeds may write finished rows
  end if;
  new.quarantine_path := 'photos/' || new.org_id::text || '/' || new.id::text;
  new.storage_path := null;
  new.thumb_path := null;
  new.sha256 := null;
  new.width := null;
  new.height := null;
  new.size_bytes := null;
  new.scan_status := 'pending';
  new.scanned_at := null;
  new.is_cover := false;
  new.pair_id := null;
  new.ai_room := null;
  new.ai_confidence := null;
  return new;
end;
$$;
revoke all on function private.photos_prepare_insert() from public, anon, authenticated;

create trigger photos_a_prepare_insert
  before insert on public.photos
  for each row execute function private.photos_prepare_insert();

-------------------------------------------------------------------------------
-- Updates. Column grants already keep clients off the scan and storage columns; this guard holds
-- identity for every role and limits non-admins (live crew) to relabelling.
-------------------------------------------------------------------------------
create function private.photos_guard_update()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.id is distinct from old.id
     or new.org_id is distinct from old.org_id
     or new.property_id is distinct from old.property_id
     or new.source is distinct from old.source
     or new.uploaded_by is distinct from old.uploaded_by
     or new.created_at is distinct from old.created_at then
    raise exception 'that photo column cannot be changed' using errcode = '42501';
  end if;
  -- A clean photo stays clean: its stored files and fingerprint never change.
  if old.scan_status = 'clean' and (new.scan_status <> 'clean'
                                    or new.storage_path is distinct from old.storage_path
                                    or new.thumb_path is distinct from old.thumb_path
                                    or new.sha256 is distinct from old.sha256) then
    raise exception 'a clean photo''s files cannot be replaced; upload a new photo' using errcode = '42501';
  end if;
  if current_user in ('postgres', 'service_role', 'supabase_admin')
     or private.has_org_role(old.org_id, array['admin']::public.org_role[]) then
    if btrim(coalesce(new.alt_text, '')) = '' then
      new.alt_text := private.photo_default_alt(new.phase, new.room);
    end if;
    return new;
  end if;
  if new.is_cover is distinct from old.is_cover
     or new.pair_id is distinct from old.pair_id
     or new.scope_item_id is distinct from old.scope_item_id then
    raise exception 'crew can change only the room, phase and description of a photo' using errcode = '42501';
  end if;
  if btrim(coalesce(new.alt_text, '')) = '' then
    new.alt_text := private.photo_default_alt(new.phase, new.room);
  end if;
  return new;
end;
$$;
revoke all on function private.photos_guard_update() from public, anon, authenticated;

create trigger photos_a_guard_update
  before update on public.photos
  for each row execute function private.photos_guard_update();

-- Both photos of a before/after pair show the same property. Deferred, so an admin can pair two
-- photos in one transaction.
create function private.photos_pair_same_property()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.pair_id is not null and exists (
    select 1 from public.photos p
    where p.pair_id = new.pair_id and p.property_id <> new.property_id
  ) then
    raise exception 'a before/after pair must show one property' using errcode = '23514';
  end if;
  return null;
end;
$$;
revoke all on function private.photos_pair_same_property() from public, anon, authenticated;

create constraint trigger photos_pair_same_property
  after insert or update of pair_id on public.photos
  deferrable initially deferred
  for each row execute function private.photos_pair_same_property();

-------------------------------------------------------------------------------
-- Read helper, used by the storage policy and the photo route. SECURITY DEFINER.
-------------------------------------------------------------------------------
create function private.can_read_photo(p_photo_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.photos ph
    where ph.id = p_photo_id
      and ph.scan_status = 'clean'
      and (
        private.has_org_role(ph.org_id, array['admin']::public.org_role[])
        or private.can_read_property_renovation(ph.property_id)
        or private.is_active_crew(ph.property_id)
      )
  );
$$;
revoke all on function private.can_read_photo(uuid) from public, anon;
grant execute on function private.can_read_photo(uuid) to authenticated;

-------------------------------------------------------------------------------
-- Grants
-------------------------------------------------------------------------------
revoke all on public.photos from anon, authenticated;
revoke truncate on public.photos from service_role;
grant select, delete on public.photos to authenticated;
grant insert (id, org_id, property_id, scope_item_id, phase, room, alt_text, source, captured_at, uploaded_by)
  on public.photos to authenticated;
grant update (scope_item_id, phase, room, alt_text, is_cover, pair_id)
  on public.photos to authenticated;

-------------------------------------------------------------------------------
-- RLS
-------------------------------------------------------------------------------
alter table public.photos enable row level security;

create policy photos_require_aal2
  on public.photos
  as restrictive
  for all
  to authenticated
  using (((select auth.jwt()) ->> 'aal') = 'aal2')
  with check (((select auth.jwt()) ->> 'aal') = 'aal2');

create policy photos_select_admins
  on public.photos
  for select
  to authenticated
  using ((select private.has_org_role(org_id, array['admin']::public.org_role[])));

create policy photos_select_clean_readers
  on public.photos
  for select
  to authenticated
  using (
    scan_status = 'clean'
    and (
      (select private.can_read_property_renovation(property_id))
      or (select private.is_active_crew(property_id))
    )
  );

create policy photos_insert_live_crew
  on public.photos
  for insert
  to authenticated
  with check (
    source = 'crew'
    and uploaded_by = (select auth.uid())
    and (select private.is_org_member(org_id))
    and (select private.is_active_crew(property_id))
  );

create policy photos_insert_admins
  on public.photos
  for insert
  to authenticated
  with check (
    source = 'admin'
    and uploaded_by = (select auth.uid())
    and (select private.has_org_role(org_id, array['admin']::public.org_role[]))
  );

create policy photos_update_admins
  on public.photos
  for update
  to authenticated
  using ((select private.has_org_role(org_id, array['admin']::public.org_role[])))
  with check ((select private.has_org_role(org_id, array['admin']::public.org_role[])));

-- Crew relabel their own clean photos while their access is live (the guard limits the columns).
create policy photos_update_own_live_crew
  on public.photos
  for update
  to authenticated
  using (uploaded_by = (select auth.uid()) and (select private.is_active_crew(property_id)))
  with check (uploaded_by = (select auth.uid()) and (select private.is_active_crew(property_id)));

create policy photos_delete_admins
  on public.photos
  for delete
  to authenticated
  using ((select private.has_org_role(org_id, array['admin']::public.org_role[])));

-------------------------------------------------------------------------------
-- Malware scan results for photos.
-------------------------------------------------------------------------------
alter table public.file_scans
  add column photo_id uuid,
  add constraint file_scans_photo_fkey foreign key (photo_id, org_id)
    references public.photos (id, org_id) on delete set null (photo_id),
  add constraint file_scans_one_subject check (document_id is null or photo_id is null);
create index file_scans_photo_id_org_id_idx on public.file_scans (photo_id, org_id);
comment on column public.file_scans.photo_id is 'The scanned photo (null once the photo is deleted).';
