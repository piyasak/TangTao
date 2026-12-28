-- LOCAL ONLY. Recreates the small part of Supabase that the migrations rely on
-- (roles, auth.uid(), storage tables). Never run this on a Supabase project.
-- Roles belong to the whole server, so parallel test databases can race to create them.
do $$
declare r text;
begin
  foreach r in array array['anon nologin','authenticated nologin','service_role nologin bypassrls'] loop
    begin execute 'create role ' || r;
    exception when duplicate_object or unique_violation then null; end;
  end loop;
end $$;
create schema if not exists extensions;
create schema if not exists auth;
create or replace function auth.uid() returns uuid language sql stable as $$
  select nullif(nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub', '')::uuid
$$;
grant usage on schema auth, public, extensions to anon, authenticated, service_role;
create schema if not exists storage;
create table if not exists storage.buckets (id text primary key, name text not null, public boolean not null default false,
  file_size_limit bigint, allowed_mime_types text[]);
create table if not exists storage.objects (id uuid primary key default gen_random_uuid(), bucket_id text references storage.buckets(id), name text);
alter table storage.objects enable row level security;
