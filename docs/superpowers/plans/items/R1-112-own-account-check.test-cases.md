# R1-112 Own-account check in the staff API: test cases

Roadmap item: R1-112. Depends on R1-106. This file is written in ASD-STE100 Simplified Technical
English.

Source: the [lead brief](R1-112-own-account-check.brief.md), design §10 and §16, and the owner
answer Q3 of 2026-12-23 (review of #128). All tests are API tests with real PostgreSQL and Redis, in
`apps/api/test/staff-id-letter-case.test.ts`.

SA1 and SA2 are active super admins. SA1 has a session and 3 wrong passwords. "In capital letters"
means the account ID of the path, in 2 forms: all letters, and only the first letter.

## The own account

The Then is the same for each case: 409 `self_change_refused`; no new audit row; no change of
`staff_account`; the session of SA1 and the 3 counts of the login limit stay.

| ID           | When SA1 sends, with the own ID in capital letters       |
| ------------ | -------------------------------------------------------- |
| TC-R1-112-01 | `POST /admin/v1/staff/:id/disable`                       |
| TC-R1-112-02 | `POST /admin/v1/staff/:id/enable`                        |
| TC-R1-112-03 | `PUT /admin/v1/staff/:id/role` with the role `prb_admin` |
| TC-R1-112-04 | `POST /admin/v1/staff/:id/totp-reset`                    |
| TC-R1-112-05 | `POST /admin/v1/staff/:id/login-unlock`                  |

## Another account

SA1 sends the ID of the other account in capital letters (all letters). In each case the audit
events and the log lines have the ID in small letters.

| ID           | Given                                                                     | When                                    | Then                                                                                                                        |
| ------------ | ------------------------------------------------------------------------- | --------------------------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| TC-R1-112-06 | PU1 has a session.                                                        | Disable, then enable.                   | The disable ends the session. After the enable, the old cookie gives 401.                                                   |
| TC-R1-112-07 | PA1 has a session.                                                        | Role change to `vle_operator`.          | The session of PA1 ends.                                                                                                    |
| TC-R1-112-08 | PU1 has a session, a trusted device, a stored TOTP step and a login lock. | 2FA reset.                              | The session, the trusted device, the TOTP step and the lock end. Audit events: `staff.totp_reset` and `staff.login_unlock`. |
| TC-R1-112-09 | PU1 has 3 wrong passwords.                                                | Read the detail, then the login unlock. | The detail shows 3 failures. The unlock gives 204 and clears them.                                                          |
| TC-R1-112-10 | PU2 has no grant for `helpdesk.search`.                                   | Grant it, then revoke it.               | 201, then 204 (also with the grant ID in capital letters). The grant is revoked.                                            |

Small letters and an ID that is not a UUID have tests: TC-R1-07-72, TC-R1-07-81 and TC-R1-46-46.
