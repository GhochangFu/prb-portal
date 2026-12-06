-- Central database: platform tables (design 6.1). Item R1-02.
-- The drive list. It holds where each drive database is. It holds no user name and no
-- password (design 16): the logins come from the settings.
create table drive_database (
  drive_code     text        not null,
  host           text        not null,
  port           integer     not null,
  database_name  text        not null,
  state          text        not null,
  schema_version text,
  created_at     timestamptz not null default now(),
  constraint drive_database_pkey primary key (drive_code),
  constraint drive_database_code_check check (drive_code ~ '^[a-z][a-z0-9_]{0,52}$'),
  constraint drive_database_name_check check (database_name = 'prb_drive_' || drive_code),
  constraint drive_database_host_check check (host ~ '^[A-Za-z0-9._:-]{1,253}$'),
  constraint drive_database_port_check check (port between 1 and 65535),
  constraint drive_database_state_check check (state in ('creating', 'ready', 'failed'))
);

-- The application login reads the drive list. Only the migration login changes it.
grant select on drive_database to prb_app;

-- Each table and sequence that a later migration makes: data changes only for prb_app.
alter default privileges for role prb_owner in schema public
  grant select, insert, update, delete on tables to prb_app;
alter default privileges for role prb_owner in schema public
  grant usage, select on sequences to prb_app;
