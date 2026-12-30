-- The app's own database login. It reads, adds and updates rows, and cannot delete rows, change tables or
-- switch off the append-only triggers. The server checks permissions itself, so it bypasses row security, and
-- it can step down to authenticated or anon. Login and password are set for each project, never in this file.
do $$ begin
  create role tangtao_app nologin bypassrls noinherit;
exception when duplicate_object or unique_violation then null; end $$; -- roles are shared by a server's databases
grant usage on schema public, app, extensions to tangtao_app;
grant select, insert, update on all tables in schema public to tangtao_app;
grant usage, select on all sequences in schema public to tangtao_app;
grant execute on all functions in schema app to tangtao_app;
alter default privileges in schema public grant select, insert, update on tables to tangtao_app;
alter default privileges in schema public grant usage, select on sequences to tangtao_app;
alter default privileges in schema app grant execute on functions to tangtao_app;
grant anon, authenticated to tangtao_app with inherit false, set true;
