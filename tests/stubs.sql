-- Minimal stand-ins for the parts of Supabase that the migration relies on.
create role anon nologin; create role authenticated nologin;
create role authenticator login noinherit; grant anon, authenticated to authenticator;
create schema auth; create schema storage;
grant usage on schema auth, storage to anon, authenticated;
create function auth.jwt() returns jsonb language sql stable as
  $$ select coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb $$;
create table storage.buckets (id text primary key, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]);
create table storage.objects (id uuid primary key default gen_random_uuid(), bucket_id text, name text, unique (bucket_id, name));
alter table storage.objects enable row level security;
grant select, insert, delete on storage.objects to anon, authenticated;
