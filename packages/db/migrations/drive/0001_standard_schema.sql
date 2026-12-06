  -- Drive database: the standard schema (design 6.1, 6.3). Item R1-02.
  -- R1-14 and later items add the other form columns with new migration files.

  -- The record of each column that one drive added (addDriveColumn). Read only for prb_app.
  create table drive_column (
    column_name text        not null,
    data_type   text        not null,
    added_by    text        not null default session_user,
    added_at    timestamptz not null default now(),
    constraint drive_column_pkey primary key (column_name),
    constraint drive_column_name_check check (column_name ~ '^x_[a-z][a-z0-9_]{0,60}$'),
    constraint drive_column_type_check
      check (data_type in ('integer', 'numeric', 'text', 'date', 'boolean'))
  );
  grant select on drive_column to prb_app;

  -- Each table and sequence that comes after this line: data changes only for prb_app.
  alter default privileges for role prb_owner in schema public
    grant select, insert, update, delete on tables to prb_app;
  alter default privileges for role prb_owner in schema public
    grant usage, select on sequences to prb_app;

  -- Typed columns: each field of a filter, a join, the merit list, the selection, an admit card
  -- or a report. extra_fields: fields of this drive for display or print only.
  create table application (
    id                 bigint        generated always as identity,
    application_no     text          not null,
    name               text          not null,
    dob                date,
    gender             text,
    caste              text,
    is_ex_serviceman   boolean       not null default false,
    is_civic_volunteer boolean       not null default false,
    is_home_guard      boolean       not null default false,
    is_msp             boolean       not null default false,
    is_sports          boolean       not null default false,
    domicile_state     text,
    post               text,
    post_preferences   text[],
    education_level    text,
    fee                numeric(10,2),
    payment_state      text,
    extra_fields       jsonb         not null default '{}'::jsonb,
    constraint application_pkey primary key (id),
    constraint application_application_no_key unique (application_no),
    constraint application_extra_fields_check check (jsonb_typeof(extra_fields) = 'object')
  );
  