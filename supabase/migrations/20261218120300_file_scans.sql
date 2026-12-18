-- Phase 3: malware scan results. One row per scan attempt of an uploaded file (Phase 4 adds
-- photos). Written by the server (service role) from the scan worker's answer; read by admins.

create type public.file_scan_result as enum ('clean', 'infected', 'error');
grant usage on type public.file_scan_result to authenticated;

create table public.file_scans (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id),
  -- Nullable so a purged document keeps its scan history (set null on delete).
  document_id uuid,
  scanner text not null check (char_length(scanner) between 1 and 200),
  result public.file_scan_result not null,
  signature text check (char_length(signature) <= 500),
  -- SHA-256 of the bytes as uploaded (before any image re-encoding).
  sha256 text check (sha256 ~ '^[0-9a-f]{64}$'),
  size_bytes integer check (size_bytes >= 0),
  scanned_at timestamptz not null default now(),
  foreign key (document_id, org_id) references public.documents (id, org_id) on delete set null (document_id)
);
create index file_scans_document_id_org_id_idx on public.file_scans (document_id, org_id);
create index file_scans_org_id_scanned_at_idx on public.file_scans (org_id, scanned_at desc);
comment on table public.file_scans is 'Malware scan results. Inserted by the server only; admins read.';

revoke all on public.file_scans from anon, authenticated;
grant select on public.file_scans to authenticated;

alter table public.file_scans enable row level security;

create policy file_scans_require_aal2
  on public.file_scans
  as restrictive
  for all
  to authenticated
  using (((select auth.jwt()) ->> 'aal') = 'aal2')
  with check (((select auth.jwt()) ->> 'aal') = 'aal2');

create policy file_scans_select_admins
  on public.file_scans
  for select
  to authenticated
  using ((select private.has_org_role(org_id, array['admin']::public.org_role[])));
