-- Persona setup below is copied verbatim across the RLS test files (see CLAUDE.md).
begin;
create extension if not exists pgtap with schema extensions;

select plan(24);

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

-- RLS tests for public.audit_log: insert by the server only, admins read, append-only.
insert into public.audit_log (org_id, actor_id, action, entity, entity_id, ip, user_agent, aal, before, after) values
  ('00000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-00000000000a', 'user.deactivate', 'profile',
   'a0000000-0000-4000-8000-000000000012', '203.0.113.7', 'test', 'aal2', '{"deactivated_at":null}', '{"deactivated_at":"now"}'),
  ('00000000-0000-4000-8000-000000000002', 'a0000000-0000-4000-8000-000000000010', 'user.sign_in', 'profile',
   'a0000000-0000-4000-8000-000000000010', '203.0.113.8', 'test', 'aal2', null, null);

select tests.login('a0000000-0000-4000-8000-00000000000a', 'aal2');
select results_eq($$ select action from public.audit_log where actor_id::text like 'a0000000-%' $$, $$ values ('user.deactivate') $$,
  'admin: reads their organization''s audit log only');
select throws_ok(
  $$ insert into public.audit_log (org_id, actor_id, action) values
     ('00000000-0000-4000-8000-000000000001', auth.uid(), 'forged.entry') $$,
  '42501', null, 'admin: cannot insert from the client (server helper only)');
select throws_ok($$ update public.audit_log set action = 'tampered' $$, '42501', null,
  'admin: cannot update audit entries');
select throws_ok($$ delete from public.audit_log $$, '42501', null,
  'admin: cannot delete audit entries');
select tests.logout();

create function tests.audit_hidden(p_user uuid, p_label text)
returns setof text language plpgsql as $$
begin
  perform tests.login(p_user, 'aal2');
  return next is((select count(*)::int from public.audit_log), 0, p_label || ': reads no audit entries');
  return next throws_ok(
    format($q$ insert into public.audit_log (org_id, actor_id, action)
               values ('00000000-0000-4000-8000-000000000001', %L, 'forged.entry') $q$, p_user),
    '42501', null, p_label || ': cannot insert audit entries');
  perform tests.logout();
end $$;
grant execute on function tests.audit_hidden(uuid, text) to authenticated;
select tests.audit_hidden('a0000000-0000-4000-8000-00000000000b', 'agent');
select tests.audit_hidden('a0000000-0000-4000-8000-00000000000c', 'crew');
select tests.audit_hidden('a0000000-0000-4000-8000-00000000000d', 'owner');
select tests.audit_hidden('a0000000-0000-4000-8000-00000000000e', 'co-owner');
select tests.audit_hidden('a0000000-0000-4000-8000-00000000000f', 'viewer');
select tests.audit_hidden('a0000000-0000-4000-8000-000000000012', 'deactivated user');

select tests.login('a0000000-0000-4000-8000-000000000010', 'aal2');
select results_eq('select action from public.audit_log', $$ values ('user.sign_in') $$,
  'other-org admin: reads only their own organization''s log');
select tests.logout();

-- The server (service role) can insert, but nobody can change history.
select tests.login_service_role();
select lives_ok(
  $$ insert into public.audit_log (org_id, actor_id, action) values
     ('00000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-00000000000a', 'user.invite') $$,
  'service role: can insert audit entries');
select throws_ok($$ update public.audit_log set action = 'tampered' $$, '42501', null,
  'service role: cannot update audit entries');
select throws_ok($$ delete from public.audit_log $$, '42501', null,
  'service role: cannot delete audit entries');
select tests.logout();

select throws_ok($$ update public.audit_log set action = 'tampered' $$, '42501', 'audit_log is append-only',
  'even the table owner cannot update audit entries');
select throws_ok($$ delete from public.audit_log $$, '42501', 'audit_log is append-only',
  'even the table owner cannot delete audit entries');

select tests.login_anon();
select throws_ok('select 1 from public.audit_log', '42501', null, 'anonymous: cannot read the audit log');
select tests.logout();

select tests.login('a0000000-0000-4000-8000-00000000000a', 'aal1');
select is((select count(*)::int from public.audit_log), 0, 'aal1 admin: reads zero audit entries');
select tests.logout();

select * from finish();
rollback;
