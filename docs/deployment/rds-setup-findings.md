# RDS database set-up: test findings for developers

|                   |                                                                               |
| ----------------- | ----------------------------------------------------------------------------- |
| Date              | 28 December 2026                                                              |
| Code tested       | `main` at `0379442`, unchanged                                                |
| Tested on         | PostgreSQL 16.10 in Docker (`postgres:16.10`), Node 24.16                     |
| **Not** tested on | A real RDS instance                                                           |
| Related           | [Deployment plan](aws-production-deployment.md), gap G1 and section 8, step 3 |

## 1. Result

- `cli bootstrap` **fails** with the rights that AWS documents for the RDS master user:
  `bootstrap_failed (SQLSTATE 42501)`. As a superuser, the same build passes.
- There are **five** blockers, all in `packages/db/src/roles.ts`. The command stops at the first one, so a
  single run shows only one.
- `migrate` and `create-drive` have **no** blocker. They run as `prb_migrator`, not as the master user.
- The SQL in the [deployment plan, step 3a](aws-production-deployment.md#3a-make-the-roles-and-the-database) replaces `bootstrap` with no code change. Its result matches `bootstrap` run as a
  superuser.

## 2. The five blockers

| #   | Lines in `roles.ts` | Refused statement                                                 | Server message                                                                 |
| --- | ------------------- | ----------------------------------------------------------------- | ------------------------------------------------------------------------------ |
| 1   | 67-87               | `alter role ... nosuperuser`                                      | Only roles with the SUPERUSER attribute may change the SUPERUSER attribute     |
| 2   | 67-87               | `alter role ... noreplication`                                    | Only roles with the REPLICATION attribute may change the REPLICATION attribute |
| 3   | 67-87               | `alter role ... nobypassrls`                                      | Only roles with the BYPASSRLS attribute may change the BYPASSRLS attribute     |
| 4   | 117-118             | `set local log_statement`, `set local log_min_duration_statement` | permission denied to set parameter                                             |
| 5   | 150                 | `create database prb_central owner prb_owner`                     | must be able to SET ROLE "prb_owner"                                           |

- **1 to 3:** PostgreSQL refuses the statement even when the attribute already has that value. New roles do
  not have these attributes, so leaving them out changes nothing for a new role.
- **4:** the AWS pages that were read do not say whether the RDS master user may change these two settings.
  Real RDS may differ here.
- **5:** in PostgreSQL 16, a user with `CREATEROLE` gets only the ADMIN option on a role that it creates. It
  must grant itself the SET option before it can give a database to that role.

## 3. How it was tested

The stand-in for the master user has the attributes from the
[AWS page on `rds_superuser`](https://docs.aws.amazon.com/AmazonRDS/latest/UserGuide/Appendix.PostgreSQL.CommonDBATasks.Roles.rds_superuser.html):

```text
create role rds_superuser nologin;
grant pg_monitor, pg_signal_backend, pg_checkpoint to rds_superuser with admin option;
create role rds_master with login nosuperuser inherit createdb createrole noreplication
  valid until 'infinity' password '<local test value>';
grant rds_superuser to rds_master;
```

`rds_superuser` here is a plain role with three grants. The changes that AWS makes inside its own PostgreSQL
are not reproduced.

**To find all five:** each blocker was cleared in turn in a scratch copy of the build, and `bootstrap` was run
again. The repository code was never changed.

**To test the SQL:** it was extracted from the deployment plan and run as `rds_master`. `bootstrap` was run as
a superuser on a second server for comparison.

| Check                                                                         | Result                                                                    |
| ----------------------------------------------------------------------------- | ------------------------------------------------------------------------- |
| `bootstrap` as superuser, twice                                               | Pass                                                                      |
| `bootstrap` as `rds_master`                                                   | **Fail**, 42501                                                           |
| `bootstrap` as `rds_master` with the five blockers cleared, twice             | Pass                                                                      |
| Set-up SQL as `rds_master`                                                    | Pass                                                                      |
| `migrate` after the SQL, up to `0040_drive_official_pdf`                      | Pass                                                                      |
| `create-drive efr26` after the SQL, up to `0039_summary_edit_count`           | Pass                                                                      |
| `pg_dump -s` of `prb_central` (6,252 lines) against the superuser server      | Identical                                                                 |
| `pg_dump -s` of the drive database (2,292 lines) against the superuser server | Identical                                                                 |
| Attributes of the seven roles; owner and rights of both databases             | Identical                                                                 |
| Memberships                                                                   | Same, plus the ADMIN option of `rds_master` on the seven roles it created |
| All five logins over the network: right password, wrong password              | Accepted, refused                                                         |
| Passwords in clear text in the server log with `log_statement = all`          | None. Only SCRAM verifiers                                                |
| Stop before the first `commit`                                                | Nothing is left behind                                                    |
| Stop at `create database`, then run the rest                                  | Pass                                                                      |

The memberships are expected: PostgreSQL gives the ADMIN option to the creator of a role. The master user can
therefore grant itself any of these roles again. Keep its password away from services.

## 4. The replacement SQL

The SQL is only in the [deployment plan, step 3a](aws-production-deployment.md#3a-make-the-roles-and-the-database), so that there is one copy. Run it once on each RDS instance that will hold
`prb_central` or a drive database.

- [Step 3b](aws-production-deployment.md#3b-set-the-five-passwords) sets the passwords with `\password`, which
  encrypts on the client. Blocker 4 then does not apply.
- [Step 3c](aws-production-deployment.md#3c-check-the-result) checks the result.

## 5. Suggested code change (not made)

The SQL is enough for the first installation. It must be kept in step with `roles.ts` by hand, and the README
uses `bootstrap` for password changes and new roles too. A later change could:

1. Leave out `nosuperuser`, `noreplication` and `nobypassrls`. Read `pg_roles` instead, and stop with a clear
   error if a role has one of them. That keeps the protection that these words give today.
2. Send a SCRAM verifier made on the client. The two log settings are then not needed. The README already
   lists this as an open point (R1-32).
3. Grant `prb_owner` to the current user with `inherit true, set true` before `create database`, and revoke it
   after the last grant on the database.
4. Add a test that runs `bootstrap` as a user with `createrole createdb nosuperuser`.

## 6. Other work before production

| ID  | Work                                                                                      | Needed for            |
| --- | ----------------------------------------------------------------------------------------- | --------------------- |
| G1  | Run the SQL, `migrate` and `create-drive` on a small real RDS instance                    | First installation    |
| G2  | Add the RDS certificate bundle to the images. Use `sslmode=verify-full`                   | First installation    |
| G3  | Build and test the images on Arm64, including `sharp`, Argon2 and Chromium                | First installation    |
| G4  | Terraform and a deployment stage                                                          | First installation    |
| G5  | Malware scan of uploads that blocks an unscanned file: code ready (R1-173), AWS part open | Go-live               |
| G6  | Scan of the operating system packages in the images (R1-127)                              | Go-live               |
| G7  | Worker health endpoint, and a metric for the oldest waiting job in each queue             | Go-live               |
| G8  | Telemetry in the portal and console (R1-48)                                               | Soon after go-live    |
| G9  | `STAFF_TOTP_KEY` cannot be rotated; no command re-encrypts old Aadhaar rows               | Decide before go-live |
| G10 | No repair tool for a drive left in the state `creating`                                   | Decide before go-live |
| G11 | R1-137 and `pgaudit`                                                                      | Go-live               |

Details are in the [deployment plan](aws-production-deployment.md#23-code-and-pipeline-work).

## 7. Not checked

- Anything on real RDS, including `rds.force_ssl`, `pgaudit` and TLS with the RDS certificates.
- The commands inside the API image. The tests ran the built `dist/cli.js` directly.
- The full test suite of the project. No code changed.
- The upgrade of a server that already has some of the roles. The SQL is for a new server only.
