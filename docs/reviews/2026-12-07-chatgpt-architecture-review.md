# Report: the ChatGPT review of the PRB architecture, compared with our design

Date: 2026-12-07. This report is written in ASD-STE100 Simplified Technical English.

Sources:

- The review: `https://chatgpt.com/s/t_6b16c61846048191a86370235435a5e3` (read on 2026-12-07).
- Our design: [2026-12-05-prb-portal-design.md](../superpowers/specs/2026-12-05-prb-portal-design.md), revision 2.
- The build state: [ROADMAP.md](../../ROADMAP.md) on `main` (commit `f6c2f35`), and the open pull requests #19 and #21.

## 1. Result

1. **The review agrees with the primary decision.** The review recommends a modular monolith with a
   small number of separate services. Design §5 has the same decision.
2. **The review gives 7.0 of 10.** It used only the architecture diagram. The review says that it
   did not see the code, the database design or the measured load. Three of its 8 findings are
   already in the design or in the code (C, F, G).
3. **One finding is a real disagreement:** one database for each drive (B). I recommend that we
   keep our decision.
4. **Four findings are useful and cost little now** (A, D, E, H). The related roadmap items did not
   start, so the changes cause almost no rework.
5. **Build state:** 5 of 38 items are `done` (M0, the platform). R1-05 is in review (PR #19). R1-38
   phase A is a draft (PR #21). All other items are `todo` or `blocked`.

## 2. Comparison of each finding

| Finding of the review                                                                                              | Our design and build                                                                                                                                                                                                        | Difference                                                                                    | Recommendation                                     |
| ------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------- | -------------------------------------------------- |
| Style: hybrid, modular monolith with selected services                                                             | Design §5: the same.                                                                                                                                                                                                        | None                                                                                          | No change                                          |
| Six services: payment, notification, PDF, admit and result, AI, audit                                              | Design §5.2: payment, OTP and notification, admit and result, worker, PDF renderers, agent helper. Audit is a package in the monolith.                                                                                      | Audit as a service                                                                            | Do not change (see F)                              |
| A. No WAF, DDoS protection, bot protection, API gateway, private database endpoints in the diagram                 | Design §16 and §17 have rate limits, a secret manager, least-privilege logins and TLS. They do not name a WAF, DDoS protection, bot protection or private endpoints.                                                        | Real gap in the document                                                                      | **Accept**, without a separate API gateway product |
| B. One common database with a drive ID, partitions and row-level security, in place of one database for each drive | Design §6.1: one database for each drive (decided, goal 2). R1-02, R1-03 and R1-04 are built on it.                                                                                                                         | Major                                                                                         | **Do not change**                                  |
| C. Candidate API and admin API can have 2 copies of the business rules                                             | Design §5.1: one NestJS code base, 2 deployment groups, one rule engine package.                                                                                                                                            | None. The review did not read the label "same NestJS code".                                   | No change                                          |
| D. One Redis for sessions and for job queues                                                                       | One `REDIS_URL` for the limits, the OTP data and the BullMQ queues. Business events use the PostgreSQL outbox (R1-04), not Redis.                                                                                           | Real, small                                                                                   | **Accept in part**                                 |
| E. Payment service: also refunds, and no lost payment if the API is down                                           | Design §13 has the signature check, the amount check, the status API, the reconciliation and the repeat-safe "paid" step. It does not define the retry of the signed message or a refund flow.                              | Small gaps                                                                                    | **Accept** in the plan of R1-18                    |
| F. A daily audit copy is not enough. Record each change with old and new values. Maker-checker.                    | Design §14, built in R1-03: an application log, triggers on all tables, INSERT-only tables and a hash chain, all at the time of the change. The daily copy is only the fourth layer. 2-person approval is in §8.4 and §9.2. | The review read only the label of the diagram. One small real point: the time between copies. | No change to the model. One optional improvement.  |
| G. The AI must not decide eligibility, marks or merit                                                              | Design §8.3: the agent makes drafts only, cannot publish and has no database write access.                                                                                                                                  | None                                                                                          | No change                                          |
| H. No multi-zone, failover, point-in-time recovery, DR site, RPO and RTO, tracing, APM, rollback                   | Design §17 has high availability and a read replica. R1-33 has backups, monitoring and runbooks. No RPO, RTO, DR region, tracing or rollback rule is written.                                                               | Real gap in the document                                                                      | **Accept**                                         |
| No Kubernetes. Azure Container Apps, Service Bus, Front Door, Key Vault.                                           | Docker containers, managed PostgreSQL and Redis, cloud not chosen (open item 2), no Kubernetes in the design.                                                                                                               | Service Bus only                                                                              | Do not add Service Bus                             |

## 3. The major differences

### 3.1 One database for each drive (finding B)

The review prefers one PostgreSQL database with a drive identifier. It gives 4 costs of our model:
reports across drives, schema changes, backups and operations. These costs are real.

Reasons to keep our decision:

- **It is an owner decision and goal 2 of the design.** Anti-goal 1 says that a change for one drive
  must not change the data of another drive. A separate database gives this by structure, not by a
  policy that a person can set wrongly.
- **Each drive can have its own typed columns** (§6.3). The publish step adds a column to one drive
  database only. In a common database, each drive changes the tables of all drives.
- **Each drive is a legal record.** We can freeze, restore, archive or give to a court one drive
  without the data of the others.
- **The SQL team has direct SQL access.** Row-level security does not protect against a person with
  write access and a wrong `WHERE` clause.
- **The number of databases is small.** The legacy data shows 2 to 5 drives for each year.
- **The costs already have an answer in the design:** one migration tool for all drive databases
  (R1-02, done), the candidate summary and the drive statistics in the central database (R1-04,
  done), and the reporting database with `postgres_fdw` views (R1-37).
- The review also permits separate databases when the data isolation justifies them.

**Is the change possible now?** Yes, technically, because no production data exists. But the cost
is high: R1-02, R1-03 and R1-04 are 3 of the 5 completed items, and each one needs a redesign. The
design sections §6, §8.4, §9 and §14 also change. I estimate that most of M0 is built again. The
cost is lower now than at any later time, but I do not see a benefit that pays for it.

### 3.2 Audit as a separate service (finding F and the list of services)

The review wants an audit service with immutable logs. Our audit rows are written in the same
database transaction as the change, by the API and by triggers. A separate service gets the event
after the change, so a failure between the 2 steps can lose an audit row. Our model is stronger
for the legal requirement. Do not change it.

One optional improvement: the write-once copy is daily. A person with the highest database right
can, in theory, change rows and calculate the hash chain again before the next copy. To close
this, the worker can write the last hash of the chain to write-once storage each hour. This is a
small item and it changes no built table.

### 3.3 Security perimeter (finding A)

Add these to design §16 and §17 and to the scope of R1-32:

- a CDN and a WAF with DDoS protection in front of the portal, the console and the APIs;
- a separate WAF policy for the admin console, with an IP allow list or a VPN if the board agrees;
- private network endpoints for PostgreSQL, Redis and the payment database;
- a bot check on registration and on the OTP request (for example a CAPTCHA after a limit).

Do not add a separate API gateway product. The load balancer, the WAF and the rate limits in the
code do this work for 2 API groups and 3 services. Do not move the candidates to an external OIDC
identity provider: the candidate login is mobile OTP for more than 1 million accounts, and R1-06
and R1-07 already cover the logins and the second factor of the staff.

### 3.4 Redis workloads (finding D)

The finding is correct for production. A queue needs the Redis policy `noeviction`, and a cache
needs an eviction policy, so one instance cannot serve both well. A bulk job must also not slow
the OTP limits.

Change: add a second setting, for example `REDIS_QUEUE_URL`, with `REDIS_URL` as the default. In
production, R1-32 makes 2 managed Redis instances. The development stack keeps one. Do not add
Azure Service Bus, AWS SQS or RabbitMQ: they conflict with the cloud-neutral rule, and the outbox
in PostgreSQL already keeps each business event safe.

### 3.5 Reliability and recovery (finding H)

Add to design §17 and to R1-32 and R1-33:

- deployment in more than one availability zone, with automatic failover of the database;
- point-in-time recovery, with a restore test in a runbook;
- an RPO and an RTO. The board must give them, so this is a new open item;
- a decision on a DR region. This has a cost, so the owner decides it;
- OpenTelemetry traces and metrics in the API, the worker and the services;
- the rollback rule of a deployment.

OpenTelemetry is the only part that touches application code. A small item before M3 costs less
than a change after 20 items exist.

### 3.6 Payment details (finding E)

Add 2 points to the plan of R1-18:

- The payment service keeps each verified result in its own outbox and sends it again until the
  API confirms it. A payment is then not lost if the API is down.
- A refund process for a double payment. The policy is a question for the board. The design has a
  "no refund" rule only for an edit that makes the fee lower.

## 4. Is the change possible at this point of the build?

| Change                                             | Rework of completed items                         | Where it goes                                                                  | Possible now                  |
| -------------------------------------------------- | ------------------------------------------------- | ------------------------------------------------------------------------------ | ----------------------------- |
| WAF, DDoS protection, private endpoints, bot check | None                                              | R1-32 (blocked, not started), design §16 and §17. The bot check goes in R1-06. | Yes, low cost                 |
| RPO, RTO, multi-zone, recovery, DR, rollback       | None                                              | R1-32, R1-33, design §17, new open item                                        | Yes, low cost                 |
| OpenTelemetry                                      | Small: 4 apps of R1-01 and the OTP app of PR #19  | New small item before M3                                                       | Yes, low cost                 |
| Separate Redis for queues                          | Small: `packages/config`, the worker, the OTP app | Small pull request after PR #19 is merged                                      | Yes, low cost                 |
| Payment outbox and refund process                  | None                                              | Plan of R1-18 (`todo`)                                                         | Yes, no cost                  |
| Hourly anchor of the audit hash chain              | None. It adds a job to R1-03.                     | Small item                                                                     | Yes, low cost                 |
| One common database in place of one for each drive | High: R1-02, R1-03, R1-04 and 4 design sections   | —                                                                              | Possible, but not recommended |
| Audit as a separate service                        | High: R1-03                                       | —                                                                              | Not recommended               |
| Service Bus, SQS or RabbitMQ                       | Medium: R1-04, R1-05                              | —                                                                              | Not recommended               |
| External OIDC identity provider                    | None now, but it changes R1-06 and R1-07          | —                                                                              | Not recommended for release 1 |

## 5. Recommended actions

1. Keep the architecture. Tell the reviewer that findings C, F and G are already in the design.
2. Make design revision 3 with the additions of §3.3, §3.5 and §3.6, and update the roadmap rows of
   R1-06, R1-18, R1-32 and R1-33.
3. Add 3 small roadmap items: separate Redis setting, OpenTelemetry, hourly audit anchor.
4. Add 2 open items for the board: the RPO and RTO, and the refund policy for a double payment.
5. Add the security perimeter and the recovery parts to the architecture diagram of the flow
   document. Most of the low scores of the review (security 5.5, disaster recovery 5.0) come from
   parts that the diagram does not show.
