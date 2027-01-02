# R1-171: the read role reads the records of the uploaded files

This file is written in ASD-STE100 Simplified Technical English.

**Request.** Project owner, 2027-01-02, after the document templates of the database guide: a personal
read login must also show which documents a candidate uploaded, but not the path of a file.

**Before.** `prb_read` has no right on `application_file`. Only the administrator can see the documents of
an application together with the details that the candidate typed.

**Change.** The drive migration `0046_read_file_records` gives `prb_read` the right `select` on 9 columns
of `application_file`: `id`, `candidate_id`, `slot`, `content_type`, `size_bytes`, `state`, `refusal_code`,
`issued_at` and `checked_at`.

**Not changed.** `prb_read` cannot read `object_key` and `print_key` (the paths), `sha256` and
`print_sha256`, `upload_id`, `config_version` and the other print columns. It cannot write. It has no right
on `application_edit`, the drafts, the final PDFs and the messages.

**Why column rights and not a view.** The central tables `candidate_account` and `staff_account` have the
same pattern. A view needs its own care for each new column.

**Security.** A person with this right learns which documents a candidate uploaded. This can be personal,
for example a transgender certificate. The role already reads the same facts in the form answers.
The right does not open a file: the path is random, and the file store needs its own login.

**Also in this item.** TC-R1-35-21 parses each source file of the web code. It had 30 seconds and failed
by chance on a slow machine of the CI. Now it has 120 seconds.

**Test cases.**

- TC-R1-171-01: the columns that `prb_read` can read are exactly the 9 columns; it has no other right.
- TC-R1-171-02: a member of `prb_read` reads the documents of an application with `v_application`, and gets
  an error for a path, for `select *` and for a write.
