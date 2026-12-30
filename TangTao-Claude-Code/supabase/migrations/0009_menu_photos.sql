-- One photo for each menu item. Files stay private in storage; the app serves a photo to whoever may see its item.
create table public.menu_photos (
  id uuid primary key default gen_random_uuid(), branch_id uuid not null references public.branches(id), uploaded_by uuid not null references public.profiles(id),
  object_path text not null unique, size_bytes int not null check (size_bytes > 0),
  ai text check (ai in ('made', 'improved')), created_at timestamptz not null
);
create index on public.menu_photos(branch_id, created_at);
alter table public.menus add column photo_id uuid references public.menu_photos(id);
create index on public.menus(photo_id);
alter table public.menu_photos enable row level security;
revoke all on public.menu_photos from anon, authenticated;
grant all on public.menu_photos to service_role;
grant select on public.menu_photos to anon, authenticated;
-- A visible item makes its photo visible; the store also sees photos it has not used yet.
create policy p on public.menu_photos for select to anon, authenticated using (app.in_branch(branch_id) or app.is_founder() or exists (select 1 from public.menus m where m.photo_id = menu_photos.id));
-- Which store spent the AI budget, so one store cannot use it all.
alter table public.ai_usage add column branch_id uuid references public.branches(id), add column purpose text not null default 'chat' check (purpose in ('chat', 'menu_text', 'menu_photo'));
create index on public.ai_usage(branch_id, business_date) where branch_id is not null;
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types) values ('menu-photos', 'menu-photos', false, 2097152, array['image/webp'])
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;
