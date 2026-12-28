-- Private evidence bucket. There are no anon/authenticated policies on storage.objects for it, so only
-- the server (service role) can read or write; the app streams files after checking can_read_order().
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('evidence', 'evidence', false, 5242880, array['image/jpeg','image/png','image/webp'])
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;
