# R1-170: the read role reads the form answers and the summary

This file is written in ASD-STE100 Simplified Technical English.

**Request.** Project owner, 2027-01-02, after the database guide: a person with a personal read login
must read the form answers of a drive and the applications of all drives without the administrator.

**Before.** A member of `prb_read` reads `v_application`, which did not show `extra_fields`. It has no
right on `candidate_summary`. So 30 of the 54 query templates of the guide needed the administrator.

**Change.**

1. `packages/db/src/flat-views.ts`: `v_application` has each column of `application`, also
   `extra_fields`. The keys of `refreshFlatViews` stay as they are.
2. Drive migration `0045_read_view_answers`: the tool makes the view again only in a run with a file to
   apply, so each drive gets 1 file. It sets a comment on the column and changes no data.
3. Central migration `0045_read_role_summary`: `select` on `candidate_summary` for `prb_read`.

**Not changed.** `prb_read` has no right on the table `application`, on the drafts, the files, the
messages, the audit log, `drive_statistic` and `drive_statistic_run`. It cannot write.

**Why the view and not a right on the table.** The design gives the SQL team the views (§6.3), and a
test holds the rule that the role reads no table `application` (TC-R1-02-70).

**Security.** `extra_fields` holds personal data (for example certificate numbers), as the other columns
of the view do. It holds no password, no code and no Aadhaar number. Each login is personal and the DBA
makes it.

**Test cases.** TC-R1-02-16 (the columns of the view), TC-R1-02-61 and -70 (the answers as a member of
`prb_read`, still no right on the table), TC-R1-04-06 and -07 (the rights on the summary tables),
TC-R1-03-03 (the full list of rights).
