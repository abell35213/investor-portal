-- Persona setup below is copied verbatim across the RLS test files (see CLAUDE.md).
begin;
create extension if not exists pgtap with schema extensions;

select plan(60);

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

-- RLS tests for public.investing_entities and public.entity_members.
-------------------------------------------------------------------------------
-- Visibility per persona
-------------------------------------------------------------------------------
create function tests.visible(p_user uuid, p_sql text) returns setof text
language plpgsql as $$
begin
  perform tests.login(p_user, 'aal2');
  return query execute p_sql;
  perform tests.logout();
end $$;
grant execute on function tests.visible(uuid, text) to authenticated;

-- entities
select results_eq(
  $$ select tests.visible('a0000000-0000-4000-8000-00000000000a', 'select legal_name from public.investing_entities where legal_name like ''Entity %'' order by 1') $$,
  $$ values ('Entity A LLC'), ('Entity B') $$, 'admin: sees every entity');
select is_empty(
  $$ select tests.visible('a0000000-0000-4000-8000-00000000000b', 'select legal_name from public.investing_entities') $$,
  'agent: sees no entities (deals arrive in Phase 2)');
select is_empty(
  $$ select tests.visible('a0000000-0000-4000-8000-00000000000c', 'select legal_name from public.investing_entities') $$,
  'crew: sees no entities');
select results_eq(
  $$ select tests.visible('a0000000-0000-4000-8000-00000000000d', 'select legal_name from public.investing_entities') $$,
  $$ values ('Entity A LLC') $$, 'owner: sees only their entity');
select results_eq(
  $$ select tests.visible('a0000000-0000-4000-8000-00000000000e', 'select legal_name from public.investing_entities') $$,
  $$ values ('Entity A LLC') $$, 'co-owner: sees only their entity');
select results_eq(
  $$ select tests.visible('a0000000-0000-4000-8000-00000000000f', 'select legal_name from public.investing_entities') $$,
  $$ values ('Entity B') $$, 'viewer: sees only the entity they view');
select results_eq(
  $$ select tests.visible('a0000000-0000-4000-8000-000000000011', 'select legal_name from public.investing_entities') $$,
  $$ values ('Entity B') $$, 'entity B owner: does not see entity A');
select is_empty(
  $$ select tests.visible('a0000000-0000-4000-8000-000000000012', 'select legal_name from public.investing_entities') $$,
  'deactivated viewer: sees nothing');
select is_empty(
  $$ select tests.visible('a0000000-0000-4000-8000-000000000010', 'select legal_name from public.investing_entities') $$,
  'other-org admin: sees nothing');

-- members
select is(
  (select count(*)::int from tests.visible('a0000000-0000-4000-8000-00000000000a', 'select user_id::text from public.entity_members where user_id::text like ''a0000000-%''')),
  5, 'admin: sees every membership');
select results_eq(
  $$ select tests.visible('a0000000-0000-4000-8000-00000000000d', 'select user_id::text from public.entity_members order by 1') $$,
  $$ values ('a0000000-0000-4000-8000-00000000000d'), ('a0000000-0000-4000-8000-00000000000e') $$,
  'owner: sees only their entity''s members');
select results_eq(
  $$ select tests.visible('a0000000-0000-4000-8000-00000000000f', 'select user_id::text from public.entity_members order by 1') $$,
  $$ values ('a0000000-0000-4000-8000-00000000000f'), ('a0000000-0000-4000-8000-000000000011'),
            ('a0000000-0000-4000-8000-000000000012') $$,
  'viewer: sees only their entity''s members');
select is_empty(
  $$ select tests.visible('a0000000-0000-4000-8000-00000000000b', 'select user_id::text from public.entity_members') $$,
  'agent: sees no memberships');
select is_empty(
  $$ select tests.visible('a0000000-0000-4000-8000-00000000000c', 'select user_id::text from public.entity_members') $$,
  'crew: sees no memberships');
select is_empty(
  $$ select tests.visible('a0000000-0000-4000-8000-000000000010', 'select user_id::text from public.entity_members') $$,
  'other-org admin: sees no memberships');

-------------------------------------------------------------------------------
-- Writes: admins only
-------------------------------------------------------------------------------
select tests.login('a0000000-0000-4000-8000-00000000000a', 'aal2');
select lives_ok(
  $$ insert into public.investing_entities (org_id, type, legal_name, state, ein_last4, created_by)
     values ('00000000-0000-4000-8000-000000000001', 'trust', 'Family Trust', 'AL', '9876',
             'a0000000-0000-4000-8000-00000000000a') $$,
  'admin: can create an entity');
select throws_ok(
  $$ insert into public.investing_entities (org_id, type, legal_name, state, ein_last4, created_by)
     values ('00000000-0000-4000-8000-000000000001', 'llc', 'Full EIN LLC', 'AL', '123456789',
             'a0000000-0000-4000-8000-00000000000a') $$,
  '23514', null, 'admin: a full EIN is rejected (last 4 digits only)');
select throws_ok(
  $$ insert into public.investing_entities (org_id, type, legal_name, state, created_by)
     values ('00000000-0000-4000-8000-000000000002', 'llc', 'Other Org LLC', 'AL',
             'a0000000-0000-4000-8000-00000000000a') $$,
  '42501', null, 'admin: cannot create an entity in another organization');
select is(
  tests.rows_affected($$ update public.investing_entities set legal_name = 'Entity A Holdings LLC'
                         where id = 'e0000000-0000-4000-8000-00000000000a' $$),
  1, 'admin: can rename an entity');
select throws_ok(
  $$ delete from public.investing_entities where id = 'e0000000-0000-4000-8000-00000000000b' $$,
  '42501', null, 'admin: cannot delete entities (records are retained)');
select lives_ok(
  $$ insert into public.entity_members (org_id, entity_id, user_id, role, invited_by)
     values ('00000000-0000-4000-8000-000000000001', 'e0000000-0000-4000-8000-00000000000a',
             'a0000000-0000-4000-8000-00000000000f', 'viewer', 'a0000000-0000-4000-8000-00000000000a') $$,
  'admin: can add an investor to an entity');
select throws_ok(
  $$ insert into public.entity_members (org_id, entity_id, user_id, role)
     values ('00000000-0000-4000-8000-000000000001', 'e0000000-0000-4000-8000-00000000000a',
             'a0000000-0000-4000-8000-00000000000b', 'viewer') $$,
  '23514', null, 'admin: staff cannot be added as entity members');
select throws_ok(
  $$ insert into public.entity_members (org_id, entity_id, user_id, role)
     values ('00000000-0000-4000-8000-000000000001', 'e0000000-0000-4000-8000-00000000000a',
             'a0000000-0000-4000-8000-000000000010', 'viewer') $$,
  '23503', null, 'admin: a user from another organization cannot be added');
select is(
  tests.rows_affected($$ delete from public.entity_members
                         where entity_id = 'e0000000-0000-4000-8000-00000000000a'
                           and user_id = 'a0000000-0000-4000-8000-00000000000f' $$),
  1, 'admin: can remove a member');
select tests.logout();

create function tests.investor_cannot_write(p_user uuid, p_label text)
returns setof text language plpgsql as $$
begin
  perform tests.login(p_user, 'aal2');
  return next throws_ok(
    format($q$ insert into public.investing_entities (org_id, type, legal_name, state, created_by)
               values ('00000000-0000-4000-8000-000000000001', 'llc', 'Mine LLC', 'AL', %L) $q$, p_user),
    '42501', null, p_label || ': cannot create entities');
  return next is(
    tests.rows_affected($q$ update public.investing_entities set legal_name = 'Hijacked' $q$),
    0, p_label || ': cannot rename entities');
  return next throws_ok(
    format($q$ insert into public.entity_members (org_id, entity_id, user_id, role)
               values ('00000000-0000-4000-8000-000000000001', 'e0000000-0000-4000-8000-00000000000a', %L, 'owner') $q$, p_user),
    '42501', null, p_label || ': cannot add members (owners only ask; an admin approves)');
  return next is(
    tests.rows_affected($q$ update public.entity_members set role = 'owner' where user_id = auth.uid() $q$),
    0, p_label || ': cannot change their own entity role');
  return next is(
    tests.rows_affected($q$ delete from public.entity_members $q$),
    0, p_label || ': cannot remove members');
  perform tests.logout();
end $$;
grant execute on function tests.investor_cannot_write(uuid, text) to authenticated;

select tests.investor_cannot_write('a0000000-0000-4000-8000-00000000000b', 'agent');
select tests.investor_cannot_write('a0000000-0000-4000-8000-00000000000c', 'crew');
select tests.investor_cannot_write('a0000000-0000-4000-8000-00000000000d', 'owner');
select tests.investor_cannot_write('a0000000-0000-4000-8000-00000000000e', 'co-owner');
select tests.investor_cannot_write('a0000000-0000-4000-8000-00000000000f', 'viewer');
select tests.investor_cannot_write('a0000000-0000-4000-8000-000000000010', 'other-org admin');

-------------------------------------------------------------------------------
-- Anonymous and aal1
-------------------------------------------------------------------------------
select tests.login_anon();
select throws_ok('select 1 from public.investing_entities', '42501', null, 'anonymous: cannot read entities');
select throws_ok('select 1 from public.entity_members', '42501', null, 'anonymous: cannot read members');
select tests.logout();

select tests.login('a0000000-0000-4000-8000-00000000000a', 'aal1');
select is((select count(*)::int from public.investing_entities), 0, 'aal1 admin: reads zero entities');
select is((select count(*)::int from public.entity_members), 0, 'aal1 admin: reads zero members');
select throws_ok(
  $$ insert into public.investing_entities (org_id, type, legal_name, state, created_by)
     values ('00000000-0000-4000-8000-000000000001', 'llc', 'aal1 LLC', 'AL', 'a0000000-0000-4000-8000-00000000000a') $$,
  '42501', null, 'aal1 admin: cannot create entities');
select tests.logout();
select tests.login('a0000000-0000-4000-8000-00000000000d', 'aal1');
select is((select count(*)::int from public.investing_entities), 0, 'aal1 owner: reads zero entities');
select tests.logout();

select * from finish();
rollback;
