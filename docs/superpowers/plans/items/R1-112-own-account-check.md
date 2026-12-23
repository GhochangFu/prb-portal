# R1-112 Own-Account Check in the Staff API Implementation Plan

This file is written in ASD-STE100 Simplified Technical English. Code, commands and names stay as
they are. Test cases:
[R1-112-own-account-check.test-cases.md](R1-112-own-account-check.test-cases.md).

**Goal:** The staff API works with the account ID in small letters, so the own-account check, the
Redis keys, the audit events and the log lines are the same for each letter form of the ID.

## Decisions

| ID  | Decision                                                                                                                                                                                                                                      |
| --- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| P1  | **1 place:** a pipe `StoredUuidPipe` in `staff-admin.controller.ts`. It extends `ParseUUIDPipe` and gives the ID in small letters. Each `:id` and `:grantId` of the controller uses it. The service does not change.                          |
| P2  | **Capital letters stay valid.** A 400 would change the API for all IDs. The hold and duplicate services also accept them and use the stored form.                                                                                             |
| P3  | **No change of the other controllers.** The hold and duplicate services and the helpdesk controller already use small letters. The 2-person rule of the drive publication compares 2 stored account IDs: no ID of a person comes from a path. |

## Tasks

- [x] **Task 1 (red):** TC-R1-112-01 to TC-R1-112-10 in `apps/api/test/staff-id-letter-case.test.ts`.
- [x] **Task 2 (green):** the pipe of P1.
- [ ] **Task 3:** the item gate, the roadmap row, the pull request.
