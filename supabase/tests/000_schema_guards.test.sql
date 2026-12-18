-- Schema-wide guards. These run against EVERY table in the public schema,
-- so a future migration that forgets a rule fails CI here.
begin;
create extension if not exists pgtap with schema extensions;

select plan(11);

-- 1. RLS is enabled on every public table.
select is_empty(
  $$ select c.relname::text
     from pg_class c join pg_namespace n on n.oid = c.relnamespace
     where n.nspname = 'public' and c.relkind in ('r', 'p') and not c.relrowsecurity $$,
  'every public table has row level security enabled'
);

-- 2. Every public table has a RESTRICTIVE policy that requires aal2 for all commands.
select is_empty(
  $$ select c.relname::text
     from pg_class c join pg_namespace n on n.oid = c.relnamespace
     where n.nspname = 'public' and c.relkind in ('r', 'p')
       and not exists (
         select 1 from pg_policies p
         where p.schemaname = 'public' and p.tablename = c.relname
           and p.permissive = 'RESTRICTIVE'
           and p.cmd = 'ALL'
           and 'authenticated' = any (p.roles)
           and p.qual like '%aal2%'
           and p.with_check like '%aal2%'
       ) $$,
  'every public table has a restrictive aal2 policy covering all commands'
);

-- 3. Every public table carries org_id (organizations.id is the org id itself).
select is_empty(
  $$ select c.relname::text
     from pg_class c join pg_namespace n on n.oid = c.relnamespace
     where n.nspname = 'public' and c.relkind in ('r', 'p')
       and c.relname <> 'organizations'
       and not exists (
         select 1 from information_schema.columns col
         where col.table_schema = 'public' and col.table_name = c.relname
           and col.column_name = 'org_id' and col.is_nullable = 'NO'
       ) $$,
  'every public table has a NOT NULL org_id column'
);

-- 4. anon holds no table privileges in public.
select is_empty(
  $$ select table_name::text || ':' || privilege_type
     from information_schema.role_table_grants
     where table_schema = 'public' and grantee = 'anon' $$,
  'anon has no privileges on any public table'
);

-- 5. No permissive policy is granted to anon or public.
select is_empty(
  $$ select tablename::text || ':' || policyname
     from pg_policies
     where schemaname = 'public' and permissive = 'PERMISSIVE'
       and (roles && array['anon', 'public']::name[]) $$,
  'no permissive policy targets anon or public'
);

-- 6. Storage is gated by two-factor too.
select is_empty(
  $$ select t from unnest(array['objects', 'buckets']) as t
     where not exists (
       select 1 from pg_policies p
       where p.schemaname = 'storage' and p.tablename = t
         and p.permissive = 'RESTRICTIVE' and p.cmd = 'ALL'
         and 'authenticated' = any (p.roles)
         and p.qual like '%aal2%' and p.with_check like '%aal2%'
     ) $$,
  'storage.objects and storage.buckets have a restrictive aal2 policy');

-- 7. No policy reads user-editable metadata (roles live in profiles / app_metadata only).
select is_empty(
  $$ select schemaname || '.' || tablename || ':' || policyname
     from pg_policies
     where coalesce(qual, '') || coalesce(with_check, '') ~* 'user_meta' $$,
  'no RLS policy refers to user_metadata');

-- 8. No function in our schemas reads user-editable metadata either.
select is_empty(
  $$ select n.nspname || '.' || p.proname
     from pg_proc p join pg_namespace n on n.oid = p.pronamespace
     where n.nspname in ('public', 'private') and p.prosrc ~* 'user_meta' $$,
  'no public or private function refers to user_metadata');

-- 9. Every SECURITY DEFINER function in our schemas pins its search_path.
select is_empty(
  $$ select n.nspname || '.' || p.proname
     from pg_proc p join pg_namespace n on n.oid = p.pronamespace
     where n.nspname in ('public', 'private') and p.prosecdef
       and not exists (select 1 from unnest(coalesce(p.proconfig, '{}')) c where c like 'search_path=%') $$,
  'every security definer function sets search_path');

-- 10. anon cannot execute any function in public.
select is_empty(
  $$ select p.proname::text
     from pg_proc p join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'public' and has_function_privilege('anon', p.oid, 'execute') $$,
  'anon cannot execute any public function');

-- 11. Every public view runs with the caller's rights, so RLS of the underlying tables
--     applies (a security-definer view would bypass it; Security Advisor flags those).
select is_empty(
  $$ select c.relname::text
     from pg_class c join pg_namespace n on n.oid = c.relnamespace
     where n.nspname = 'public' and c.relkind in ('v', 'm')
       and not coalesce(c.reloptions, '{}') && array['security_invoker=true', 'security_invoker=on', 'security_invoker=1'] $$,
  'every public view is security_invoker');

select * from finish();
rollback;
