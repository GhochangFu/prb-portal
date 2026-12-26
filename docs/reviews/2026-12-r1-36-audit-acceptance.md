# Audit acceptance test (R1-36)

Date: 2026-12-25. Item: R1-36 of `ROADMAP.md`. Design: §14 and §11.4. Test cases:
[R1-36-audit-acceptance.test-cases.md](../superpowers/plans/items/R1-36-audit-acceptance.test-cases.md).

## Result

- Each function of the admin group that reads or changes data shows in the audit log. The exceptions are the read of the own session
  and the steps before the end of a log-in or of a password reset.
- Each function of a candidate that changes data in a database shows in the audit log.
- Each INSERT, UPDATE, DELETE and TRUNCATE with direct SQL shows, with the login of the person. The one exception is the table
  `notification_log` (Q5).
- The audit log misses some functions: reads of the own data by a candidate, steps before a change, and some system work. They are in the
  table "What the log misses". The 6 owner questions and the answers are below.
- A read with direct SQL does not show. The tool for it (`pgaudit`) comes with R1-33 (Q6).
- No product code is changed in this item.

## Method

A catalog (`apps/api/test/audit-acceptance-catalog.ts`) has 1 entry for each function: the actions and the changed tables that the
audit log must show, or the reason why it shows no event. The tests get the routes from the running apps, the jobs from the source
of the worker and the tables from PostgreSQL. A new route, job or command with no entry fails the test, and so does a changed table that the entry does not name.

The tests run the real flows of the portal. For each request they take the request ID and read the audit log with the functions and
the database login of the audit log view (R1-28). They check the user, the role, the object, the time, the IP address, the device, the reason and the
old and new values. The file `audit-acceptance-records.ts` says which of these parts each action has. All data is invented.

Limits of the check: the user of an event must be an account with a role of the group, but the test does not compare it with the person
who sent the request. It checks that the old and new values are there, not each value. The tests of each item check these points.

## Functions

| Group                                | Functions | Show an event | No event |
| ------------------------------------ | --------- | ------------- | -------- |
| Candidate group and OTP service      | 53        | 21            | 32       |
| Admin group                          | 90        | 85            | 5        |
| Jobs of the worker, and the recorder | 19        | 13            | 6        |
| Commands of an operator              | 12        | 6             | 6        |

54 more routes only answer `404` for a wrong method. They have no function.

## What the log misses

| Function                                                                                                                                                | What happens now                                                                          | Decision                                         |
| ------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------- | ------------------------------------------------ |
| Candidate reads the own account, contact request, profile, drives, applications, application and edit page; "Stay signed in"                            | No event                                                                                  | **Q1**                                           |
| Candidate opens an own uploaded file                                                                                                                    | No event. The PDF download has one                                                        | **Q2**                                           |
| Steps before a change: OTP request and check, start of a registration, code of a password reset, contact change or edit; code of a staff password reset | A service log line. A sent message is in `notification_log`. The last step has an event   | **Q3**                                           |
| Job `drive-alert`; commands `create-drive` and `migrate`                                                                                                | The change of the table shows, with no event                                              | **Q4**                                           |
| The recorder takes a request (`state`, `attempts`)                                                                                                      | The change row shows, with no event. The end of the request has an event                  | R1-108 rule R19                                  |
| Job `notification-send`                                                                                                                                 | Writes `notification_log`, with no change row                                             | R1-05 decision O5, and **Q5**                    |
| Log-in, failed log-in and log out of a candidate                                                                                                        | A service log line. A locked log-in and the renewal of an old password hash have an event | Owner decision of R1-06 (README "Audit actions") |
| Staff: first step of the log-in, and the read of the own session                                                                                        | No event. The second step writes `staff.login`                                            | R1-07 item plan                                  |
| Health, `meta`, bot check, master lists, public pages, session state                                                                                    | No event                                                                                  | No data of a person and no change                |
| Jobs `audit-link`, `system-ping`, `file-print-sweep`, `documents-sweep`                                                                                 | No event                                                                                  | No change of a data table                        |
| Commands `bootstrap`, `check`, `open-points`, `check-sms-templates`                                                                                     | No event                                                                                  | No change of a data table                        |

Note: `migrate` writes the schema version of each ready drive in `drive_database`, also when no migration is new. A migration that
changes rows of a data table shows as change rows of `prb_migrator`, also with no event.

## Events with less content

- `contact_request.cancel`, `contact_request.refuse` and the password and second factor resets have no old and new value in the event. The
  change row of the same request has the old and the new row.
- `staff.totp_reset_cli` and `staff.bootstrap_super_admin` (commands) name no person and no reason. See Q4.

## Rare events that this suite does not run

The tests of their own items show them: `account.password_rehash`, `staff.password_rehash`, `application.hold_lifted`,
`application.hold_changed`, `application.file_print_copy_skipped`, `application.file_print_copy_failed`,
`drive_config_draft.record_refused`, `drive_config.test_set_recorded`.

## Direct SQL

| Check                                                                                        | Result                                              |
| -------------------------------------------------------------------------------------------- | --------------------------------------------------- |
| INSERT, UPDATE, DELETE, TRUNCATE on each data table of `prb_central` and of a drive database | Shows, except `notification_log` (only TRUNCATE)    |
| Change with `psql` by a personal login and by the superuser                                  | The view shows the login and the old and new values |
| DELETE and TRUNCATE with no actor and reason                                                 | Refused                                             |
| UPDATE, DELETE and TRUNCATE on the audit tables, also by the superuser                       | Refused                                             |
| Read with SQL                                                                                | Does not show (Q6)                                  |

A superuser can switch the triggers off. Then a change does not show. The daily check finds a missing or disabled trigger, but not a
session that used `session_replication_role`. The rights of the hosting (R1-32, R1-33) must keep the superuser login for
emergencies.

## Functions of R1-114 and R1-131

These 2 items merged before this one (owner decision of 2026-12-26), so their functions are in the catalog and in the tests. The audit
log misses none of the staff functions.

| Item                                    | Functions                                                                     | Result                                                                               |
| --------------------------------------- | ----------------------------------------------------------------------------- | ------------------------------------------------------------------------------------ |
| R1-131 Official PDF of an advertisement | 6 staff routes: read, link of the file, upload link, confirm, approve, remove | Each shows an event, and each change shows the changed row. A refused file shows too |
| R1-131 Public link of the PDF           | 1 public route                                                                | No event: no data of a person and no change                                          |
| R1-114 Message page                     | 1 staff route: the search                                                     | 1 event for each search. It has no search text, no recipient and no message text     |

An item that adds a function later adds its lines to the catalog and runs its flow in an area test. Until then TC-R1-36-01 or TC-R1-36-02
fails and names what is missing. This failure is correct: do not remove the check.

## Owner questions

The owner answered **a)** to each question on 2026-12-26.

| Question | Decision                                                                                                              | Where                            |
| -------- | --------------------------------------------------------------------------------------------------------------------- | -------------------------------- |
| Q1       | No event for a read of the own data and for "Stay signed in"                                                          | Design §14.1                     |
| Q2       | An event when a candidate opens an own uploaded file                                                                  | New item R1-135                  |
| Q3       | No event for the steps before a change                                                                                | Design §14.1                     |
| Q4       | An event for `create-drive` and `migrate`, not for `drive-alert`; `--actor` and `--reason` for the 2 `staff` commands | New item R1-136                  |
| Q5       | A trigger on `notification_log` for UPDATE and DELETE, without the text or the recipient, before R1-114 is in use     | New item R1-137                  |
| Q6       | Accepted until R1-33; `pgaudit` is a condition for the go-live                                                        | Design §14.2, go-live check list |

**Q1. Must a read of the own data by a candidate write an event?** Design §14.1 says that the log has each action of each user. Reads by
staff have an event.

- a) No event. Write this exception in design §14.1. **Recommended**: the candidate sees only the own data, and in the OTP and
  application peak these reads would be most rows of the log.
- b) 1 event for each read.
- c) 1 event for the read of the application only.

**Q2. Must the opening of an own uploaded file write an event?** The PDF download of a candidate has one (owner decision of 2026-12-16).

- a) Yes, as for the PDF. **Recommended**: the files have personal documents, there are few such calls, and the 2 downloads then follow 1
  rule. A small new item.
- b) No. Write the exception in design §14.1.

**Q3. Must the steps before a change write an event?** Examples: a code is sent, a code is checked.

- a) No. The last step has the event, the message log has each sent message, and the limits stop many wrong codes. Write this in
  design §14.1. **Recommended**: the OTP service has no right to write the audit log, and that is safer.
- b) Yes, for the check of a code only (also the staff password reset).
- c) Yes, for each step.

**Q4. Must the system work with only a change row get an event?** These are the job `drive-alert` and the commands `create-drive` and `migrate`.

- a) Add an event to `create-drive` and `migrate`, not to `drive-alert`. **Recommended**: a person starts the 2 commands, but the log shows only the login
  `prb_migrator`. The 2 `staff` commands then get the options `--actor` and `--reason` too. The alert is automatic and its change row is enough.
- b) Add an event to all 3.
- c) No change.

**Q5. Must a direct SQL change of `notification_log` show in the log?** Decision O5 of R1-05 took this table out of the triggers. Since
R1-113 it has the text of each message, and with R1-114 staff will use it as proof. A person with a high database login can now change or
delete a message and nothing shows.

- a) Add a trigger for UPDATE and DELETE only, which records the row ID and the login but not the text or the recipient. **Recommended**:
  the application only inserts, so the trigger costs nothing in normal work. Do it before R1-114 is in use.
- b) The normal triggers, also for INSERT. Then each message is in the log 2 times, with OTP codes.
- c) No change. Write the risk in the design.

**Q6. A read with direct SQL does not show until R1-33. Is this accepted until then?**

- a) Yes, but `pgaudit` is a condition for the go-live. **Recommended**: it needs the settings of the hosting. TC-R1-36-16 fails on
  purpose when it is added, so that the reads are then tested.
- b) Build it now in the test containers only.
