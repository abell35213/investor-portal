-- GoTrue's admin createUser inserts the auth.users row first and writes app_metadata in a
-- second UPDATE, so the insert trigger from 20261217180000_profiles.sql never saw org_id and
-- role and refused every invited user. This migration:
--   * makes the insert trigger create no profile when app_metadata has no org_id/role
--     (such an auth user has no profile, so every RLS helper denies it: zero access);
--   * creates the profile when org_id and role first appear in app_metadata (an UPDATE),
--     exactly once. After the profile exists, app_metadata never changes it: roles are
--     changed on profiles by trusted server code only.
-- Still only app_metadata is read; the user-editable metadata is ignored.

create or replace function private.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org_id uuid;
  v_role public.org_role;
  v_full_name text;
begin
  if new.raw_app_meta_data ->> 'org_id' is null or new.raw_app_meta_data ->> 'role' is null then
    return new; -- not provisioned yet: no profile, no access
  end if;

  begin
    v_org_id := (new.raw_app_meta_data ->> 'org_id')::uuid;
    v_role := (new.raw_app_meta_data ->> 'role')::public.org_role;
  exception when invalid_text_representation then
    raise exception 'user % has an invalid org_id or role in app_metadata', new.id
      using errcode = '22023';
  end;

  v_full_name := coalesce(nullif(btrim(new.raw_app_meta_data ->> 'full_name'), ''), split_part(new.email, '@', 1));

  insert into public.profiles (id, org_id, full_name, email, phone, role)
  values (
    new.id,
    v_org_id,
    v_full_name,
    lower(new.email),
    nullif(btrim(new.raw_app_meta_data ->> 'phone'), ''),
    v_role
  )
  on conflict (id) do nothing; -- an existing profile is never changed from app_metadata
  return new;
end;
$$;
revoke all on function private.handle_new_user() from public, anon, authenticated;

create trigger on_auth_user_app_metadata_set
  after update of raw_app_meta_data on auth.users
  for each row
  when (old.raw_app_meta_data is distinct from new.raw_app_meta_data)
  execute function private.handle_new_user();
