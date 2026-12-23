# R1-117 Separate Database Login for the Admin Group Implementation Plan

This file is written in ASD-STE100 Simplified Technical English. Code, commands and names stay as
they are. Test cases:
[R1-117-admin-database-login.test-cases.md](R1-117-admin-database-login.test-cases.md).

**Goal:** The admin group of the API uses its own database login `prb_admin`. A later migration can
then give a right to the admin group only (R1-107: the master data).

**Not in this item:** no right moves. `prb_app` keeps each right that it has now (R1-118).

## Decisions

| ID  | Decision                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| --- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| P1  | **`prb_admin` is a member of `prb_app`** (`inherit true, set false, admin false`). It has each right of `prb_app` in each database, also in a drive that is there now, and each right of a later migration. No grant is copied, so no grant can be forgotten. A right for the admin group only is a grant to `prb_admin`. Not selected: a full list of grants for the new login in each file.                                                                                                                                |
| P2  | **The audit functions name the 2 logins.** They test `session_user`, which a membership does not change. New migration files replace `audit_record_change()`, `audit_trigger_problems()` and `audit_require_context()`: central `0032_admin_login` and drive `0032_admin_drive_login`. No applied file changes. The central file starts from the text of `0031_contact_request` (R1-105, merged on 2026-12-23): it keeps the 10 redaction columns. The names differ because the name of the file selects the redaction list. |
| P3  | **The old function texts stay in the source.** A database before the new file is checked against the old digest. `RedactionList` gets the logins of its function text.                                                                                                                                                                                                                                                                                                                                                       |
| P4  | **Start check on the URL.** `loadApiConfig` refuses `prb_app` for the admin group and `prb_admin` for the candidate group, and a URL with no user name. It reads the user name of the URL only: no query at the start, so a database that is down does not change the start.                                                                                                                                                                                                                                                 |
| P5  | **A drive with no new file is not ready for `prb_admin`.** On such a drive the old functions do not know the login: a write with no context would pass. `migrate` can skip a drive that is not available, so `DriveConnections` compares `schema_version` of the registry before it connects. `migrate` stops when central fails, so the deploy order protects `prb_central`.                                                                                                                                                |
| P6  | **Deploy order:** bootstrap (each server), migrate, then the new URL and the new version of the admin group together. The old version with `prb_app` works until then.                                                                                                                                                                                                                                                                                                                                                       |

## Tasks

- [x] **Task 1:** role, migrations, audit lists, drive guard (`packages/db`). TC-01 to TC-19.
- [x] **Task 2:** start check, test support and end-to-end tests with `prb_admin`. TC-20 to TC-22.
- [x] **Task 3:** `.env.example`, README, CI. TC-23.
- [ ] **Task 4:** the item gate, the roadmap rows, the pull request.
