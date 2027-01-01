-- R1-170 (owner answer of 2027-01-02): v_application shows extra_fields, all form answers of an
-- application, to a person with SQL access (a member of prb_read). The tool makes the view
-- (packages/db/src/flat-views.ts), only in a run that has a file to apply. This file is that file:
-- the view of each drive is made again after it. prb_read still has no right on the table
-- application. Apply it outside the application window of the drive, as each migration.
comment on column application.extra_fields is
  'The form answers of this drive. A person with SQL access reads them through v_application.';
