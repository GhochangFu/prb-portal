# AWS production deployment: plan and runbook

|                       |                                                                                                                                                                                                                                                                               |
| --------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Status                | Draft for review. Nothing in this document has been deployed or tested on AWS.                                                                                                                                                                                                |
| Date                  | 27 December 2026                                                                                                                                                                                                                                                              |
| Code reviewed         | `main` at `0379442`                                                                                                                                                                                                                                                           |
| Sources               | The code, [README](../../README.md), [design](../superpowers/specs/2026-12-05-prb-portal-design.md), [roadmap](../../ROADMAP.md), [security test](../security/2026-12-r1-35-security-test.md), and the "Recruitment portal budget" PDF of 25 December 2026 ("the budget PDF") |
| Roadmap items covered | R1-32 (hosting), R1-33 (operations), R1-34 (load test)                                                                                                                                                                                                                        |

**Contents**

1. [Summary](#1-summary)
2. [What production needs](#2-what-production-needs)
3. [Target architecture](#3-target-architecture)
4. [Capacity](#4-capacity)
5. [Security configuration](#5-security-configuration)
6. [Settings and secrets](#6-settings-and-secrets)
7. [Delivery sequence](#7-delivery-sequence)
8. [Runbook: first installation](#8-runbook-first-installation)
9. [Runbook: open a drive](#9-runbook-open-a-drive)
10. [Runbook: normal release and rollback](#10-runbook-normal-release-and-rollback)
11. [Runbook: peak days and closing](#11-runbook-peak-days-and-closing)
12. [Runbook: incidents](#12-runbook-incidents)
13. [Runbook: backup and restore](#13-runbook-backup-and-restore)
14. [Go-live checklist](#14-go-live-checklist)
15. [Changes to the budget PDF](#15-changes-to-the-budget-pdf)

---

## 1. Summary

The portal runs in AWS Mumbai (`ap-south-1`) across two Availability Zones. Six container images run
on Amazon ECS with Graviton EC2 servers, behind CloudFront, AWS WAF and a private load balancer. The
data is in RDS for PostgreSQL 18, two ElastiCache Redis instances and two S3 buckets.

**The system cannot go live yet.** These points decide the date:

1. The project owner has not confirmed AWS. The design still lists "Azure or AWS" as open.
2. No infrastructure code or deployment pipeline exists.
3. The database set-up command fails with the documented rights of the RDS master user ([gap G1](#23-code-and-pipeline-work)). Section 8, step 3 has SQL that replaces it. The SQL passed a local test, not yet a test on RDS.
4. No load test, failover test or restore test has been done.
5. The official drive file for EFR Rifleman is not in the repository.

## 2. What production needs

### 2.1 AWS resources

Sizes marked * come from the budget PDF. The other sizes are starting proposals. The load test
confirms or changes all of them.

| Resource                | Production                                                                    | Notes                                                             |
| ----------------------- | ----------------------------------------------------------------------------- | ----------------------------------------------------------------- |
| AWS accounts            | 1 for production, 1 for staging                                               | Keeps test data and access apart                                  |
| VPC                     | 2 zones; public, application and data subnets in each                         | Only NAT gateways are in public subnets                           |
| NAT gateways            | 2*, each with an Elastic IP                                                   | The SMS relay accepts only listed IP addresses: give it both      |
| VPC endpoints           | S3 gateway*; interface endpoints for ECR, Secrets Manager and CloudWatch Logs | S3 traffic then avoids NAT charges                                |
| CloudFront and WAF      | 1 distribution for the portal*, 1 for the console                             | Separate WAF policies. No console distribution if staff use a VPN |
| Load balancer           | 1 private Application Load Balancer*                                          | Reached through a CloudFront VPC origin                           |
| Application servers     | 3 `c7g.xlarge`, scaling to 8*, tested to 12*                                  | The PDF starts with 2: see [section 4](#4-capacity)               |
| Worker servers          | 2 `c7g.large`*                                                                | Also run the single `recorder` container                          |
| Containers              | ECS cluster on EC2, 7 services                                                | The images already exist; Kubernetes is not needed                |
| Image registry          | ECR, 6 repositories                                                           | CI pushes to GitHub Container Registry today                      |
| PostgreSQL              | RDS PostgreSQL 18, `db.m7g.xlarge`, Multi-AZ, 200 GiB gp3*                    | Storage autoscaling on, deletion protection on                    |
| Read replica            | 1, for the SQL team and reports                                               | In the design (R1-33, R1-37), not in the budget                   |
| Redis, sessions         | ElastiCache, 1 primary and 1 replica                                          | Sessions, OTP state, login limits                                 |
| Redis, queues           | ElastiCache, 1 primary and 1 replica                                          | BullMQ jobs                                                       |
| S3, files               | 1 private bucket, about 3,000 GB*                                             | Photos, signatures, documents, PDFs                               |
| S3, audit               | 1 private bucket with Object Lock                                             | Object Lock is easiest to set at creation                         |
| Secrets Manager and KMS | See [section 6](#6-settings-and-secrets)                                      |                                                                   |
| Certificates and DNS    | ACM: `us-east-1` for CloudFront, `ap-south-1` for the load balancer           | 2 hostnames                                                       |
| Monitoring              | OpenTelemetry collector, CloudWatch logs, metrics and alarms                  | The services send OTLP over HTTP                                  |

**SQS is not needed.** The PDF names it, but the code uses BullMQ on Redis and a transactional outbox
in PostgreSQL.

### 2.2 Third-party services and content

| Need           | Detail                                                                                                                   | Who                        |
| -------------- | ------------------------------------------------------------------------------------------------------------------------ | -------------------------- |
| SMS relay      | Production URL; both NAT addresses on its allow list; sample error answers; confirm whether the gateway stores OTP texts | Company team               |
| SMS throughput | Written confirmation of the rate the gateway accepts. The worker has no per-second limit                                 | Company team               |
| DLT approval   | Text `WBPRB_ACC_ALERT` is not registered, so its SMS are refused                                                         | Company team, DLT operator |
| DLT text check | Compare the 4 approved texts letter by letter with the DLT portal                                                        | Company team               |
| ZeptoMail      | Verified sender domain (SPF, DKIM), production key, sending limit                                                        | Company team               |
| Domain names   | Portal and console hostnames, and access to change DNS                                                                   | Board                      |
| EFR drive file | Official rules, dates, seat matrix and edit window                                                                       | Board, project team        |
| Master data    | States, districts, subdivisions, police stations, with Bengali names                                                     | Board                      |
| Site content   | Helpline details, approved policies, checked Bengali texts                                                               | Board                      |

A payment gateway is not needed while drives have no fee. A drive with a fee needs R1-18 to R1-20 first.

### 2.3 Code and pipeline work

| ID  | Gap                                                                                                                                                                                                                                                                                                                                                                   | Why it matters                                                                                                                                                                                                                                                                              | Needed for            |
| --- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------- |
| G1  | `bootstrap` assumes a PostgreSQL superuser. In a local PostgreSQL 16.10 test with the documented attributes of the RDS master user, `packages/db/src/roles.ts` was refused (SQLSTATE 42501) at five points: `nosuperuser`, `noreplication`, `nobypassrls`, `set local` of `log_statement` and `log_min_duration_statement`, and `create database ... owner prb_owner` | **Workaround:** the SQL in section 8, step 3 replaces the command, with no code change. It passed locally, and `migrate` and `create-drive` passed after it. Confirm it on a real RDS instance. A code change is still better later, because each new role in `roles.ts` needs matching SQL | First installation    |
| G2  | The images do not contain the RDS certificate authority                                                                                                                                                                                                                                                                                                               | TLS with certificate checks fails without it. Add the AWS bundle to the images                                                                                                                                                                                                              | First installation    |
| G3  | CI has no Arm64 image build                                                                                                                                                                                                                                                                                                                                           | `c7g` and `m7g` are Arm64. Build and test on Arm64, including `sharp`, Argon2 and Chromium                                                                                                                                                                                                  | First installation    |
| G4  | No Terraform and no deployment stage                                                                                                                                                                                                                                                                                                                                  | R1-32                                                                                                                                                                                                                                                                                       | First installation    |
| G5  | The code of the malware scan is ready (R1-173). The AWS part of [section 5.5](#55-s3) is open                                                                                                                                                                                                                                                                         | Staff open candidate documents. Without the scan, no file opens                                                                                                                                                                                                                             | Go-live               |
| G6  | Operating system packages in the images are not scanned                                                                                                                                                                                                                                                                                                               | R1-127, medium security finding                                                                                                                                                                                                                                                             | Go-live               |
| G7  | The worker has no health endpoint, and I found no queue-depth or queue-age metric                                                                                                                                                                                                                                                                                     | A stuck queue means no OTPs. Add a metric for the oldest waiting job in each queue                                                                                                                                                                                                          | Go-live               |
| G8  | Telemetry is missing in the portal and console                                                                                                                                                                                                                                                                                                                        | R1-48. Until then, use load balancer metrics                                                                                                                                                                                                                                                | Soon after go-live    |
| G9  | `STAFF_TOTP_KEY` cannot be rotated, and there is no command to re-encrypt old Aadhaar rows                                                                                                                                                                                                                                                                            | A leaked key has no simple repair                                                                                                                                                                                                                                                           | Decide before go-live |
| G10 | No repair tool for a drive left in the state `creating`                                                                                                                                                                                                                                                                                                               | README runbook entry 6                                                                                                                                                                                                                                                                      | Decide before go-live |
| G11 | The message table can be changed with no audit row, and `pgaudit` is not on                                                                                                                                                                                                                                                                                           | R1-137 must be live before staff use the message search                                                                                                                                                                                                                                     | Go-live               |

The roadmap also requires R1-130 (Bengali texts) before the EFR go-live.

### 2.4 Decisions

| Decision                                      | Who           | Recommendation                                                                                                                        |
| --------------------------------------------- | ------------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| Confirm AWS as the first cloud                | Project owner | Confirm: the budget is already based on it                                                                                            |
| May candidate data pass through a global CDN? | Board         | If not, use CloudFront for public assets only and a regional WAF on a public load balancer. Reprice, and set `TRUST_PROXY_HOPS` again |
| Console access                                | Board         | VPN, with no public console                                                                                                           |
| Data loss and downtime targets (RPO and RTO)  | Board         | Propose 5 minutes and 1 hour, then prove them in the restore test                                                                     |
| Second region                                 | Project owner | Not for the first drive. Copy backups to a second Indian region                                                                       |

**Decided by the project owner:** the internal security test is sufficient for EFR, and the project team tests
the hosting points. No independent test is needed for EFR.

### 2.5 People and access

- At least **two named super admins**. Publishing a drive needs two different people.
- A named release manager, database operator and on-call contact for the opening and closing days.
- Personal AWS logins with MFA. No shared logins and no long-lived access keys.
- Contacts for the SMS relay, ZeptoMail and DNS who can be reached on peak days.

## 3. Target architecture

```text
   Candidates                               Staff
       |                                      |
 CloudFront + WAF                  VPN, or CloudFront + WAF
       |                                      |
       +---------> Private load balancer <----+
                          |
   Portal hostname        |        Console hostname
   /candidate/v1/otp/* -> otp      /admin/v1/*     -> api (admin)
   /candidate/v1/*     -> api      everything else -> console
   everything else     -> portal
                          |
        +-----------------+------------------+
        |                 |                  |
  RDS PostgreSQL     Redis: sessions    Redis: queues
  central + drives                           |
        |                                 worker --> S3 files, S3 audit
     recorder                                |
                                      NAT (fixed IPs)
                                             |
                                    SMS relay, ZeptoMail

 The browser uploads and reads files directly in S3 through short-lived signed links.
```

### 3.1 Services

| Service         | Image                        | Port              | Health check                               | Reaches                                           |
| --------------- | ---------------------------- | ----------------- | ------------------------------------------ | ------------------------------------------------- |
| `portal`        | `portal`                     | 3000              | `/api/health`                              | Candidate API                                     |
| `console`       | `console`                    | 3000 (set `PORT`) | `/api/health`                              | Admin API                                         |
| `api-candidate` | `api`, `API_GROUP=candidate` | `PORT`            | `/health`                                  | PostgreSQL, both Redis, S3 files                  |
| `api-admin`     | `api`, `API_GROUP=admin`     | `PORT`            | `/health`                                  | PostgreSQL, both Redis, S3 files                  |
| `otp`           | `otp`                        | `OTP_PORT`        | `/health`                                  | PostgreSQL (1 function), both Redis               |
| `worker`        | `worker`                     | None              | None (G7)                                  | PostgreSQL, queue Redis, both buckets, SMS, email |
| `recorder`      | `recorder`                   | None              | None: watch the metric `prb.recorder.runs` | PostgreSQL only                                   |

**A shared failure to know about:** `/health` returns `503` when PostgreSQL or Redis is down. An outage
of either marks every API copy unhealthy at once, and ECS then replaces healthy containers. Use a
tolerant threshold (for example, 5 failures 15 seconds apart) so that a normal database failover does
not restart the fleet.

### 3.2 Load balancer rules

Order matters. The first match wins.

| Order   | Hostname | Path                  | Action          |
| ------- | -------- | --------------------- | --------------- |
| 1       | Any      | `/health`             | Fixed `404`     |
| 2       | Portal   | `/candidate/v1/otp/*` | `otp`           |
| 3       | Portal   | `/candidate/v1/*`     | `api-candidate` |
| 4       | Portal   | Any                   | `portal`        |
| 5       | Console  | `/admin/v1/*`         | `api-admin`     |
| 6       | Console  | Any                   | `console`       |
| Default | Other    | Any                   | Fixed `404`     |

Health checks go directly to the containers, so rule 1 does not affect them. The README records the
portal routing rule as "to be confirmed" by the owner. Confirm it with this plan.

### 3.3 CloudFront

- Cache only `/_next/static/*` and other public static files.
- Turn caching **off** for every other path. Forward all cookies, query strings and headers, including
  `Host` and `Origin`. The session cookies and the `Origin` check depend on them.
- Redirect HTTP to HTTPS, with TLS 1.2 or later.
- Do not put signed file links through CloudFront. They go straight to S3.

### 3.4 Client address

`TRUST_PROXY_HOPS` must equal the number of proxies in front of the service. A wrong value either lets
an attacker choose their address or makes all users look like one address.

| Path                                              | Value |
| ------------------------------------------------- | ----- |
| CloudFront, then load balancer                    | `2`   |
| VPN, then load balancer (console and `api-admin`) | `1`   |

## 4. Capacity

### 4.1 Targets

| Measure                 | Old system, busiest | Budget PDF, peak hour | Budget PDF, acceptance test |
| ----------------------- | ------------------- | --------------------- | --------------------------- |
| Form starts in 1 hour   | 10,970              | 150,000               | -                           |
| Active sessions         | -                   | 37,500                | 75,000                      |
| Submissions per second  | -                   | 41.7                  | 84                          |
| API calls per second    | -                   | 833                   | 1,667                       |
| OTP records in 1 minute | 2,601               | -                     | -                           |

The PDF's peak is about 14 times the old system's busiest hour. It is a cautious target. The design asks
for a load test at 3 times the measured peak: treat that as the minimum for release, and the PDF
acceptance test as the target for a drive of 15 lakh candidates. Add 3 times the OTP peak (about 7,800
in 1 minute), which the PDF does not include.

### 4.2 Starting container layout

One Node process in each container. These are proposals to test, not measurements.

| Service                               | vCPU / memory  | Normal | Peak      |
| ------------------------------------- | -------------- | ------ | --------- |
| `api-candidate`                       | 1 / 1 GiB      | 4      | 16        |
| `portal`                              | 1 / 1 GiB      | 2      | 8         |
| `otp`                                 | 0.5 / 0.5 GiB  | 2      | 4         |
| `api-admin`                           | 0.25 / 0.5 GiB | 2      | 2         |
| `console`                             | 0.25 / 0.5 GiB | 2      | 2         |
| **Total vCPU on application servers** |                | **8**  | **27**    |
| `worker`                              | 1.5 / 3 GiB    | 2      | 4 or more |
| `recorder`                            | 0.25 / 0.5 GiB | 1      | 1         |

Two `c7g.xlarge` servers have exactly 8 vCPU. That leaves no room for a rolling release or the loss of a
server, so this plan starts with three. Eight servers (32 vCPU) hold the peak layout.

Never run more than one `recorder`.

### 4.3 Database connections

A candidate API process can open 17 connections with one open drive: 10 for accounts, 2 for health
checks and `DRIVE_POOL_MAX` (default 5) for each drive.

| Case                              | Candidate API processes | Connections |
| --------------------------------- | ----------------------- | ----------- |
| Peak layout above                 | 16                      | 272         |
| PDF: 8 servers, 4 processes each  | 32                      | 544         |
| PDF: 12 servers, 4 processes each | 48                      | 816         |

Add the OTP, admin and worker connections, and 5 for each process for each further open drive. Alarm at
70% of `max_connections`.

Start with **no connection pooler**: the RDS default should cover these numbers, but confirm it. If one is
needed later, use PgBouncer in transaction mode and give `recorder` a direct connection, because it holds
a session lock. RDS Proxy is a weaker fit: the code sets transaction settings and takes advisory locks,
which can pin its connections.

### 4.4 PDFs

Each worker process renders two PDFs at a time, and a waiting draft PDF goes before a final PDF (R1-155).
The submission itself does not wait: with no backlog, the final PDF arrives some seconds later. The test
server (t3a.large, 2 vCPU) made about 1 PDF each second in total (2026-12-31). At that speed, two workers
of that size make about 2 each second, against 41.7 submissions, and each application also has at least one
draft PDF. A backlog would then build during the peak hour and clear afterwards.
Measure the real time in the load test, then set the number of workers.

The same process also sends OTPs, so heavy PDF work could slow them. In the load test, check OTP delay
while PDFs are being made. If it rises, split the two kinds of work.

## 5. Security configuration

### 5.1 Network rules

| To                     | Port         | Allowed from                                                             |
| ---------------------- | ------------ | ------------------------------------------------------------------------ |
| Load balancer          | 443          | CloudFront VPC origin; VPN range for the console                         |
| Application containers | Service port | Load balancer                                                            |
| `api-candidate`        | `PORT`       | Also `portal`                                                            |
| `api-admin`            | `PORT`       | Also `console`                                                           |
| PostgreSQL             | 5432         | API, OTP, worker, recorder, migration task, VPN for named database users |
| Redis, both            | 6379         | API, OTP, worker                                                         |

No server has a public address or an open SSH port. Use SSM Session Manager or ECS Exec, and log its use.

### 5.2 WAF

- AWS managed rules for common attacks, known bad inputs and IP reputation. Start in count mode on
  staging, check for false positives, then block.
- A rate rule for `/candidate/v1/otp/*` and login. Many candidates share an address in cyber cafes and on
  mobile networks, so set it well above the application's own limits (120 OTP requests in 10 minutes for
  each address by default).
- Exclude request bodies and personal data from the WAF logs.

### 5.3 PostgreSQL parameters

| Parameter                           | Value              | Reason                                                                                    |
| ----------------------------------- | ------------------ | ----------------------------------------------------------------------------------------- |
| `rds.force_ssl`                     | `1`                | TLS only                                                                                  |
| `log_parameter_max_length`          | `0`                | No personal data or passwords in logs                                                     |
| `log_parameter_max_length_on_error` | `0`                | The same                                                                                  |
| `shared_preload_libraries`          | Includes `pgaudit` | Only loads the extension. Needs a restart                                                 |
| `pgaudit.log`                       | `ddl,role`         | Changes of tables, roles and rights, by every login. Personal logins get `all`: see below |
| `pgaudit.log_parameter`             | `0`                | No personal data in the logs                                                              |
| `pgaudit.role`                      | Not set            | Only for object audit, which this plan does not use                                       |
| `auto_explain` with parameters      | Off                | The same as above                                                                         |

**How `pgaudit` is used.** The design asks for a log of each statement of the SQL logins. Loading the library
does not log anything: `pgaudit.log` is `none` by default.

- **Personal logins:** `pgaudit.log = 'all'`, set on each login. A login does not inherit this setting from
  `prb_read`, so every new person needs it.
- **Services:** only `ddl,role`, from the parameter group. With `read` or `write` there, each query of the API
  would go to the log, which costs storage and speed at peak.
- **Read replica:** the SQL team works there. Give its parameter group the same values. Its statements go to
  its own log.
- **Values that a person types** in a statement stay in the log text, also when `pgaudit.log_parameter` is off.
  Limit who can read these logs, and set how long they are kept.

Set it up in [step 4a](#4a-turn-on-the-sql-audit). **Not tested:** the AWS pages describe `pgaudit.log` for the
parameter group only, not for one login. If RDS refuses it for a login, stop and choose another way: `read,write`
for the whole server needs a load test first.

Sources: [AWS set-up](https://docs.aws.amazon.com/AmazonRDS/latest/UserGuide/Appendix.PostgreSQL.CommonDBATasks.pgaudit.basic-setup.html),
[AWS settings](https://docs.aws.amazon.com/AmazonRDS/latest/UserGuide/Appendix.PostgreSQL.CommonDBATasks.pgaudit.reference.html),
[pgaudit for PostgreSQL 18](https://github.com/pgaudit/pgaudit/blob/REL_18_STABLE/README.md).

### 5.4 Redis

For **both** instances: cluster mode off, `maxmemory-policy noeviction`, TLS (`rediss://`), an
authentication token, and automatic failover. If Redis evicts a session key, a session that was ended can
become valid again. Alarm on memory at 60%, because a full Redis refuses writes.

### 5.5 S3

**Files bucket**

- Block all public access. Encrypt by default. Turn on versioning if the retention policy allows it.
- CORS: `PUT` and `GET` from the portal and console origins only, with the headers `content-type` and
  `x-amz-checksum-sha256`.
- Lifecycle rule for the prefix `draft-documents/` (the draft PDFs of R1-153): expire the current objects
  after 2 days, and delete the old versions after 1 day. The worker deletes these files too; this rule is
  the second guard.
- Do not limit the bucket to the VPC. Browsers reach it directly with signed links.

**Malware scan of the files bucket (R1-173)**

Staff open a file of a candidate only after a clean scan. The portal reads the result; AWS makes it.

1. Turn on GuardDuty Malware Protection for S3 for the files bucket, **with the option to tag the scanned
   objects**. Do this before the first upload: AWS scans only new objects.
2. Scan the whole bucket. To scan less, use the prefix `files/` (the uploads of the candidates and the
   official PDFs). Our worker makes the files of the other prefixes. With a wrong prefix no file opens for staff.
3. Give the GuardDuty role the rights of the AWS guide. If the bucket uses a customer key, the role also
   needs rights on that key.
4. No role of the portal gets a right to write or delete tags. Add 2 `Deny` statements to the bucket policy,
   each for all roles except the GuardDuty role:
   - The statement `OnlyGuardDutyCanTagScanStatus` of the AWS guide (`s3:PutObjectTagging` for the key
     `GuardDutyMalwareScanStatus`). Add `s3:PutObjectVersionTagging` to its actions.
   - `s3:DeleteObjectTagging` and `s3:DeleteObjectVersionTagging`, with no condition on the key: a request that
     deletes tags names no key.

> **Warning:** do **not** use the other statement of the AWS guide, `NoReadUnlessClean`. It also refuses the
> portal and the worker: a candidate cannot confirm an upload, and the print copies and the PDFs stop.

**Test of the scan on staging** (use only an invented application):

1. With `FILES_SCAN=required`, upload a photo and a PDF. Wait for the tag. Open both files as a member of staff
   to the end. Use the same versioning state as in production.
2. Open a file before the scan ends, or an object from before the scan: the page is "The virus scan is not
   finished".
3. The portal accepts only JPEG and PDF, so it refuses the EICAR test file at the upload. Put the EICAR test
   file (from the EICAR site) in the place of an object of the invented application, with your own AWS login.
   The tag becomes `THREATS_FOUND`, the page is "This file is dangerous and is blocked", and the alarm of
   [section 12.1](#121-suggested-alarms) arrives.
4. Upload a PDF with a password. Write down the tag and the page. The AWS guide gives `UNSUPPORTED`.
5. Look in the audit log: each refused press has the event `helpdesk.file_link_refused`.
6. Replace the invented test object again with a clean file.

**Audit bucket**

- Object Lock and versioning on. Block all public access.
- The worker writes each object in `COMPLIANCE` mode. **Nobody can delete it before its date, including
  the AWS root user.**

> **Warning:** `AUDIT_RETENTION_DAYS` cannot be reduced for objects that already exist. The policy is 10
> years after the end of the recruitment, counted from the day of each copy: about 3,653 days plus the
> length of the recruitment. Have a second person check the value. Use `1` on staging.

### 5.6 IAM task roles

| Service                                | Permissions                                                                                                                                                                                                                                                                         |
| -------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `api-candidate`                        | `s3:GetObject`, `s3:PutObject` on the files bucket                                                                                                                                                                                                                                  |
| `api-admin`                            | `s3:GetObject`, `s3:PutObject`, `s3:GetObjectTagging` and `s3:GetObjectVersion` (R1-173). `PutObject` is for the official PDF of an advertisement                                                                                                                                   |
| `worker`                               | `s3:GetObject`, `s3:PutObject` on the files bucket, and `s3:DeleteObject` only on `draft-documents/*` (R1-153). On the audit bucket: `s3:PutObject`, `s3:PutObjectRetention`, `s3:GetObject`, `s3:GetObjectVersion`, `s3:ListBucketVersions`, `s3:GetBucketObjectLockConfiguration` |
| `otp`, `portal`, `console`, `recorder` | None                                                                                                                                                                                                                                                                                |

`api-admin` needs the 2 rights on tags and versions for the malware scan (R1-173). Give both, also when the
bucket has no versioning now: with versioning, the link names the version. Without the first right no file
opens (log `helpdesk_scan_unreadable`, `AccessDenied`). Without the second right the browser shows `403`.

Also give `s3:ListBucket` on the files bucket to the three services that use it. Without it, S3 answers
`403` instead of `404` for a missing file, and the code treats that as a storage failure. Add KMS rights
if the bucket uses a customer key.

Leave the `*_ACCESS_KEY_ID` settings empty. The SDK then uses the task role.

## 6. Settings and secrets

Full list with limits: [.env.example](../../.env.example) and README section "Settings". With
`NODE_ENV=production`, the services refuse the example keys in that file.

### 6.1 Secrets

Make new values for each environment. Never copy staging values to production.

| Secret                                        | Used by                                  | Note                                                                                                     |
| --------------------------------------------- | ---------------------------------------- | -------------------------------------------------------------------------------------------------------- |
| `CENTRAL_DATABASE_URL` with login `prb_app`   | `api-candidate`, `worker`                |                                                                                                          |
| `CENTRAL_DATABASE_URL` with login `prb_admin` | `api-admin`                              | The API stops if it gets the other group's login                                                         |
| `OTP_DIRECTORY_DATABASE_URL`                  | `otp`                                    | Login `prb_otp_dir`                                                                                      |
| `RECORDER_DATABASE_URL`                       | `recorder`                               | Login `prb_recorder`                                                                                     |
| `REDIS_URL`, `REDIS_QUEUE_URL`                | API, `otp`, `worker`                     | They contain the authentication tokens                                                                   |
| `OTP_HMAC_KEY`, `NOTIFY_JOB_KEY`              | Both API groups, `otp`, `worker`         | **Same value in all four**                                                                               |
| `BOT_CHECK_HMAC_KEY`                          | `api-candidate`, `otp`                   | Same value in both                                                                                       |
| `SESSION_HMAC_KEY`                            | `api-candidate`                          | A change logs out all candidates                                                                         |
| `STAFF_SESSION_HMAC_KEY`                      | `api-admin`                              | A change logs out all staff                                                                              |
| `STAFF_TOTP_KEY`                              | `api-admin`                              | **Never change it after the first staff enrolment.** Keep a protected backup                             |
| `AADHAAR_ENC_KEYS`                            | Both API groups                          | **Losing it makes stored Aadhaar numbers unreadable.** Keep a protected backup                           |
| `ZEPTOMAIL_API_KEY`                           | `worker`                                 |                                                                                                          |
| `APPLICATION_PDF_CHECKSUM_KEY`                | `worker`                                 | Needed for drives with the legacy PDF layout                                                             |
| `MIGRATION_DATABASE_URL`                      | Migration task only                      | **Never give it to a running service.** `recorder` refuses to start with it                              |
| RDS master user password                      | Database operator, for section 8, step 3 | Never give it to a service. `BOOTSTRAP_DATABASE_URL` and the `PRB_*_PASSWORD` values are not used on RDS |

Database URLs need full certificate checks once G2 is done, for example
`?sslmode=verify-full&sslrootcert=<path of the RDS bundle in the image>`.

### 6.2 Main settings

| Setting                                            | Services                           | Production value                                                             |
| -------------------------------------------------- | ---------------------------------- | ---------------------------------------------------------------------------- |
| `NODE_ENV`                                         | All                                | `production`                                                                 |
| `API_GROUP`                                        | API                                | `candidate` or `admin`                                                       |
| `TRUST_PROXY_HOPS`                                 | API, `otp`, `console`              | See [section 3.4](#34-client-address). Required                              |
| `PORTAL_ORIGIN`                                    | Both API groups, `otp`             | `https://<portal hostname>`, no path                                         |
| `CONSOLE_ORIGIN`                                   | `api-admin`                        | `https://<console hostname>`                                                 |
| `CANDIDATE_API_URL`                                | `portal`                           | Internal address of `api-candidate`                                          |
| `ADMIN_API_URL`                                    | `console`                          | Internal address of `api-admin`                                              |
| `FILES_S3_BUCKET`, `FILES_S3_REGION`               | API, `worker`                      | Files bucket, `ap-south-1`                                                   |
| `FILES_S3_ENDPOINT`                                | API, `worker`                      | Not set                                                                      |
| `FILES_S3_PUBLIC_ENDPOINT`                         | API, `worker`, `portal`, `console` | `https://s3.ap-south-1.amazonaws.com`                                        |
| `DRAFT_PDF`                                        | `api-candidate`                    | `fallback`. `off` during the release of R1-153 (README, deployment entry 31) |
| `FILES_SCAN`                                       | `api-admin`                        | `required`. Without it, the group does not start                             |
| `AUDIT_S3_BUCKET`, `AUDIT_RETENTION_DAYS`          | `worker`                           | See the warning in [section 5.5](#55-s3)                                     |
| `SMS_ADAPTER`, `SMS_RELAY_URL`                     | `worker`                           | `relay`, and the relay URL                                                   |
| `EMAIL_ADAPTER`, `ZEPTOMAIL_API_URL`, `EMAIL_FROM` | `worker`                           | `zeptomail`, the API URL, the verified sender                                |
| `NOTIFY_ALLOW_FAKE_SENDERS`                        | `worker`                           | `false`                                                                      |
| `BOT_CHECK_ADAPTER`                                | `api-candidate`, `otp`             | `pow`                                                                        |
| `AADHAAR_ENC_ACTIVE_KEY_ID`                        | Both API groups                    | ID of the current key                                                        |
| `RECORDER_RESERVED_DRIVE_CODES`                    | `recorder`                         | Must be present, even if empty                                               |
| `OTEL_EXPORTER_OTLP_ENDPOINT`                      | API, `otp`, `worker`, `recorder`   | Private collector address                                                    |

If you change an OTP, session or login time limit, change it in the API, `otp` **and** `portal`. The help
pages show these numbers.

## 7. Delivery sequence

Each stage ends with a gate. Do not start the next stage before its gate passes.

| Stage      | Work                                                                                             | Gate                                                                                        |
| ---------- | ------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------- |
| 0. Decide  | Section 2.4. Order the DNS, DLT, SMS and ZeptoMail work, which depends on other parties          | AWS and the CDN rule are confirmed in writing                                               |
| 1. Prove   | Test the set-up SQL (G1) on a small RDS instance. Fix G2 and G3, and test on one Graviton server | The set-up SQL, `migrate` and `create-drive` pass on RDS, and all six images start on Arm64 |
| 2. Build   | Terraform and pipeline (G4). Build staging from it                                               | Staging is rebuilt from code alone, with no manual step                                     |
| 3. Secure  | G5, G6, G7, G11. Test the hosting points of the security report                                  | No open high or medium finding                                                              |
| 4. Test    | Load, failover, restore and rollback tests on staging at production size                         | Section 14, "Tests"                                                                         |
| 5. Install | Production, section 8                                                                            | One real SMS, one real email and one full test application                                  |
| 6. Open    | Section 9, then section 11                                                                       | The Board and project owner approve                                                         |

Staging can be small in stages 2 and 3. It must be production size for stage 4.

## 8. Runbook: first installation

**Use when:** building staging or production for the first time.
**People:** a release manager and a database operator. A second person checks steps 2 and 9.
**Before you start:** gates 0 to 4 have passed (0 and 1 for staging), and Terraform has made the AWS
resources with all services at zero copies.

The commands run in a one-off ECS task that uses the **API image** with the migration secrets. The README
documents this form for the worker image; the API image has the needed packages too, but test it in stage 1.
Each command starts in `/app`.

**Step 1. Check the data stores**

- RDS is available in Multi-AZ, with the parameters of section 5.3. The `pgaudit.log` value comes later, in
  step 4a.
- Both Redis instances show `maxmemory-policy = noeviction` and cluster mode off.
- The audit bucket shows Object Lock enabled.

**Step 2. Check the settings.** A second person checks `AUDIT_RETENTION_DAYS`, `TRUST_PROXY_HOPS`, both
origins, and that the shared keys match. Confirm that the backups of `STAFF_TOTP_KEY` and
`AADHAAR_ENC_KEYS` exist.

**Step 3. Create the database roles.** Do not use the `bootstrap` command of the project: it fails with the
rights of the RDS master user ([gap G1](#23-code-and-pipeline-work)). Use the SQL below. It makes the same
roles, grants and `prb_central` database. Run it once on each RDS instance that will hold `prb_central` or a
drive database, before any other step on that instance.

You need `psql` 18 on a machine or task inside the private network, the RDS certificate bundle, and the
master user. The API image does not contain `psql`.

#### 3a. Make the roles and the database

Save this as `setup-roles.sql`:

```sql
-- Replaces "cli bootstrap" for a new server. Run as the RDS master user, in the database "postgres".
\set ON_ERROR_STOP on

begin;
-- New roles have no superuser, replication or bypassrls attribute.
create role prb_owner nologin;
create role prb_read nologin;
create role prb_migrator login createdb;
create role prb_app login;
create role prb_admin login;
create role prb_otp_dir login;
create role prb_recorder login;

grant prb_owner to prb_migrator;
grant prb_app to prb_admin with inherit true, set false, admin false;

-- Temporary: the master user must be able to act as prb_owner to make its database.
grant prb_owner to current_user with inherit true, set true;
commit;

create database prb_central owner prb_owner encoding 'UTF8' template template0;

begin;
revoke all on database prb_central from public;
grant connect on database prb_central to prb_app;
grant connect on database prb_central to prb_otp_dir;
grant connect on database prb_central to prb_recorder;

-- End of the temporary right.
revoke prb_owner from current_user granted by current_user;
commit;
```

Run it:

```sh
psql "host=<RDS endpoint> dbname=postgres user=<master user> sslmode=verify-full sslrootcert=<RDS bundle>" -f setup-roles.sql
```

It stops at the first error. If it stops before the first `COMMIT`, nothing has changed: correct the cause
and run it again. If it stops later, the roles exist: run only the part from `create database` (or, when the
database exists, from the second `begin`).

#### 3b. Set the five passwords

Make each one with `openssl rand -hex 32`, so that it needs no escaping in a
database URL. Connect with the same `psql` command without `-f`, then enter these lines one at a time. Each
one asks for the password twice:

```text
\password prb_migrator
\password prb_app
\password prb_admin
\password prb_otp_dir
\password prb_recorder
```

`\password` encrypts the password before it sends it, so the clear text does not reach the server or its log.
Never use `alter role ... password '<text>'`. Store each password only in the database URL secret that uses
it (section 6.1).

#### 3c. Check the result

In the same session:

```sql
select rolname, rolcanlogin as login, rolcreatedb as createdb,
       rolsuper or rolcreaterole or rolreplication or rolbypassrls as too_strong
  from pg_roles where rolname like 'prb\_%' order by rolname;

select r.rolname as role, m.rolname as member, a.inherit_option, a.set_option
  from pg_auth_members a
  join pg_roles r on r.oid = a.roleid
  join pg_roles m on m.oid = a.member
 where m.rolname like 'prb\_%' order by 1, 2;

select pg_get_userbyid(datdba) as owner, datacl from pg_database where datname = 'prb_central';
```

- Seven roles. `login` is true for all except `prb_owner` and `prb_read`. `createdb` is true only for
  `prb_migrator`. `too_strong` is false for all.
- Two memberships: `prb_admin` in `prb_app` (inherit true, set false) and `prb_migrator` in `prb_owner`
  (both true).
- The owner is `prb_owner`. `datacl` names only `prb_owner`, `prb_app`, `prb_otp_dir` and `prb_recorder`.

**Later changes.** Where the README says to run `cli bootstrap` again for a new password, use `\password` for
that role on each RDS instance, then update its secret and restart its services. If a release adds a role to
`packages/db/src/roles.ts`, `bootstrap` cannot add it on RDS: write and test the matching SQL first.

**Step 4. Create the central tables.** From here, use `MIGRATION_DATABASE_URL`.

```sh
node node_modules/@prb/db/dist/cli.js migrate
```

#### 4a. Turn on the SQL audit

Do this after `migrate`, and again for each new drive database (section 9). The settings are explained in
[section 5.3](#53-postgresql-parameters).

1. Check that the library is loaded. `show shared_preload_libraries;` must contain `pgaudit`. If not, correct the
   parameter group and restart the database.
2. As the RDS master user, in the database `postgres`, create the extension in `prb_central` and in every drive
   database. The temporary right is needed because the set-up SQL closes these databases to everyone else:

   ```sql
   grant prb_owner to current_user with inherit true, set true;

   \connect prb_central
   create extension if not exists pgaudit;

   -- The same for each drive database, for example:
   -- \connect prb_drive_<code>
   -- create extension if not exists pgaudit;

   \connect postgres
   revoke prb_owner from current_user granted by current_user;
   ```

3. In the parameter group, set `pgaudit.log` to `ddl,role` and `pgaudit.log_parameter` to `0`. Restart the
   database. Do this after the extension exists.
4. For each person with SQL access, make a personal login with only the rights that the person needs. Then set
   its audit, and check it:

   ```sql
   alter role <login> set pgaudit.log = 'all';
   select rolname, rolconfig from pg_roles where rolname = '<login>';
   ```

5. **Test it on staging, on the main database and on the read replica.** With a personal login, run a direct read,
   for example `select count(*) from candidate_account;` in `prb_central`. In the RDS log of that server, find:
   - a line with `AUDIT: SESSION`, `READ`, the login and the statement;
   - `<not logged>` in place of the parameters.

   Then use the portal, and check that the reads of `prb_app` do **not** show.

Do not give anyone SQL access in production before this test passes on staging.

**Step 5. Load the master data.** Put the approved file where the task can read it.

```sh
node node_modules/@prb/profile/dist/cli.js masters load --file <path> --reason "<text>"
```

Expect a line with `masters_loaded`.

**Step 6. Start the services in this order.** Wait for each to be healthy:

1. `worker`
2. `api-candidate`, `api-admin` and `otp`
3. `recorder`, one copy
4. `portal` and `console`

**Step 7. Check the services**

- Each `/health` shows every check as `up`.
- The worker log has **none** of these lines: `notification_worker_disabled`,
  `notification_fake_senders_enabled`, `file_print_worker_disabled`.
- `prb.recorder.runs` increases.
- The collector receives data from `prb-api-candidate`, `prb-api-admin`, `prb-otp`, `prb-worker` and
  `prb-recorder`.

**Step 8. Test the messages.** Run in the worker container:

```sh
node node_modules/@prb/notify/dist/cli.js check-sms-templates
node node_modules/@prb/notify/dist/cli.js send-test-sms --to <10 digit number> --reason "<text>"
node node_modules/@prb/notify/dist/cli.js send-test-email --to <address> --reason "<text>"
```

Confirm on the phone and in the mailbox. "Accepted" does not mean delivered. `check-sms-templates` gives
exit code 1 until `WBPRB_ACC_ALERT` is approved.

**Step 9. Create the first super admin.** Run in the migration task:

```sh
node node_modules/@prb/staff/dist/cli.js create-super-admin --email <address> --name "<name>"
```

The first password shows **once** and lasts 72 hours. Task output normally goes to the log service, so run
this command in an interactive session (ECS Exec) with session logging of the output off. Hand over the
password in person. That person signs in, enrols the authenticator, changes the password, and creates the
second super admin in the console.

**Step 10. Remove the set-up access.** Change the RDS master password, and delete any task that was made for step 3. Limit who
can start the migration task.

**Step 11. Test the edge**

- The load balancer cannot be reached from the internet.
- `/health` gives `404` from outside.
- Two requests to a signed-in page never return a cached answer.
- A test sign-in shows your real public address in the audit log, not an AWS address.
- The console opens only in the approved way.

## 9. Runbook: open a drive

**Use when:** adding a recruitment drive such as EFR Rifleman.
**People:** a database operator and two super admins.

1. **Agree the drive file.** The Board approves the rules, dates, seat matrix, documents and edit window.
2. **Choose how to record it.** Use the **file** for EFR and for any drive with new eligibility rules, form
   fields or documents. The console editor cannot change those parts yet (R1-30). Use the **console** only
   for a drive that keeps those parts from an existing version.
3. **Record the version.**
   - File, in the migration task. For version 1, this also makes the drive database:

     ```sh
     node node_modules/@prb/drive-config/dist/cli.js record <folder>/<code>/v1.json --root <folder> --actor <staff id> --reason "<text>"
     ```

     The images do not contain `drives/`, so give the task the file and its test candidate file, in a
     folder with the drive code as its name. `--root` is the folder above it.

   - Console. First make the drive database in the migration task. Then a super admin sends the draft, and
     `recorder` picks it up within seconds:

     ```sh
     node node_modules/@prb/db/dist/cli.js create-drive <code>
     ```

4. **Turn on the SQL audit** for the new drive database: [step 4a](#4a-turn-on-the-sql-audit), item 2.
5. **Publish.** One super admin prepares the version, a **different** super admin approves it, and then a
   super admin publishes it. Until then candidates do not see the drive.
6. **Test the full journey** on staging with the same file: sign up, OTP, profile, uploads, submit, PDF,
   confirmation SMS and email.
7. **Freeze changes.** From the opening until the closing date, run no database migration on this drive.

If `create-drive` stops halfway and leaves the state `creating`, do not edit the row by hand. See README
"Database operations", entry 6.

## 10. Runbook: normal release and rollback

**Before**

1. All checks on `main` are green. Note the image tag.
2. Read the numbered deployment entries in the README for this version. **Some versions need the worker
   stopped before the migration**, for example entries 26 and 29.
3. A version with a drive migration must wait until no drive has an open application window.
4. Run `check-sms-templates`.
5. Deploy the same images to staging and run the full journey.
6. Take a manual RDS snapshot if there is a migration.

**Release**

1. Run `migrate` in the migration task. If it stops, the output names the drive. Drives before it are done;
   that drive and later ones are unchanged. Repair the cause and run it again.
2. Deploy in this order: `worker`, `api-candidate` and `api-admin`, `otp`, `recorder`, `portal`, `console`.
   Always deploy the API **before** the portal.
3. For `recorder`, stop the old copy before starting the new one.
4. Watch errors, response time, queue age and database connections for 30 minutes.

**Roll back when** health checks fail, or server errors stay above 1% for 5 minutes.

1. Return the services to the previous task definition, in the reverse order. **Exception:** a release before
   R1-173 does not read the malware scan, so staff can open each file. Repair and release again. If you must
   go back, first remove `s3:GetObject` on `files/*` from the role of `api-admin`. Then no file of a candidate and
   no official PDF opens in the console. Give the right back after the repaired release. To take away
   `helpdesk.search` is not sufficient: a super admin always has it.
2. Leave the migration in place. The project rule is that migrations work with both the old and new code,
   and there is no down-migration. Check the README entry for exceptions.
3. Do **not** restore the database to undo a release. That loses applications submitted since then.

## 11. Runbook: peak days and closing

**One week before**

- Repeat the load test if the code or sizes changed.
- Check AWS quotas: EC2 vCPUs, load balancer capacity, Elastic IPs.
- Tell the SMS and email providers the expected rate.
- Freeze releases, except urgent repairs.

**The day before opening and closing**

- Set the application servers to 8 and the containers to the peak layout. Do not rely on automatic scaling
  for a sudden start.
- Raise the `worker` count to the tested value.
- Check free space, backups, alarms and the on-call list.

**During the peak**, watch this order: OTP delay, API errors, API response time, database load and
connections, Redis memory, PDF backlog.

**After closing**

1. Wait until the PDF and message queues are empty.
2. Compare submitted applications with PDFs and confirmation messages.
3. Take and label a snapshot of the central and drive databases.
4. Scale down. A later edit window or admit card release needs its own scaling plan: the old system's
   largest OTP peak came **after** the application period.
5. Apply the approved retention policy. Do not delete candidate data without a written decision.

## 12. Runbook: incidents

For every incident: name one lead, note the times, and tell the helpline what to say to candidates. The
Board alone decides on extending a closing date.

### 12.1 Suggested alarms

Tune these after the load test.

| Alarm                                             | Threshold                                    | Severity                             |
| ------------------------------------------------- | -------------------------------------------- | ------------------------------------ |
| Oldest OTP job waiting                            | Over 30 seconds                              | Urgent                               |
| Server errors at the load balancer                | Over 1% for 5 minutes                        | Urgent                               |
| API response time, 95th percentile                | Over 1 second for 10 minutes                 | High                                 |
| PostgreSQL CPU                                    | Over 75% for 10 minutes                      | High                                 |
| PostgreSQL connections                            | Over 70% of the limit                        | High                                 |
| PostgreSQL free storage                           | Under 20%                                    | High                                 |
| Redis memory, either instance                     | Over 60%                                     | Urgent                               |
| `prb.recorder.runs`                               | No increase for 10 minutes                   | Medium                               |
| Audit chain check failed                          | Any                                          | Urgent: treat as a security incident |
| `prb.login.locks` for accounts                    | Sudden rise                                  | High: possible attack                |
| Malware scan: `THREATS_FOUND`                     | Any                                          | Urgent                               |
| Malware scan: the tag was not written             | Any                                          | High                                 |
| Log `helpdesk_scan_unreadable`                    | Any with `AccessDenied`; else 5 in 5 minutes | Urgent                               |
| Log `helpdesk_scan_refused` with `scan` `pending` | Over 10 in 1 hour                            | High: the scan is slow or stopped    |
| Log `files_scan_off`                              | Any in production                            | Urgent                               |

The 2 alarms of the malware scan come from EventBridge, source `aws.guardduty`. They do not need a login to the
portal. The name of an object has no value of a candidate, but do not send it outside the operations team.

- Threat: detail type `GuardDuty Malware Protection Object Scan Result`, with
  `detail.scanResultDetails.scanResultStatus` = `THREATS_FOUND`.
- Tag not written: detail type `GuardDuty Malware Protection Post Scan Action Failed`.

### 12.2 Responses

**Candidates do not get OTPs**

1. Check that `worker` runs, and look at the queue age.
2. Look for these log codes:
   - `sms_relay_ip_refused`: the NAT address is not on the relay's list.
   - `sms_template_not_registered`: a DLT text is not approved.
   - `zeptomail_key_refused`: replace the key.
   - `notification_retry` with `transient_send_error`: the provider does not answer. Call them.
3. Do not send a code to anyone by another path. Old codes are not re-sent: candidates ask again.

**The API is slow**

1. Check database load and connections before adding servers. More API copies open more connections.
2. If the database is fine, add `api-candidate` containers, then servers.
3. If the database is the limit, stop reports first. A larger instance needs a failover.

**A dangerous file (`THREATS_FOUND`)**

1. Staff cannot open the file. The application does not change, and the candidate gets no message.
2. Do not download the file. Find the application: the audit log has `helpdesk.file_link_refused` with the
   candidate, if a member of staff pressed the link.
3. Tell the project owner. Staff tell the candidate by the normal way.
4. Do not delete the object. The project owner decides.

**Files do not open: "The virus scan is not finished"**

1. Look at the protection of the bucket: is it active, and is tagging on?
2. Look for the event `GuardDuty Malware Protection Post Scan Action Failed`: the scan ended, but the tag was not
   written. Repair the rights of the GuardDuty role.
3. AWS does not scan an old object, and it does not write a missing tag later. Give the object a new scan:
   copy it onto itself, with the same content type and with no tags. Each copy is a new object for AWS.

   ```sh
   aws s3api copy-object --bucket <bucket> --key <key> --copy-source <bucket>/<key> \
     --metadata-directive REPLACE --content-type <the same type> \
     --tagging-directive REPLACE --tagging ''
   ```

   Try this first on staging. AWS also has a scan on demand (`aws guardduty send-object-malware-scan`), but
   its guide does not say if that scan writes the tag.

4. Never write the tag by hand. Never set `FILES_SCAN=off` to open a file.

**Files do not open: "The virus scan could not check this file"**

`UNSUPPORTED`: the file has a password, or AWS cannot scan this type. Staff ask the candidate for another copy.
`ACCESS_DENIED` or `FAILED`: repair the rights of the GuardDuty role, then give the object a new scan (above).

**PostgreSQL failover**

1. RDS moves to the standby by itself, normally in a few minutes. Submissions that got no confirmation can
   be repeated by the candidate.
2. Check that `/health` recovers. Restart a service only if it stays down.

**Redis is down or full**

1. Sessions instance: sign-in and OTP stop. **Do not flush it** and do not change the eviction policy.
   Increase the size.
2. Queue instance: submissions stay in PostgreSQL. The sweeps add missing PDF and confirmation jobs again
   when Redis returns. Waiting OTPs may be lost, so candidates ask again.

**PDFs are late**

1. Tell the helpline that the application is safe.
2. Add `worker` containers. Check `application_pdf_waiting` and failed jobs.
3. `checksum_key_missing` means that `APPLICATION_PDF_CHECKSUM_KEY` is not set.

**`recorder` does not run**

Check the log: `recorder_stopped` means a wrong login; `recorder_fault` means that the database refuses or
does not answer. Candidates are not affected.

**A super admin lost the authenticator**

Another super admin resets it in the console. If none can, use the break-glass command in README
"Database operations", entry 12. Record who approved it.

**Suspected data breach**

1. Preserve the logs, the database snapshot and the audit bucket. Do not rebuild servers yet.
2. Block the path: WAF rule, disabled staff account or changed key.
3. Tell the project owner and the Board at once. They take legal advice on the reporting duties, including
   CERT-In and the data protection law, whose time limits can be short.

## 13. Runbook: backup and restore

### 13.1 Backups

| Data                                 | Method                                                       | Keep                                      |
| ------------------------------------ | ------------------------------------------------------------ | ----------------------------------------- |
| PostgreSQL                           | RDS automated backups with point-in-time recovery            | 35 days (the RDS maximum)                 |
| PostgreSQL, long term                | Labelled snapshot or export after each drive closes          | 10 years after the recruitment, by policy |
| Files bucket                         | Versioning, and a copy in a second Indian region if approved | By policy; `draft-documents/` 2 days      |
| Audit bucket                         | Object Lock                                                  | Set for each object                       |
| `STAFF_TOTP_KEY`, `AADHAAR_ENC_KEYS` | Protected copy outside the main account                      | As long as the data                       |
| Redis                                | Not a master copy. Snapshots optional                        | -                                         |

A database backup is of no use for Aadhaar numbers without the Aadhaar key.

### 13.2 Restore the database

**Use when:** data is lost or damaged. Not for undoing a release.

1. The project owner approves the restore and the time to restore to.
2. Stop all services, including `worker` and `recorder`.
3. Restore to a **new** RDS instance with the same parameter group, subnets and security groups.
4. Check it: the latest applications, row counts for each drive, and the audit chain.
5. **Keep the same address.** The table `drive_database` stores the host name of every drive, so a new
   address breaks all drives. Rename the damaged instance, then rename the restored one to the original
   identifier.
6. Start the services in the order of section 8, step 6.
7. Test sign-in, one application and one PDF.
8. Review the audit chain check. The audit bucket can hold later records than the restored database, so a
   mismatch is expected. Record it; do not try to remove it.
9. Find files and messages from after the restore point, and tell the affected candidates.
10. Keep the damaged instance until the project owner agrees to delete it.

To recover **one** drive, restore to a new instance as above, but copy only that database back. This
procedure must be written and tested in stage 4. It has not been designed yet.

Test a full restore before the first drive opens, then every three months. Record the time taken and
compare it with the RTO.

## 14. Go-live checklist

**Decisions and content**

- [ ] AWS, CDN data rule, console access, RPO and RTO are approved
- [ ] Helpline details, policies and Bengali texts are approved
- [ ] The official drive file is approved, including the edit window
- [ ] Each category that an edit can change to has its own document ID in the drive file, for example an SC and
      an ST certificate

**Code**

- [ ] G1 has passed on RDS with the set-up SQL, G2 to G7 and G11 are closed, and G9 and G10 have a decision
- [ ] R1-130 is done

**Messages**

- [ ] `check-sms-templates` gives exit code 0, or the owner accepts in writing that `WBPRB_ACC_ALERT` SMS do
      not go out and that staff do not use the lost-contact change
- [ ] The company team has compared the 4 approved SMS texts with the DLT portal, letter by letter
- [ ] The relay lists both NAT addresses
- [ ] One real SMS and one real email arrived from staging and from production

**Security**

- [ ] The hosting points of the [security test](../security/2026-12-r1-35-security-test.md) pass on staging
- [ ] No public access to S3, PostgreSQL, Redis, the load balancer or `/health`
- [ ] The security headers are also on the `308` answers
- [ ] The backups of the two encryption keys can be read
- [ ] Database users have personal logins, each with `pgaudit.log = 'all'`
- [ ] The `pgaudit` extension is in `prb_central` and in every drive database, and `pgaudit.log_parameter` is off
- [ ] On staging, a direct read by a personal login shows in the log of the main database and of the read replica
      ([step 4a](#4a-turn-on-the-sql-audit))

**Tests on staging at production size**

- [ ] Load: 95% of API calls under 1 second, under 0.1% server errors, no lost or duplicate application
- [ ] OTP peak passes while PDFs are being made
- [ ] Loss of one server, one zone, the PostgreSQL primary and each Redis primary
- [ ] Full restore within the RTO
- [ ] Rollback of a release

**Malware scan**

- [ ] The scan of the files bucket is active with tagging, from before the first upload
- [ ] `api-admin` has `FILES_SCAN=required`, and its log has no line `files_scan_off`
- [ ] A file with no scan result does not open for staff; a clean photo and a clean PDF open
- [ ] The EICAR test of [section 5.5](#55-s3) passed on staging, and its alarm arrived
- [ ] No role of the portal can write or delete a tag

**People**

- [ ] Two super admins have signed in with 2FA
- [ ] On-call list and provider contacts are ready
- [ ] The helpline has its answers

## 15. Changes to the budget PDF

The PDF gives ₹1,42,166 for 30 days, or ₹1,63,490 with a 15% reserve, before GST and messages.

| Item                                                      | Effect                                                                   |
| --------------------------------------------------------- | ------------------------------------------------------------------------ |
| Two Redis instances with replicas                         | **Missing.** Not priced here                                             |
| Third application server at normal load                   | About ₹6,575 more for 30 days, at the PDF's own rate                     |
| Staging, and its production-size period for the load test | Missing                                                                  |
| Read replica                                              | Missing                                                                  |
| Second CloudFront plan for the console                    | Missing. Not needed with a VPN                                           |
| VPN, interface endpoints, monitoring, malware scan        | Missing or only partly covered by the ₹9,300 allowance                   |
| Second-region backup copy                                 | Excluded by the PDF                                                      |
| SQS                                                       | Not used. It is part of the operations allowance, so the saving is small |

**SMS is the largest uncertainty.** The PDF allows one or two SMS for each candidate. The old system
recorded 6,733,892 OTPs for 1,207,370 registrations: about 5.6 each. That count covers mobile **and** email
codes and the later stages, so it is an upper guide and not an SMS count.

| SMS for each candidate | 15 lakh candidates at ₹0.15 |
| ---------------------- | --------------------------- |
| 1                      | ₹2,25,000                   |
| 2                      | ₹4,50,000                   |
| 3                      | ₹6,75,000                   |
| 4                      | ₹9,00,000                   |

A candidate who signs up and submits gets at least two: the sign-up code and the confirmation. Resends,
password resets and contact changes add more. Use the contracted rate and plan for three.
