-- STEP 1. Copy this whole file into Supabase > SQL Editor > New query, then press Run. Run it once only,
-- in a new Supabase project. It creates the tables, the private file storage and the access rules.

-- LgmcDataPatient schema. Every read is limited to approved staff by row security;
-- every write goes through a function that checks staff and records history.
create schema if not exists extensions;
create extension if not exists pg_trgm with schema extensions;
create schema if not exists private;
revoke all on schema private from public;

create table private.app_config (
  only_row boolean primary key default true check (only_row),
  firebase_project_id text not null
);

create table public.staff (
  uid text primary key,                -- Firebase user ID
  email text not null,
  full_name text not null,
  active boolean not null default true,
  created_at timestamptz not null default now()
);

create function private.norm(t text) returns text
language sql immutable parallel safe set search_path = '' as $$
  select btrim(regexp_replace(
    translate(lower(coalesce(t, '')), 'áàâäãåéèêëíìîïóòôöõúùûüñçÁÀÂÄÃÅÉÈÊËÍÌÎÏÓÒÔÖÕÚÙÛÜÑÇ',
                                      'aaaaaaeeeeiiiiooooouuuuncaaaaaaeeeeiiiiooooouuuunc'),
    '[^a-z0-9]+', ' ', 'g'))
$$;

-- The active staff member making this request, or null.
create function private.staff_name() returns text
language sql stable security definer set search_path = '' as $$
  select s.full_name from public.staff s, private.app_config c
  where s.active
    and s.uid = auth.jwt() ->> 'sub'
    and auth.jwt() ->> 'iss' = 'https://securetoken.google.com/' || c.firebase_project_id
    and auth.jwt() ->> 'aud' = c.firebase_project_id
$$;
create function private.is_staff() returns boolean
language sql stable set search_path = '' as $$ select private.staff_name() is not null $$;

create function private.require_staff() returns text
language plpgsql stable set search_path = '' as $$
declare n text := private.staff_name();
begin
  if n is null then raise exception 'Not approved staff' using errcode = '42501'; end if;
  return n;
end $$;

create table public.patients (
  id uuid primary key default gen_random_uuid(),
  patient_no bigint generated always as identity unique,
  first_name text not null check (btrim(first_name) <> '' and length(first_name) <= 100),
  middle_name text not null default '' check (length(middle_name) <= 100),
  last_name text not null check (btrim(last_name) <> '' and length(last_name) <= 100),
  suffix text not null default '' check (length(suffix) <= 20),
  birth_date date check (birth_date >= '1880-01-01'),
  sex text not null default '' check (sex in ('', 'Female', 'Male')),
  phone text not null default '' check (length(phone) <= 40),
  address text not null default '' check (length(address) <= 500),
  match_key text generated always as (private.norm(first_name || ' ' || last_name)) stored,
  search_key text generated always as
    (private.norm(first_name || ' ' || middle_name || ' ' || last_name || ' ' || suffix)) stored,
  merged_into uuid references public.patients (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (merged_into <> id)
);
create index patients_search_idx on public.patients using gin (search_key extensions.gin_trgm_ops);
create index patients_match_idx on public.patients (match_key);
create index patients_merged_idx on public.patients (merged_into);
create index patients_updated_idx on public.patients (updated_at desc);

create table public.patient_files (
  id uuid primary key default gen_random_uuid(),
  patient_id uuid not null references public.patients (id),
  storage_path text not null unique,
  file_name text not null check (length(file_name) between 1 and 255),
  mime_type text not null,
  size_bytes bigint not null check (size_bytes > 0),
  category text not null check (category in ('ID', 'Scan', 'Lab result', 'Other')),
  uploaded_by text not null,
  uploaded_at timestamptz not null default now()
);
create index patient_files_patient_idx on public.patient_files (patient_id);

create table public.history (
  id bigint generated always as identity primary key,
  at timestamptz not null default now(),
  staff_uid text not null,
  staff_name text not null,
  patient_id uuid not null references public.patients (id),
  action text not null,
  detail jsonb not null default '{}'
);
create index history_patient_idx on public.history (patient_id, at desc);

alter table private.app_config enable row level security;
alter table public.staff enable row level security;
alter table public.patients enable row level security;
alter table public.patient_files enable row level security;
alter table public.history enable row level security;

revoke all on public.staff, public.patients, public.patient_files, public.history from anon, authenticated;
grant usage on schema public, private, extensions to anon, authenticated;
grant select on public.patients, public.patient_files, public.history to anon, authenticated;

-- Firebase tokens carry no role claim, so signed-in staff arrive as "anon". is_staff() is the real check.
create policy "staff read" on public.patients for select to anon, authenticated using ((select private.is_staff()));
create policy "staff read" on public.patient_files for select to anon, authenticated using ((select private.is_staff()));
create policy "staff read" on public.history for select to anon, authenticated using ((select private.is_staff()));

create function private.log(p_patient uuid, p_action text, p_detail jsonb) returns void
language sql security definer set search_path = '' as $$
  insert into public.history (staff_uid, staff_name, patient_id, action, detail)
  values (auth.jwt() ->> 'sub', private.require_staff(), p_patient, p_action, p_detail)
$$;

create function public.my_name() returns text
language sql stable set search_path = '' as $$ select private.staff_name() $$;

create function public.search_patients(q text default '', lim int default 50, off int default 0)
returns table (id uuid, patient_no bigint, first_name text, middle_name text, last_name text, suffix text,
               birth_date date, sex text, file_count bigint)
language sql stable set search_path = '' as $$
  with i as (
    select private.norm(q) as k, btrim(coalesce(q, '')) as raw,
           regexp_replace(coalesce(q, ''), '\D', '', 'g') as digits
  ), hit as (
    select p.* from public.patients p, i
    where i.raw = ''
      or (i.k <> '' and not exists (
            select 1 from unnest(string_to_array(i.k, ' ')) t where p.search_key not like '%' || t || '%'))
      or (length(i.k) >= 4 and extensions.word_similarity(i.k, p.search_key) > 0.6)
      or (i.raw ~* '^(LP-?)?\d{1,12}$' and p.patient_no::text = ltrim(i.digits, '0'))
      or (i.raw ~ '^\d{4}-\d{2}-\d{2}$' and p.birth_date::text = i.raw)
      or (length(i.digits) >= 7 and i.raw ~ '^[\d\s()+-]+$'
          and regexp_replace(p.phone, '\D', '', 'g') like '%' || i.digits || '%')
  ), live as (  -- an old number of a merged record leads to the record that was kept
    select distinct coalesce(h.merged_into, h.id) as id from hit h
  )
  select p.id, p.patient_no, p.first_name, p.middle_name, p.last_name, p.suffix, p.birth_date, p.sex,
         (select count(*) from public.patient_files f where f.patient_id = p.id)
  from public.patients p join live on live.id = p.id cross join i
  order by case when i.raw = '' then p.updated_at end desc nulls last, p.last_name, p.first_name, p.id
  limit least(greatest(lim, 1), 200) offset greatest(off, 0)
$$;

create function public.find_similar(p_first text, p_last text, p_birth date default null, p_exclude uuid default null)
returns table (id uuid, patient_no bigint, first_name text, middle_name text, last_name text, suffix text,
               birth_date date, sex text, file_count bigint, exact boolean)
language sql stable set search_path = '' as $$
  with i as (select private.norm(coalesce(p_first, '') || ' ' || coalesce(p_last, '')) as k),
  s as (
    select p.*, i.k,
      greatest(extensions.similarity(i.k, p.match_key), extensions.word_similarity(i.k, p.match_key) * 0.9) as score
    from public.patients p, i
    where length(i.k) >= 3 and p.merged_into is null and p.id is distinct from p_exclude
  )
  select s.id, s.patient_no, s.first_name, s.middle_name, s.last_name, s.suffix, s.birth_date, s.sex,
         (select count(*) from public.patient_files f where f.patient_id = s.id),
         s.match_key = s.k and (s.birth_date is null or p_birth is null or s.birth_date = p_birth)
  from s where s.score > case when s.birth_date = p_birth then 0.35 else 0.5 end
  order by 10 desc, (s.birth_date = p_birth) desc nulls last, s.score desc, s.id limit 6
$$;

create function public.create_patient(p jsonb, allow_duplicate boolean default false) returns uuid
language plpgsql security definer set search_path = '' as $$
declare new_id uuid; b date := nullif(p ->> 'birth_date', '')::date; k text;
begin
  perform private.require_staff();
  if b > current_date + 1 then raise exception 'Birth date is in the future' using errcode = '22023'; end if;
  k := private.norm(coalesce(p ->> 'first_name', '') || ' ' || coalesce(p ->> 'last_name', ''));
  -- Two staff adding the same name at once: the second waits, then sees the first.
  perform pg_advisory_xact_lock(hashtextextended(k, 0));
  if not allow_duplicate and exists (
    select 1 from public.patients x where x.merged_into is null and x.match_key = k
      and (x.birth_date is null or b is null or x.birth_date = b)
  ) then raise exception 'DUPLICATE_PATIENT' using errcode = 'P0001'; end if;
  insert into public.patients (first_name, middle_name, last_name, suffix, birth_date, sex, phone, address)
  values (btrim(p ->> 'first_name'), btrim(coalesce(p ->> 'middle_name', '')), btrim(p ->> 'last_name'),
          btrim(coalesce(p ->> 'suffix', '')), b, coalesce(p ->> 'sex', ''),
          btrim(coalesce(p ->> 'phone', '')), btrim(coalesce(p ->> 'address', '')))
  returning id into new_id;
  perform private.log(new_id, 'created', jsonb_build_object('despite_match', allow_duplicate));
  return new_id;
end $$;

create function public.update_patient(p_id uuid, p jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare old public.patients; b date := nullif(p ->> 'birth_date', '')::date; new_row public.patients; changed jsonb;
begin
  perform private.require_staff();
  if b > current_date + 1 then raise exception 'Birth date is in the future' using errcode = '22023'; end if;
  select * into old from public.patients where id = p_id and merged_into is null for update;
  if not found then raise exception 'Patient record is no longer active' using errcode = 'P0002'; end if;
  update public.patients set
    first_name = btrim(p ->> 'first_name'), middle_name = btrim(coalesce(p ->> 'middle_name', '')),
    last_name = btrim(p ->> 'last_name'), suffix = btrim(coalesce(p ->> 'suffix', '')), birth_date = b,
    sex = coalesce(p ->> 'sex', ''), phone = btrim(coalesce(p ->> 'phone', '')),
    address = btrim(coalesce(p ->> 'address', '')), updated_at = now()
  where id = p_id returning * into new_row;
  select jsonb_object_agg(o.key, jsonb_build_array(o.value, n.value)) into changed
  from jsonb_each(to_jsonb(old)) o join jsonb_each(to_jsonb(new_row)) n using (key)
  where o.value is distinct from n.value and o.key not in ('updated_at', 'match_key', 'search_key');
  if changed is not null then perform private.log(p_id, 'edited', changed); end if;
end $$;

create function public.add_file(p_patient uuid, p_path text, p_name text, p_mime text, p_size bigint, p_category text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare who text := private.require_staff(); target uuid; new_id uuid;
begin
  select id into target from public.patients where id = p_patient and merged_into is null for share;
  if not found then raise exception 'Patient record is no longer active' using errcode = 'P0002'; end if;
  if not exists (select 1 from storage.objects where bucket_id = 'patient-files' and name = p_path)
    then raise exception 'File was not uploaded' using errcode = 'P0002'; end if;
  insert into public.patient_files (patient_id, storage_path, file_name, mime_type, size_bytes, category, uploaded_by)
  values (target, p_path, p_name, p_mime, p_size, p_category, who) returning id into new_id;
  update public.patients set updated_at = now() where id = target;
  perform private.log(target, 'uploaded', jsonb_build_object('file', p_name, 'category', p_category));
  return new_id;
end $$;

-- Called after the stored file itself has been removed.
create function public.delete_file(p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare f public.patient_files;
begin
  perform private.require_staff();
  select * into f from public.patient_files where id = p_id for update;
  if not found then return; end if;
  if exists (select 1 from storage.objects where bucket_id = 'patient-files' and name = f.storage_path)
    then raise exception 'The stored file still exists' using errcode = '55000'; end if;
  delete from public.patient_files where id = p_id;
  perform private.log(f.patient_id, 'deleted', jsonb_build_object('file', f.file_name, 'category', f.category));
end $$;

create function public.merge_patients(p_keep uuid, p_remove uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare k public.patients; r public.patients; moved jsonb;
begin
  perform private.require_staff();
  if p_keep = p_remove then raise exception 'Choose two different records' using errcode = '22023'; end if;
  perform 1 from public.patients where id in (p_keep, p_remove) order by id for update;
  select * into k from public.patients where id = p_keep and merged_into is null;
  if not found then raise exception 'Patient record is no longer active' using errcode = 'P0002'; end if;
  select * into r from public.patients where id = p_remove and merged_into is null;
  if not found then raise exception 'Patient record is no longer active' using errcode = 'P0002'; end if;
  select coalesce(jsonb_agg(id), '[]') into moved from public.patient_files where patient_id = p_remove;
  update public.patient_files set patient_id = p_keep where patient_id = p_remove;
  update public.patients set merged_into = p_keep where merged_into = p_remove;
  update public.patients set merged_into = p_keep, updated_at = now() where id = p_remove;
  update public.patients set
    middle_name = coalesce(nullif(k.middle_name, ''), r.middle_name),
    suffix = coalesce(nullif(k.suffix, ''), r.suffix), birth_date = coalesce(k.birth_date, r.birth_date),
    sex = coalesce(nullif(k.sex, ''), r.sex), phone = coalesce(nullif(k.phone, ''), r.phone),
    address = coalesce(nullif(k.address, ''), r.address), updated_at = now()
  where id = p_keep;
  perform private.log(p_keep, 'merged', jsonb_build_object('from_no', r.patient_no, 'from_id', r.id,
    'files', moved, 'kept_before', to_jsonb(k)));
end $$;

create function public.patient_history(p_id uuid)
returns table (at timestamptz, staff_name text, action text, detail jsonb, patient_no bigint)
language sql stable set search_path = '' as $$
  select h.at, h.staff_name, h.action, h.detail, p.patient_no
  from public.history h join public.patients p on p.id = h.patient_id
  where p.id = p_id or p.merged_into = p_id order by h.at desc, h.id desc limit 200
$$;

revoke execute on all functions in schema private from public;
grant execute on function private.norm(text), private.staff_name(), private.is_staff() to anon, authenticated;
revoke execute on all functions in schema public from public;
grant execute on function public.my_name(), public.search_patients(text, int, int),
  public.find_similar(text, text, date, uuid), public.create_patient(jsonb, boolean),
  public.update_patient(uuid, jsonb), public.add_file(uuid, text, text, text, bigint, text),
  public.delete_file(uuid), public.merge_patients(uuid, uuid), public.patient_history(uuid)
  to anon, authenticated;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('patient-files', 'patient-files', false, 26214400,
        array['application/pdf', 'image/jpeg', 'image/png', 'image/webp', 'image/gif', 'image/heic', 'image/heif']);
create policy "staff read files" on storage.objects for select to anon, authenticated
  using (bucket_id = 'patient-files' and (select private.is_staff()));
create policy "staff upload files" on storage.objects for insert to anon, authenticated
  with check (bucket_id = 'patient-files' and (select private.is_staff()));
create policy "staff delete files" on storage.objects for delete to anon, authenticated
  using (bucket_id = 'patient-files' and (select private.is_staff()));
