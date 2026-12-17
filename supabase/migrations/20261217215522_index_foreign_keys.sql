-- Security Advisor (performance): cover every foreign key with an index, so joins and the
-- ON DELETE CASCADE checks don't scan whole tables. Composite (x, org_id) indexes replace
-- the single-column ones they extend. No change to RLS, grants or data.

drop index public.entity_members_user_id_idx;
create index entity_members_user_id_org_id_idx on public.entity_members (user_id, org_id);
create index entity_members_entity_id_org_id_idx on public.entity_members (entity_id, org_id);
create index entity_members_invited_by_idx on public.entity_members (invited_by);

create index investing_entities_created_by_idx on public.investing_entities (created_by);

drop index public.invitations_entity_id_idx;
create index invitations_entity_id_org_id_idx on public.invitations (entity_id, org_id);
create index invitations_accepted_user_id_idx on public.invitations (accepted_user_id);
create index invitations_approved_by_idx on public.invitations (approved_by);
create index invitations_requested_by_idx on public.invitations (requested_by);

drop index public.mfa_recovery_codes_user_idx;
create index mfa_recovery_codes_user_id_org_id_idx on public.mfa_recovery_codes (user_id, org_id);

drop index public.recovery_events_user_idx;
create index recovery_events_user_id_org_id_idx on public.recovery_events (user_id, org_id);
create index recovery_events_verified_by_idx on public.recovery_events (verified_by);

create index user_devices_user_id_org_id_idx on public.user_devices (user_id, org_id);

drop index public.user_sessions_user_idx;
create index user_sessions_user_id_org_id_idx on public.user_sessions (user_id, org_id);
create index user_sessions_device_id_idx on public.user_sessions (device_id);
