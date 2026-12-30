-- Runs once, when the database is first created (mounted by compose.yaml).
-- The Supabase image creates these service roles without a password. The auth
-- and REST containers sign in as them, so give both the one from .env.
\set pgpass `echo "$POSTGRES_PASSWORD"`

alter user authenticator with password :'pgpass';
alter user supabase_auth_admin with password :'pgpass';
