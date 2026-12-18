-- Persona setup below is copied verbatim across the RLS test files (see CLAUDE.md).
begin;
create extension if not exists pgtap with schema extensions;

select plan(34);

-------------------------------------------------------------------------------
-- Persona setup (same block in every RLS test file; rolled back at the end).
--   org 1 (the real organization):
--     admin      a...0a        agent  a...0b        crew   a...0c
--     owner      a...0d  owner of entity A (LLC)
--     co-owner   a...0e  co-owner of entity A
--     viewer     a...0f  viewer (CPA) of entity B (individual)
--     owner B    a...11  owner of entity B   ("another entity's owner" for A)
--     deactivated a...12 investor, deactivated
--   org 2: outsider admin a...10
-------------------------------------------------------------------------------
create schema tests;
grant usage on schema tests to anon, authenticated, service_role;

-- Act as a signed-in user with the given assurance level ('aal1' or 'aal2').
create function tests.login(p_user uuid, p_aal text, p_session uuid default null) returns void
language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object(
    'sub', p_user, 'role', 'authenticated', 'aud', 'authenticated', 'aal', p_aal,
    'session_id', coalesce(p_session, '5e550000-0000-4000-8000-000000000000'::uuid))::text, true);
  perform set_config('role', 'authenticated', true);
end $$;

create function tests.login_anon() returns void
language plpgsql as $$
begin
  perform set_config('request.jwt.claims', '{"role":"anon"}', true);
  perform set_config('role', 'anon', true);
end $$;

create function tests.login_service_role() returns void
language plpgsql as $$
begin
  perform set_config('request.jwt.claims', '{"role":"service_role"}', true);
  perform set_config('role', 'service_role', true);
end $$;

create function tests.logout() returns void
language plpgsql as $$
begin
  perform set_config('role', 'postgres', true);
  perform set_config('request.jwt.claims', '', true);
end $$;

-- Run a statement as the current role and return how many rows it touched.
create function tests.rows_affected(p_sql text) returns integer
language plpgsql as $$
declare n integer;
begin
  execute p_sql;
  get diagnostics n = row_count;
  return n;
end $$;

grant execute on all functions in schema tests to anon, authenticated, service_role;

-- Create an auth user the way the server does: role and org in app_metadata.
create function tests.make_user(p_id uuid, p_email text, p_org uuid, p_role text) returns void
language plpgsql as $$
begin
  insert into auth.users (id, email, aud, role, raw_app_meta_data, raw_user_meta_data)
  values (p_id, p_email, 'authenticated', 'authenticated',
          jsonb_build_object('org_id', p_org, 'role', p_role, 'full_name', initcap(split_part(p_email, '@', 1))),
          '{}'::jsonb);
end $$;

insert into public.organizations (id, name)
values ('00000000-0000-4000-8000-000000000002', 'Some Other Company');

select tests.make_user('a0000000-0000-4000-8000-00000000000a', 'admin@test.local',    '00000000-0000-4000-8000-000000000001', 'admin');
select tests.make_user('a0000000-0000-4000-8000-00000000000b', 'agent@test.local',    '00000000-0000-4000-8000-000000000001', 'agent');
select tests.make_user('a0000000-0000-4000-8000-00000000000c', 'crew@test.local',     '00000000-0000-4000-8000-000000000001', 'crew');
select tests.make_user('a0000000-0000-4000-8000-00000000000d', 'owner@test.local',    '00000000-0000-4000-8000-000000000001', 'investor');
select tests.make_user('a0000000-0000-4000-8000-00000000000e', 'coowner@test.local',  '00000000-0000-4000-8000-000000000001', 'investor');
select tests.make_user('a0000000-0000-4000-8000-00000000000f', 'viewer@test.local',   '00000000-0000-4000-8000-000000000001', 'investor');
select tests.make_user('a0000000-0000-4000-8000-000000000011', 'ownerb@test.local',   '00000000-0000-4000-8000-000000000001', 'investor');
select tests.make_user('a0000000-0000-4000-8000-000000000012', 'gone@test.local',     '00000000-0000-4000-8000-000000000001', 'investor');
select tests.make_user('a0000000-0000-4000-8000-000000000010', 'outsider@test.local', '00000000-0000-4000-8000-000000000002', 'admin');
update public.profiles set deactivated_at = now() where id = 'a0000000-0000-4000-8000-000000000012';

insert into public.investing_entities (id, org_id, type, legal_name, state, ein_last4, created_by) values
  ('e0000000-0000-4000-8000-00000000000a', '00000000-0000-4000-8000-000000000001', 'llc', 'Entity A LLC', 'AL', '1234', 'a0000000-0000-4000-8000-00000000000a'),
  ('e0000000-0000-4000-8000-00000000000b', '00000000-0000-4000-8000-000000000001', 'individual', 'Entity B', 'MS', null, 'a0000000-0000-4000-8000-00000000000a');

insert into public.entity_members (org_id, entity_id, user_id, role, invited_by, accepted_at) values
  ('00000000-0000-4000-8000-000000000001', 'e0000000-0000-4000-8000-00000000000a', 'a0000000-0000-4000-8000-00000000000d', 'owner',    'a0000000-0000-4000-8000-00000000000a', now()),
  ('00000000-0000-4000-8000-000000000001', 'e0000000-0000-4000-8000-00000000000a', 'a0000000-0000-4000-8000-00000000000e', 'co_owner', 'a0000000-0000-4000-8000-00000000000a', now()),
  ('00000000-0000-4000-8000-000000000001', 'e0000000-0000-4000-8000-00000000000b', 'a0000000-0000-4000-8000-000000000011', 'owner',    'a0000000-0000-4000-8000-00000000000a', now()),
  ('00000000-0000-4000-8000-000000000001', 'e0000000-0000-4000-8000-00000000000b', 'a0000000-0000-4000-8000-00000000000f', 'viewer',   'a0000000-0000-4000-8000-000000000011', now()),
  ('00000000-0000-4000-8000-000000000001', 'e0000000-0000-4000-8000-00000000000b', 'a0000000-0000-4000-8000-000000000012', 'viewer',   'a0000000-0000-4000-8000-00000000000a', now());

-- RLS tests for public.invitations: invite-only access and owner requests.
insert into public.invitations (id, org_id, email, org_role, entity_id, entity_role, status,
                                token_hash, sent_at, expires_at, requested_by, approved_by) values
  ('1a000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000001', 'newowner@test.local',
   'investor', 'e0000000-0000-4000-8000-00000000000a', 'co_owner', 'sent',
   repeat('a', 64), now(), now() + interval '72 hours',
   'a0000000-0000-4000-8000-00000000000a', 'a0000000-0000-4000-8000-00000000000a'),
  ('1a000000-0000-4000-8000-000000000002', '00000000-0000-4000-8000-000000000001', 'cpa2@test.local',
   'investor', 'e0000000-0000-4000-8000-00000000000b', 'viewer', 'pending_approval',
   null, null, null, 'a0000000-0000-4000-8000-000000000011', null),
  ('1a000000-0000-4000-8000-000000000003', '00000000-0000-4000-8000-000000000001', 'newagent@test.local',
   'agent', null, null, 'sent', repeat('b', 64), now(), now() + interval '72 hours',
   'a0000000-0000-4000-8000-00000000000a', 'a0000000-0000-4000-8000-00000000000a');

-------------------------------------------------------------------------------
-- Nobody reads token hashes
-------------------------------------------------------------------------------
create function tests.cannot_read_token(p_user uuid, p_label text)
returns setof text language plpgsql as $$
begin
  perform tests.login(p_user, 'aal2');
  return next throws_ok('select token_hash from public.invitations', '42501', null,
    p_label || ': cannot read token hashes');
  perform tests.logout();
end $$;
grant execute on function tests.cannot_read_token(uuid, text) to authenticated;
select tests.cannot_read_token('a0000000-0000-4000-8000-00000000000a', 'admin');
select tests.cannot_read_token('a0000000-0000-4000-8000-00000000000d', 'owner');

-------------------------------------------------------------------------------
-- Visibility
-------------------------------------------------------------------------------
create function tests.visible_invites(p_user uuid) returns setof text
language plpgsql as $$
begin
  perform tests.login(p_user, 'aal2');
  return query select email from public.invitations where email like '%@test.local' order by email;
  perform tests.logout();
end $$;
grant execute on function tests.visible_invites(uuid) to authenticated;

select results_eq($$ select tests.visible_invites('a0000000-0000-4000-8000-00000000000a') $$,
  $$ values ('cpa2@test.local'), ('newagent@test.local'), ('newowner@test.local') $$,
  'admin: sees every invitation and request');
select results_eq($$ select tests.visible_invites('a0000000-0000-4000-8000-00000000000d') $$,
  $$ values ('newowner@test.local') $$, 'owner: sees only their entity''s invitations');
select results_eq($$ select tests.visible_invites('a0000000-0000-4000-8000-000000000011') $$,
  $$ values ('cpa2@test.local') $$, 'entity B owner: sees only entity B''s requests');
select is_empty($$ select tests.visible_invites('a0000000-0000-4000-8000-00000000000e') $$,
  'co-owner: sees no invitations');
select is_empty($$ select tests.visible_invites('a0000000-0000-4000-8000-00000000000f') $$,
  'viewer: sees no invitations');
select is_empty($$ select tests.visible_invites('a0000000-0000-4000-8000-00000000000b') $$,
  'agent: sees no invitations');
select is_empty($$ select tests.visible_invites('a0000000-0000-4000-8000-00000000000c') $$,
  'crew: sees no invitations');
select is_empty($$ select tests.visible_invites('a0000000-0000-4000-8000-000000000010') $$,
  'other-org admin: sees no invitations');

-------------------------------------------------------------------------------
-- Owner requests: co-owner or viewer, own entity, pending only
-------------------------------------------------------------------------------
select tests.login('a0000000-0000-4000-8000-00000000000d', 'aal2');
select lives_ok(
  $$ insert into public.invitations (org_id, email, org_role, entity_id, entity_role, status, requested_by)
     values ('00000000-0000-4000-8000-000000000001', 'spouse@test.local', 'investor',
             'e0000000-0000-4000-8000-00000000000a', 'co_owner', 'pending_approval', auth.uid()) $$,
  'owner: can ask to add a co-owner');
select lives_ok(
  $$ insert into public.invitations (org_id, email, org_role, entity_id, entity_role, status, requested_by)
     values ('00000000-0000-4000-8000-000000000001', 'cpa@test.local', 'investor',
             'e0000000-0000-4000-8000-00000000000a', 'viewer', 'pending_approval', auth.uid()) $$,
  'owner: can ask to add a viewer');
select throws_ok(
  $$ insert into public.invitations (org_id, email, org_role, entity_id, entity_role, status, requested_by)
     values ('00000000-0000-4000-8000-000000000001', 'owner2@test.local', 'investor',
             'e0000000-0000-4000-8000-00000000000a', 'owner', 'pending_approval', auth.uid()) $$,
  '42501', null, 'owner: cannot ask to add another owner');
select throws_ok(
  $$ insert into public.invitations (org_id, email, org_role, entity_id, entity_role, status, requested_by)
     values ('00000000-0000-4000-8000-000000000001', 'sneaky@test.local', 'investor',
             'e0000000-0000-4000-8000-00000000000b', 'viewer', 'pending_approval', auth.uid()) $$,
  '42501', null, 'owner: cannot ask to add people to another entity');
select throws_ok(
  $$ insert into public.invitations (org_id, email, org_role, entity_id, entity_role, status,
                                     token_hash, sent_at, expires_at, requested_by)
     values ('00000000-0000-4000-8000-000000000001', 'direct@test.local', 'investor',
             'e0000000-0000-4000-8000-00000000000a', 'viewer', 'sent',
             repeat('c', 64), now(), now() + interval '1 hour', auth.uid()) $$,
  '42501', null, 'owner: cannot send an invitation without admin approval');
select throws_ok(
  $$ insert into public.invitations (org_id, email, org_role, status, requested_by)
     values ('00000000-0000-4000-8000-000000000001', 'staff@test.local', 'admin', 'pending_approval', auth.uid()) $$,
  '42501', null, 'owner: cannot request a staff invitation');
select is(
  tests.rows_affected($$ update public.invitations set status = 'sent', approved_by = auth.uid() $$),
  0, 'owner: cannot approve requests');
select tests.logout();

create function tests.cannot_request(p_user uuid, p_entity uuid, p_label text)
returns setof text language plpgsql as $$
begin
  perform tests.login(p_user, 'aal2');
  return next throws_ok(
    format($q$ insert into public.invitations (org_id, email, org_role, entity_id, entity_role, status, requested_by)
               values ('00000000-0000-4000-8000-000000000001', 'friend@test.local', 'investor',
                       %L, 'viewer', 'pending_approval', auth.uid()) $q$, p_entity),
    '42501', null, p_label || ': cannot ask to add people');
  perform tests.logout();
end $$;
grant execute on function tests.cannot_request(uuid, uuid, text) to authenticated;
select tests.cannot_request('a0000000-0000-4000-8000-00000000000e', 'e0000000-0000-4000-8000-00000000000a', 'co-owner');
select tests.cannot_request('a0000000-0000-4000-8000-00000000000f', 'e0000000-0000-4000-8000-00000000000b', 'viewer');
select tests.cannot_request('a0000000-0000-4000-8000-00000000000b', 'e0000000-0000-4000-8000-00000000000a', 'agent');
select tests.cannot_request('a0000000-0000-4000-8000-00000000000c', 'e0000000-0000-4000-8000-00000000000a', 'crew');
select tests.cannot_request('a0000000-0000-4000-8000-000000000012', 'e0000000-0000-4000-8000-00000000000b', 'deactivated user');

-------------------------------------------------------------------------------
-- Admin: invite and approve, within 72 hours
-------------------------------------------------------------------------------
select tests.login('a0000000-0000-4000-8000-00000000000a', 'aal2');
select lives_ok(
  $$ insert into public.invitations (org_id, email, org_role, status, token_hash, sent_at, expires_at, requested_by, approved_by)
     values ('00000000-0000-4000-8000-000000000001', 'crew2@test.local', 'crew', 'sent',
             repeat('d', 64), now(), now() + interval '72 hours', auth.uid(), auth.uid()) $$,
  'admin: can invite staff');
select is(
  tests.rows_affected($$ update public.invitations
                         set status = 'sent', token_hash = repeat('e', 64), sent_at = now(),
                             expires_at = now() + interval '72 hours', approved_by = auth.uid()
                         where id = '1a000000-0000-4000-8000-000000000002' $$),
  1, 'admin: can approve an owner''s request');
select throws_ok(
  $$ insert into public.invitations (org_id, email, org_role, status, token_hash, sent_at, expires_at, requested_by)
     values ('00000000-0000-4000-8000-000000000001', 'late@test.local', 'agent', 'sent',
             repeat('f', 64), now(), now() + interval '73 hours', auth.uid()) $$,
  '23514', null, 'an invitation cannot last longer than 72 hours');
select throws_ok(
  $$ insert into public.invitations (org_id, email, org_role, status, token_hash, requested_by)
     values ('00000000-0000-4000-8000-000000000001', 'tok@test.local', 'agent', 'pending_approval',
             repeat('0', 64), auth.uid()) $$,
  '23514', null, 'a pending request cannot carry a token');
select throws_ok(
  $$ insert into public.invitations (org_id, email, org_role, entity_id, entity_role, status, requested_by)
     values ('00000000-0000-4000-8000-000000000001', 'newagent@test.local', 'agent', null, null,
             'pending_approval', auth.uid()) $$,
  '23505', null, 'only one open invitation per email');
select throws_ok(
  $$ insert into public.invitations (org_id, email, org_role, entity_id, entity_role, status, requested_by)
     values ('00000000-0000-4000-8000-000000000001', 'mixed@test.local', 'agent',
             'e0000000-0000-4000-8000-00000000000a', 'viewer', 'pending_approval', auth.uid()) $$,
  '23514', null, 'staff invitations cannot name an entity');
select throws_ok(
  $$ insert into public.invitations (org_id, email, org_role, status, token_hash, sent_at, expires_at, requested_by)
     values ('00000000-0000-4000-8000-000000000002', 'x@test.local', 'agent', 'sent',
             repeat('1', 64), now(), now() + interval '1 hour', auth.uid()) $$,
  '42501', null, 'admin: cannot invite into another organization');
select throws_ok(
  $$ delete from public.invitations $$, '42501', null, 'admin: cannot delete invitations (revoke instead)');
select tests.logout();

-------------------------------------------------------------------------------
-- Anonymous and aal1
-------------------------------------------------------------------------------
select tests.login_anon();
select throws_ok('select id from public.invitations', '42501', null, 'anonymous: cannot read invitations');
select tests.logout();

select tests.login('a0000000-0000-4000-8000-00000000000a', 'aal1');
select is((select count(*)::int from public.invitations), 0, 'aal1 admin: reads zero invitations');
select throws_ok(
  $$ insert into public.invitations (org_id, email, org_role, status, requested_by)
     values ('00000000-0000-4000-8000-000000000001', 'aal1@test.local', 'agent', 'pending_approval', auth.uid()) $$,
  '42501', null, 'aal1 admin: cannot create invitations');
select tests.logout();
select tests.login('a0000000-0000-4000-8000-00000000000d', 'aal1');
select throws_ok(
  $$ insert into public.invitations (org_id, email, org_role, entity_id, entity_role, status, requested_by)
     values ('00000000-0000-4000-8000-000000000001', 'aal1b@test.local', 'investor',
             'e0000000-0000-4000-8000-00000000000a', 'viewer', 'pending_approval', auth.uid()) $$,
  '42501', null, 'aal1 owner: cannot request members');
select tests.logout();

select * from finish();
rollback;
