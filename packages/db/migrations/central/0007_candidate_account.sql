-- R1-06: the candidate accounts (design 7, 16, 16.1). One row for each account. The mobile number
-- and the e-mail address are unique (owner answer Q5), and the e-mail address is stored in lower
-- case. The column password_hash holds only an Argon2id hash (PHC text); the audit trigger writes
-- a marker in place of its value (0006, the redaction list). No Aadhaar column (owner answer Q10:
-- R1-12). The runner adds the triggers audit_row (argument id), audit_truncate and
-- audit_delete_guard after this file.

-- The number part of the registration number WBPRB<yy>R<7 digits>. No cycle: a number is never
-- given twice.
create sequence candidate_registration_no_seq as bigint minvalue 1 maxvalue 9999999 no cycle;

create table candidate_account (
  id                  uuid        not null,
  registration_no     text        not null,
  name                text        not null,
  date_of_birth       date        not null,
  mobile              text        not null,
  email               text        not null,
  password_hash       text        not null,
  password_changed_at timestamptz not null,
  created_at          timestamptz not null,
  updated_at          timestamptz not null,
  constraint candidate_account_pkey primary key (id),
  constraint candidate_account_registration_no_key unique (registration_no),
  constraint candidate_account_mobile_key unique (mobile),
  constraint candidate_account_email_key unique (email),
  constraint candidate_account_registration_no_check
    check (registration_no ~ '^WBPRB[0-9]{2}R[0-9]{7}$'),
  constraint candidate_account_mobile_check check (mobile ~ '^[6-9][0-9]{9}$'),
  constraint candidate_account_email_check check (email = lower(email)),
  constraint candidate_account_password_hash_check check (password_hash like '$argon2id$%')
);

-- prb_app can read and add an account, and change only the columns that the store changes; it
-- cannot remove one. prb_read cannot read the password hash. Each right is explicit (0002: no
-- default rights).
revoke all on candidate_account from public, prb_app, prb_read;
grant select, insert on candidate_account to prb_app;
grant update (password_hash, password_changed_at, mobile, email, updated_at) on candidate_account
  to prb_app;
grant select (id, registration_no, name, date_of_birth, mobile, email, password_changed_at,
  created_at, updated_at) on candidate_account to prb_read;
revoke all on sequence candidate_registration_no_seq from public, prb_app, prb_read;
grant usage on sequence candidate_registration_no_seq to prb_app;

-- The recipient directory of apps/otp (owner answer Q2): the login prb_otp_dir can only ask if a
-- mobile number has an account. The function runs with the rights of its owner, with a fixed
-- search_path, and gives only true or false. The value is a parameter: no dynamic SQL.
create function candidate_has_mobile(p_mobile text) returns boolean
  language sql stable security definer set search_path = pg_catalog, pg_temp
as $$
  select exists (select 1 from public.candidate_account a where a.mobile = p_mobile)
$$;
revoke all on function candidate_has_mobile(text) from public;
grant execute on function candidate_has_mobile(text) to prb_otp_dir;
