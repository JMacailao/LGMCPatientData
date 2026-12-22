-- STEP 2. The first person to log in becomes the admin; the admin approves everyone else on the website.
-- Replace YOUR-FIREBASE-PROJECT-ID below, then run this whole file in Supabase > SQL Editor,
-- after 1-create-tables.sql. It is safe to run again.
do $$
declare project text := 'YOUR-FIREBASE-PROJECT-ID';
begin
  if project like 'YOUR-%' then raise exception 'Put your Firebase project ID in this file first, then run it again'; end if;
  insert into private.app_config (firebase_project_id) values (project)
  on conflict (only_row) do update set firebase_project_id = excluded.firebase_project_id;
end $$;

alter table public.staff
  add column if not exists role text not null default 'staff' check (role in ('staff', 'admin')),
  add column if not exists pending boolean not null default false,
  add column if not exists email_verified boolean not null default false,
  add column if not exists decided_by text not null default '',
  add column if not exists decided_at timestamptz;

-- The Firebase user ID of a login from our own Firebase project, or null.
create or replace function private.login_uid() returns text
language sql stable security definer set search_path = '' as $$
  select auth.jwt() ->> 'sub' from private.app_config c
  where auth.jwt() ->> 'iss' = 'https://securetoken.google.com/' || c.firebase_project_id
    and auth.jwt() ->> 'aud' = c.firebase_project_id
$$;

create or replace function private.require_admin() returns text
language plpgsql stable security definer set search_path = '' as $$
declare n text;
begin
  select full_name into n from public.staff where uid = private.login_uid() and active and role = 'admin';
  if n is null then raise exception 'Only an admin can do this' using errcode = '42501'; end if;
  return n;
end $$;

-- Called after every login. Email comes from the login itself, never from what was typed in the request.
create or replace function public.enter_system(p_name text default '') returns jsonb
language plpgsql security definer set search_path = '' as $$
declare me text := private.login_uid(); s public.staff; n text := btrim(coalesce(p_name, ''));
begin
  if me is null then raise exception 'Not logged in' using errcode = '42501'; end if;
  perform pg_advisory_xact_lock(hashtextextended('lgmc-staff', 0)); -- only one person can be first
  select * into s from public.staff where uid = me;
  if not found then
    if n = '' then return jsonb_build_object('status', 'need_name'); end if;
    insert into public.staff (uid, email, full_name, active, pending)
    values (me, coalesce(auth.jwt() ->> 'email', ''), left(n, 100), false, true) returning * into s;
  end if;
  update public.staff set email = coalesce(auth.jwt() ->> 'email', email),
    email_verified = coalesce((auth.jwt() ->> 'email_verified')::boolean, false)
  where uid = me returning * into s;
  -- No admin yet: the first login gets the role. If staff were approved earlier, only they can take it.
  if not exists (select 1 from public.staff where role = 'admin' and active)
     and (s.active or (s.pending and not exists (select 1 from public.staff where active))) then
    update public.staff set role = 'admin', active = true, pending = false, decided_by = 'First login', decided_at = now()
    where uid = me returning * into s;
  end if;
  return jsonb_build_object('name', s.full_name, 'role', s.role, 'email', s.email, 'email_verified', s.email_verified,
    'status', case when s.active then 'active' when s.pending then 'pending' else 'removed' end);
end $$;

create or replace function public.list_staff()
returns table (uid text, email text, full_name text, role text, status text, email_verified boolean,
               created_at timestamptz, decided_by text, decided_at timestamptz)
language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.require_admin();
  return query select s.uid, s.email, s.full_name, s.role,
    case when s.active then 'active' when s.pending then 'pending' else 'removed' end,
    s.email_verified, s.created_at, s.decided_by, s.decided_at
  from public.staff s order by s.full_name, s.uid;
end $$;

create or replace function public.set_staff(p_uid text, p_action text) returns void
language plpgsql security definer set search_path = '' as $$
declare who text;
begin
  perform pg_advisory_xact_lock(hashtextextended('lgmc-staff', 0));
  who := private.require_admin();
  -- Admins cannot change themselves, so there is always at least one admin.
  if p_uid = private.login_uid() then raise exception 'You cannot change your own access' using errcode = '22023'; end if;
  if p_action is null or p_action not in ('approve', 'remove', 'make_admin', 'make_staff')
    then raise exception 'Unknown action' using errcode = '22023'; end if;
  update public.staff set
    active = case p_action when 'approve' then true when 'remove' then false else active end,
    pending = case when p_action in ('approve', 'remove') then false else pending end,
    role = case p_action when 'make_admin' then 'admin' else 'staff' end,
    decided_by = who, decided_at = now()
  where uid = p_uid and (p_action in ('approve', 'remove') or active);
  if not found then raise exception 'This person no longer has access' using errcode = 'P0002'; end if;
end $$;

revoke execute on function private.login_uid(), private.require_admin(), public.enter_system(text),
  public.list_staff(), public.set_staff(text, text) from public;
grant execute on function public.enter_system(text), public.list_staff(), public.set_staff(text, text) to anon, authenticated;
notify pgrst, 'reload schema';
