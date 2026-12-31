# Design: new WBPRB recruitment portal

Date: 2026-12-05. Status: approved by the project owner on 2026-12-05. The team approval of the
animated flow document comes next (§21). This document is written in ASD-STE100 Simplified
Technical English.

The discovery reports are in `docs/discovery/`. Start with [00-summary.md](../../discovery/00-summary.md).

**Revision 2 (2026-12-05).** The project owner decided the architecture style: a modular monolith
with a small number of separate services (§5). This revision also adds the candidate summary in
the central database (§6.4), the decision on social login (§7), the e-Sahaj changes (§8.7), the
document templates and the bulk PDF generation (§12.2 to §12.6), and the findings about the legacy
payment service (§13).

**Revision 3 (2026-12-07).** An external review compared the architecture diagram with common
practice ([report](../../reviews/2026-12-07-chatgpt-architecture-review.md)). The architecture
style does not change. This revision adds the security perimeter (§16.1), the reliability and
recovery rules (§17.1), a separate Redis for the queues (§15), the payment result outbox and the
refund record (§13), the hourly anchor of the audit hash chain (§14), and the open items 12 to 15
(§19). §22 lists the suggestions that the design does not use.

**Revision 4 (2026-12-21).** Owner answer Q5 of PR #118 (R1-89): the owner decision Q3 of
2026-12-10 (1 OBC category from the current drive on; OBC-A and OBC-B only for the past drives)
also applies to the seat matrix (§8.5). A drive uses 1 OBC form; the form agrees with the
category options of the drive.

In this document, "decided" means that the project owner decided it in the design discussion.
"My call" means that the designer decided it, and the project owner can change it.

---

## 1. Intent

The West Bengal Police Recruitment Board (PRB) runs recruitment drives: constable, SI, warder and
others. The legacy system uses one copy of the portal, the admin panel and the database for each
season. After the application phase, the team copies the database once for each drive. The rules
are in 5 places, and no rule has a version or a test. Operators do the selection with SQL that
they write by hand. The legacy system also has serious security problems (00-summary §5).

The new system replaces this with:

- one candidate portal for all drives, with one account for each candidate for all years;
- one database for each drive;
- drives that the board configures without a code change: fields, rules, fees, stages and seat matrix;
- a full audit log of each action, because each drive is a legal recruitment process.

A new team builds the system. Claude agents do most of the build, and the legacy team gives support.

## 2. Goals, non-goals and anti-goals

### 2.1 Goals

1. One portal and one candidate account for all drives and all years.
2. One database for each drive. The data of one drive does not change the data of another drive.
3. A drive configuration with versions and tests. The super admin makes it on screen, with help from
   an agent.
4. A stage pipeline for each drive. The drives use different stages (§9).
5. A complete audit log that no one can change (§14).
6. Capacity for the peak load of the application period and of the admit and result days (§15).
7. Removal of all the security problems of the legacy system (§16).

### 2.2 Non-goals for release 1

- The stages after the application: verification, allocation, admit cards, imports, results,
  selection. Release 1 designs the data model for them, but it does not build them (§11).
  My call: release 2 starts with the application verification (§9.5), then the centre and venue
  allocation and the PWE admit cards (§9.6).
- A ground app for PMT/PET. The grounds keep their local process (decided, §9.3).
- A calculation of the reservation roster. The admin types the seat matrix (decided, §8.5).
- Migration of the legacy drives. My call: the drives that started in the legacy system finish in
  the legacy system. Candidates register again one time in the new portal.

### 2.3 Anti-goals

The project fails, even if the software works, if:

- a change for one drive changes the data of a submitted application in another drive;
- a rule goes live without a test and without the approval of a second person;
- a person can change data, and the audit log does not show who did it;
- the selection result depends on SQL that a person writes by hand on the live data;
- the SQL team cannot query the data with normal SQL.

## 3. Constraints

- **Stack (decided):** TypeScript. NestJS for the backend, Next.js (React) for the frontend.
- **Database (decided):** PostgreSQL.
- **Cloud (decided):** the system must run on Azure or on AWS. The board can move between them
  because of cost. Docker runs the application. The database is the managed service of the cloud.
- **SQL team:** the team uses SQL every day. They move from SQL Server and SSMS to PostgreSQL with
  DBeaver or pgAdmin. They need flat views and some training.
- **Legacy systems:** read only. We do not change any legacy database. We do not push to the legacy
  repositories.
- **Payment gateway:** not known yet (§13).
- **Approval before the build (decided):** after the approval of this document, we make an animated
  flow document. It shows the data flow at each step and where the system stores the data. The
  teammates of the project owner approve it before any build starts.

## 4. Approaches

### 4.1 Stack

| Option | Description                        | Result                                                                                                                              |
| ------ | ---------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| A      | TypeScript: NestJS + Next.js       | **Selected.** The form rules run in the browser and on the server from the same code. One language for the agents and the new team. |
| B      | ASP.NET Core + React               | Not selected. It helps the legacy team, but the rules are written two times. The board wants to move away from ASP.                 |
| C      | Python (Django or FastAPI) + React | Not selected. It can use the PRBReports Python code, but the rules are written two times.                                           |

### 4.2 Database

| Option             | Result                                                                                                    |
| ------------------ | --------------------------------------------------------------------------------------------------------- |
| PostgreSQL         | **Selected.** No licence cost. Strong JSONB support. Same engine on Azure, AWS and the state data centre. |
| Stay on SQL Server | Not selected. The SQL team keeps T-SQL, but the licence cost stays, and the JSON support is weaker.       |

### 4.3 Drive configuration

| Option                        | Result                                                           |
| ----------------------------- | ---------------------------------------------------------------- |
| 1. Full visual builder        | Partly used: the visual editor for layout and simple conditions. |
| 2. Library of tested parts    | **The base.**                                                    |
| 3. Configuration files in git | Partly used: each configuration is a versioned file.             |
| Agent helper                  | **Added.** The agent makes drafts from the advertisement.        |

Decided: a mix of 1, 2 and 3 with an agent helper (§8).

### 4.4 Other decisions

| Subject            | Decision                                                                                                                                                         |
| ------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Identity           | Option 2: Aadhaar is optional. A duplicate check on name, date of birth and father's name. DigiLocker only if the client approves (§7).                          |
| Seat matrix        | Option 1: the admin types it from the advertisement (§8.5).                                                                                                      |
| Stage transition   | Import, then calculation, then confirmation by the PRB admin, then approval by the super admin (§9).                                                             |
| PMT/PET grounds    | Option 1: keep the ground process. Import one merged file (§9.3).                                                                                                |
| First release      | The application part only (§11).                                                                                                                                 |
| Architecture style | A modular monolith with a small number of separate services: payment, OTP and notification, admit and result (§5).                                               |
| Candidate summary  | The central database keeps a summary for each candidate and each drive, and counts for each drive and stage. The project owner suggested it (§6.4).              |
| e-Sahaj            | The kiosk makes the full application and pays the fee. The candidate can change the application online in the edit window and use it in the later stages (§8.7). |
| Templates          | Admit cards, attendance sheets and the other printed documents use templates. Each drive and each stage can have its own template (§12.2).                       |

## 5. Architecture

**Decided: a modular monolith with a small number of separate services.** Microservices do not make
this system faster. The worst measured minute is about 45 writes a second (§15), and one PostgreSQL
server does thousands of simple transactions a second. Each split adds a network call, a separate
deployment and transactions across services. The speed comes from copies of the API that keep no
state, PgBouncer, the read replica, direct file upload and PDFs made before a release day.

A part becomes a separate service only if it has a different load, a different security need or a
different failure risk from the rest.

```
   Candidates, VLE operators (browser, mobile)                 Staff (browser)
                     │                                                │
          Candidate portal (Next.js)                       Admin console (Next.js)
                     │                                                │
          API: candidate group  ◄──── same NestJS code ────►  API: admin group
                     │            (modules, shared rule engine)       │
   ┌──────────┬──────┴──────┬──────────────┬───────────────┬──────────┴──────┐
 Payment    OTP and        Admit and       Worker service  PDF renderers    Agent helper
 service    notification   result service  (jobs, imports, (template + data  (drafts only)
 (gateways, service        (read only,     reconciliation) → PDF, scale out)
 callbacks) (SMS, email)   cache, CDN)
   │             │               │                │               │
 Payment DB    Redis       Central DB summary   Central DB, drive DBs, object storage
```

### 5.1 The modular monolith

The API is one NestJS code base with these modules: identity and accounts, drive configuration,
applications, edits, verification, allocation, stages and results, documents and templates,
reports, audit, and staff administration.

Rules (my calls):

- A module calls another module only through the public interface of that module.
- A module does not read or write the tables of another module directly.
- The same code runs in 2 deployment groups:
  - **candidate group**: the requests from the candidate portal and from the VLE operators;
  - **admin group**: the requests from the admin console.

  A heavy admin task cannot slow the candidates, and each group scales on its own.

- A module moves to its own service only when a measurement shows the need. The module limits make
  this move possible without a rewrite.

### 5.2 The separate services

| Service                      | Work                                                                                                                                    | Why it is separate                                                                                                                                                                                                 | Release       |
| ---------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------- |
| Payment service              | One adapter for each gateway and for e-Sahaj. It receives the bank callbacks, verifies each payment and runs the reconciliation (§13).  | It holds the merchant keys. The bank callbacks must work during the peak. A failure in the other parts must not lose a payment. The legacy `portal-pg-service` shows that this pattern works for the organization. | 1             |
| OTP and notification service | OTP, SMS and email, with the limits for each mobile number and IP address.                                                              | It has the largest peak: 2,601 OTP rows in 1 minute and 607,872 in 1 day, after the application period. A spike must not slow the application form.                                                                | 1             |
| Admit and result service     | It gives the admit cards and the results to the candidates. It reads only the candidate summary (§6.4) and files that are already made. | Release days have the highest read load. The service uses a cache and a CDN and does not touch the drive databases.                                                                                                | 2             |
| Worker service               | Jobs from the queue: imports, reconciliation, audit export, bulk documents.                                                             | Long jobs must not slow the requests.                                                                                                                                                                              | 1             |
| Recorder service             | It records a configuration version that a super admin sent. It checks the content again before the insert (§8.4).                       | Its database login can insert a version; no other running service has this right. It is not the owner, has no port and reads only the central database.                                                            | 1             |
| PDF renderers                | They make PDFs from a template and data (§12.3). More copies start for a bulk job.                                                      | PDF generation uses much CPU for a short time.                                                                                                                                                                     | 1             |
| Agent helper                 | It reads an advertisement and makes a draft configuration.                                                                              | It calls a Claude model and must not have database write access.                                                                                                                                                   | 1 (last step) |

### 5.3 Components

| Component              | Work                                                                                                                         |
| ---------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| Candidate portal       | Registration, login, profile, application form, payment, edit window, later stages. Next.js.                                 |
| Admin console          | Drive configuration, templates, dashboards, helpdesk, reconciliation, bulk documents, audit view. Next.js.                   |
| API (modular monolith) | All business logic and all access to the central and drive databases. NestJS. No state, so more copies can run at peak time. |
| Rule engine package    | One TypeScript package. It reads a form definition and checks the data. The portal and the API both use it.                  |
| Separate services      | See §5.2.                                                                                                                    |

All code is in one repository (monorepo). The rule engine package is shared by the portal, the admin
console and the API.

## 6. Data model

### 6.1 Two kinds of database

**The central database** holds:

- candidate accounts: login, mobile, email, password hash, verification state;
- the current profile of each candidate;
- the duplicate-check results;
- the drive list, the drive configurations and their versions;
- the staff accounts, the roles and the permissions;
- the central audit log.

**A drive database** (one for each drive) holds:

- the applications and the profile snapshots;
- the payment of each application: amount, channel, gateway transaction and state (the payment
  service keeps the gateway attempts and the reconciliation records, §13);
- the edits and the caste changes;
- in later releases: the admit data, the imports, the marks, the stage results and the selection;
- the audit log of that drive.

When the super admin creates a drive, the system creates its database from the standard schema.
Schema changes apply to all drive databases through migrations.

My calls on the database layout:

- A drive database is a separate PostgreSQL database, not a schema. Many drive databases can be
  on one server. A large drive can move to its own server.
- The central database has an application index: candidate, drive, application number, state.
  "My applications" and the duplicate check read this index. The drive databases update it.
- Plain SQL cannot join tables in 2 databases. For queries across drives, a reporting database
  on the read replica server has views across the drive databases through `postgres_fdw`. The
  SQL team and the cross-drive dashboards use these views.

### 6.2 The profile snapshot

1. The candidate keeps a current profile in the central database.
2. When the candidate starts an application, the system fills the form from the current profile.
   The candidate checks the data and confirms it.
3. At submission, the system copies the data into the drive database. The copy records the
   configuration version that checked it.
4. After that, all changes in the drive apply only to the copy, for example an edit or a caste change.
5. A change to the central profile does not change a submitted application. The next application
   uses the new profile.

The order of the application steps (my call, from the legacy flow):

1. **Draft.** The draft is in the drive database from the first save. The candidate can change it.
2. **Final submit.** The candidate confirms the preview. The system checks all rules, locks the
   form, and makes the snapshot. After this step, the candidate cannot change the form, except in
   an edit window.
3. **Payment.** The candidate pays. The application is complete only after the server check of
   the payment (§13).
4. **Repay.** If the payment fails, the candidate can pay again until the payment closing date. The
   configuration sets this date, as `MST_Exam` does in the legacy system.

**Change of 2026-12-15 (owner decision): zero-fee drives.** By a government decision, the current
police drives take no fee. When the fee of an application is 0 (the fee rules of the drive file
give 0 for the category of the candidate), steps 3 and 4 do not occur: the application is complete
at the final submit, and its payment state is "not required". The page shows no "Pay the fee"
button, and the next action of the candidate summary (§6.4) does not ask for a payment. The fee
rules and the payment state stay in the system. A later drive with a fee uses steps 3 and 4 and
the payment service (§13). Roadmap item R1-69 builds this; R1-18 waits until a drive has a fee.

**Change of 2026-12-29 (owner decision): the draft PDF before the final submit.** Before step 2, the
candidate opens a PDF of the application as it is now, with the mark `DRAFT` on each page, and
confirms it. The server closes the final submit until the draft PDF of the exact content is opened
and confirmed. A later change makes the draft old. When the draft PDF cannot be made, the setting
`DRAFT_PDF` decides if the candidate can confirm the preview page in its place. Its value `off`, for
a release or an emergency, opens the final submit with no draft PDF. The draft PDF is
private and is removed after 24 hours at the most. Roadmap item R1-153 builds this.

### 6.3 Typed columns and JSONB

Rule: if a field is used in a filter, a join, the merit list, the selection, an admit card or a
report, it is a typed column. If a field is only for display or print, it can go in JSONB.

```
application (in each drive database)
  typed columns : application_no, name, dob, gender, caste, sub-categories
                  (ex-serviceman, civic volunteer, home guard, MSP, sports), domicile state,
                  post, post preferences, education level, fee, payment state, ...
  extra_fields  : JSONB, only for the fields of this drive that do not need a column
```

- The standard schema holds the fields that most drives use. The legacy form has about 230 columns,
  and most of them are common to all drives.
- If a drive needs a new field for the selection, the publish step of the configuration adds a typed
  column to that drive database only.
- Each drive database has flat views, for example `v_application`. The views show the JSONB keys
  as normal columns. The SQL team uses the views.
- If a JSONB key becomes important for queries, the builder adds a stored generated column and an
  index for it.

### 6.4 Candidate summary and drive statistics (suggested by the project owner; the details are my calls)

The central database keeps 2 summaries. They make the pages for the candidate and the dashboards
fast, because these pages do not query each drive database.

**Candidate summary.** One row for each candidate and each drive. It extends the application index
of §6.1:

- the application number, the application state and the payment state;
- the current stage and the result of each stage that is published;
- the roll number, the admit-card state and the file key of the admit PDF;
- the next action for the candidate, for example "pay the fee" or "download the admit card";
- the time of the last change.

"My applications", the admit download and the result page read only this row.

**Drive statistics.** Counts for each drive and each stage: by state, category, gender, district
and post. The dashboards read these counts.

Rules:

1. **The drive database is the master copy.** No decision uses the summary.
2. A change in a drive database writes an "outbox" row in the same transaction. The worker service
   copies the change to the central summary. The copy can be some seconds late.
3. Each summary row has a version number. The copy step is safe to repeat.
4. A job calculates the drive statistics again every minute. No trigger updates a counter for each
   row, because this causes lock waits at the peak.
5. A rebuild job can make all summaries again from the drive databases at any time.

## 7. Identity and accounts (decided: option 2)

- The candidate registers one time with mobile OTP and email OTP. The account is valid for all drives
  and all years.
- Aadhaar is optional. If the candidate gives it, the system stores it encrypted and shows only the
  last 4 digits. (My call. The builder must follow the Aadhaar rules for storage.)
- The candidate can change the name and the date of birth until the first submitted application, in
  any drive (R1-152; owner decision of 2026-12-29). Then the 2 values are locked. The drive databases
  decide, not the central summary. The duplicate check runs again after a change, and it opens a
  matching pair again that staff decided as "not a duplicate" (owner answer of 2026-12-30).
- The duplicate check compares name, date of birth and father's name, with tolerance for spelling
  differences. A match does not block the candidate. It goes to a PRB user, who checks it. The audit
  log records the decision.
- When the PRB user confirms a duplicate, the system does not merge the accounts. It marks both
  accounts as linked. In each drive, only the first complete application stays valid. The system
  holds the others for a decision by the PRB admin. (My call.)
- DigiLocker integration is an option for a later release, if the client approves.
- A candidate changes the mobile number or email with an OTP on the old and the new value. (My
  call.)
- A lost mobile number, a lost email or both change through a staff request (R1-105; owner decisions
  1 to 5 of 2026-12-23):
  1. 1 PRB admin alone opens the request, with a proof and a reason. No second person approves it.
  2. The candidate confirms it in the portal with 2 codes: 1 to the mobile number and 1 to the email,
     the new value for a lost one. Staff never see, hear or enter a code.
  3. The old number and the old email get a warning at once.
  4. When both are lost, the process is the same: the PRB admin checks copies of the documents and
     enters both new values.
  5. When both are lost, the change waits 24 hours after the warning. When 1 is lost, it does not
     wait.
- A super admin locks and unlocks a candidate account that another person took over, with a reason
  and the audit log (R1-116; owner answer Q15 of 2026-12-23). The lock ends the sessions. A locked
  account cannot log in or refuse a contact change request, but the candidate can complete that
  request with the 2 codes. After the unlock, the candidate sets a new password with the password
  reset.
- The proof (owner answer of 2026-12-23) is a Madhyamik admit card, Aadhaar card, voter ID card, PAN
  card, driving licence or passport. The Board confirms the list before the go-live. For each one
  except the Madhyamik admit card, staff enter only the last 4 characters of the number: the system
  refuses a longer reference, and never saves a full ID number.
- The message that tells the candidate how to confirm has the portal address. It goes only by e-mail
  (owner answer of 2026-12-23): to the present email when only the mobile number is lost, else to the
  new email. No SMS has the portal address.
- A request is `waiting`, `completed`, `cancelled` (super admin), `refused` (the candidate selects
  "This was not me"), `expired` (72 hours after the create) or `invalid` (a new request replaced it,
  a value of the account changed, a check failed, or the staff account that opened it was disabled:
  R1-115, owner answer Q14 of 2026-12-23). An account has at most 1 open request. A
  request for an account that is on hold or linked as a duplicate is refused until that case is
  decided.
- The risk of these decisions: when both are lost, all codes go to values that 1 staff member
  entered. So 1 dishonest staff member, or 1 who accepts false documents, can move an account to
  another person. The system cannot remove this risk. It makes it visible and limits it: the
  warnings to both old values, the list for the super admin with "both lost" marked and the cancel
  of an open request, a daily limit for each PRB admin, the audit log of each step, and the refusal
  for a hold or a link.
- A SQL exception to the package boundaries (only the accounts package names `candidate_account`,
  and only the staff package reads the staff tables): the functions and the trigger of central
  migration `0031_contact_request.sql` touch `candidate_account` and read `staff_account`, and the
  trigger of `0035_staff_disabled_requests.sql` on `staff_account` ends the requests of a disabled
  account. The reason: the database is the last guard of the 1 open request, of the changed value
  and of the end of these requests. The trigger functions `drive_config_alert_recorded` and
  `drive_config_alert_published` of `0038_drive_config_record.sql` read `staff_account` too, because
  the alert rows are in the transaction of the record or of the publish.
- **Social login is not in release 1.** (My call, open item 9.) Registration always starts with the
  mobile OTP, because the board must contact each candidate and the duplicate check needs identity
  data. A Google login proves only that the person controls an email account, and accounts on a
  shared email at a cyber cafe are easy to take over. If the client wants a single sign-on, the
  first choice is a government service: DigiLocker or MeriPehchaan (the national single sign-on).
  These also give verified identity data. A Google login can come later only as an extra way to log
  in to an account that exists, and only after the client approves it.

## 8. Drive configuration

### 8.1 What a drive configuration holds

- the drive data: name, advertisement number, posts, dates, edit windows;
- the eligibility rules: age bands by category, gender, state, ex-servicemen and departmental
  candidates, with the reference date; education; domicile;
- the fee rules: fee by category, gateway charges;
- the form definition: sections, fields, field types, pick-lists, labels and help text in English
  and Bengali, "required" rules, "show field if" rules, cross-field rules;
- the documents: which document, for which candidates, the file type and the size limits;
- the photo and signature rules: size, dimensions, KB limits;
- the preview checklist and the declarations;
- the seat matrix (§8.5);
- the stage pipeline (§9).

### 8.2 The library of parts

The developers build and test a library of parts: field types, "age band table", "show field if",
"fee by category", "document required if", and others. A drive uses only parts from the library.
A new kind of rule needs a developer one time. After that, the part is in the library for all drives.

Rules are data, not code. A rule contains no SQL text and no procedure name. (The legacy system
runs SQL text from tables with `EXEC`. The new system must not do this.)

### 8.3 The editors

- **Visual editor.** The super admin sets the sections, the field order, the labels, the help text
  and the simple conditions on screen.
- **File view.** Each configuration is a versioned file. The team can compare 2 versions, review a
  change and go back to an earlier version. The technical team adds a copy to git after the publish.
  The publish does not wait for it.
- **Agent helper.** The super admin gives the agent the advertisement. The agent makes a draft
  configuration with parts from the library. For each rule, it shows the line of the advertisement
  that the rule comes from. The agent can explain any rule in plain words. The agent only makes
  drafts. It cannot publish.

### 8.4 Publish and change control

1. One person prepares a configuration. A second person checks and approves it. (My call:
   2 persons for each publish.) A person who changed or sent the draft of a version cannot approve it.
2. Before the approval, the system runs a set of test candidates through the configuration and shows
   the result for each one: eligible or not, the fee, the fields shown, the documents required.
3. The approved version is locked. A change after the drive opens makes a new version, and it
   needs a new approval.
4. Each application records the version that checked it.
5. The audit log records each version, each approval and each change.
6. The system sends an e-mail to each active super admin when a version is recorded and when a
   version is published.

Limit: an attacker who controls the admin group of the API can choose the basic data of a version. An
attacker who controls an API group or the worker can stop these e-mails. The audit log keeps each
step.

**Corrigendum after the drive opens (decided: re-check all applications).** A corrigendum is a
change to the published rules, for example an age limit, a fee or a closing date.

1. The super admin makes the new version. It follows the 2-person approval.
2. The system checks all drafts and all submitted applications against the new version. It makes
   a list of the applications that are not eligible now, and of the fee differences.
3. A PRB admin checks the list and approves it. The system changes nothing before this approval.
   A person who prepared, approved or published the version cannot approve its re-check (owner
   decision of 2026-12-25).
4. After the approval, the system applies the result and tells each candidate on the list by SMS
   and email. A higher fee follows the fee-difference rule of §8.6.
5. Each application keeps the record of its original version and of the re-check result. The audit
   log records each step.

### 8.5 Seat matrix (decided: option 1)

The super admin types the seat matrix from the advertisement:

- the vertical seats for each post: UR, SC, ST, OBC, EWS (the past drives: OBC-A and OBC-B in
  place of OBC) (revision 4);
- the horizontal seats inside each category: ex-servicemen, civic volunteer, home guard / NVF, MSP,
  sports and others.

The system checks the totals. The seat matrix follows the same approval and version rules as the
rest of the configuration. The selection in a later release uses it.

### 8.6 Edit window rules (my call: configurable, with the legacy rules as default)

For each edit window, the configuration sets:

- the fields that the candidate can change, as `MST_CategoryAllowedEdit` does in the legacy system;
- the maximum number of edits (legacy `MaxEditAllowedTimes`);
- the fee rule if a change makes the fee higher: the candidate pays the difference;
- the fee rule if a change makes the fee lower: no refund (legacy policy).

An edit uses the configuration version of the application. The system checks all rules again
after each edit. The audit log records the old and the new values.

### 8.7 e-Sahaj kiosk channel (decided: in release 1, switched on or off for each drive)

e-Sahaj is the kiosk network of the state. At a kiosk, a VLE operator fills the application for a
candidate. In the legacy system, e-Sahaj has its own form script (`applicantCons24Sahaj.js`), the
fee part `ESahajCharge`, separate application-number codes in `MST_Post`, and an offline bank file
for reconciliation (`BankCSVDetailsOffline`). The legacy VLE passwords are in plain text.

In the new system:

- The drive configuration has a switch for the e-Sahaj channel, the e-Sahaj charge, and the
  application-number code of the channel.
- **VLE operator** is a new role. The system loads the VLE list from e-Sahaj. Each operator has a
  personal account with a password hash and an OTP to the registered mobile of the operator.
- The operator uses the same form and the same rules as the candidate. The rule engine is the same.
- **The account belongs to the candidate.** The operator registers the candidate with an OTP to the
  mobile of the candidate, who is at the kiosk. The candidate can then log in online, for example to
  download an admit card. (My call. In the legacy system, an e-Sahaj account cannot log in online.)
- If the candidate already has an account, the operator uses it after an OTP to the candidate.
- **The kiosk makes the full application and pays the fee (decided).** The VLE operator fills all
  steps, does the final submit after the candidate confirms the preview, and pays the fee at the
  kiosk. Payment goes through an e-Sahaj adapter of the payment service (§13), with its own
  reconciliation file.
- **The candidate can change the application later (decided).** The candidate logs in online and
  uses the edit window and the later stages, as any other candidate. My calls:
  - In an edit window, the candidate edits online, or the VLE edits with an OTP to the candidate.
    Both use the same edit count of the application.
  - If an edit makes the fee higher, the candidate pays the difference online or at the kiosk.
    Reconciliation links the payments of both channels to the same application.
  - The candidate downloads the admit card online. The VLE can also print it for the candidate.
- **Protection of the account (my calls):**
  - The system refuses the registered mobile number of a VLE as the mobile number of a candidate.
  - The system limits the number of accounts for each mobile number.
  - The VLE never sets or knows the password. The candidate sets the password with an OTP at the
    first online login.
- The audit log records the operator and the candidate for each action.
- Reports: applications by VLE and by category, as the legacy `VLEWiseCategoryReport` does.
- Offline paper applications are not in release 1. (My call. The legacy offline forms and challans
  belong to older drives.)

## 9. Stage pipeline (designed now, built after release 1)

### 9.1 Stages for each drive

The library has stage types: Application, PWE (OMR), PMT/PET, FWE or FCCE (OMR), Interview,
document check and Closure. For each drive, the super admin selects the stages and their order.
The legacy `GlobalMilestone` table shows that the drives use different stages. For example,
WBNVF 2020 has no PWE.

For each stage, the configuration sets the dates, the admit card, the marks that count towards the
final merit, and the candidate functions that open in that stage (admit download, document upload,
caste-change window).

### 9.2 The transition pattern

```
qualified list → outside work (OMR scan, ground test) → import → system calculates
→ result proposal → PRB admin confirms → super admin approves the move → next stage
```

- **PWE and FWE.** An outside process scans and evaluates the OMR sheets. The board imports the OMR
  data. The system calculates the marks and marks each candidate as qualified or not qualified with
  the rules of the drive. The PRB admin confirms the result. The super admin approves the move of
  the qualified candidates to the next stage.
- **PMT/PET.** See §9.3.
- The confirmation and the approval are 2 separate steps by 2 different roles. The audit log records
  each step.

### 9.3 PMT/PET import (decided: option 1)

The test happens at 4 or 5 grounds, each with its own local database. After 10 to 15 days, the team
merges the data. The board imports one file with fit or unfit and the other details for each
candidate. In the legacy system, this data is in `DAT_PMTPETFit`.

The new system defines one import format for this file. A ground app can come in a later release.

### 9.4 Rules for all imports

- The system checks each import before it accepts it: unknown candidates, duplicates, missing
  candidates and values outside the permitted range.
- The system keeps the original file in object storage, with its checksum.
- Until the approval, the super admin can reverse an import and do it again.
- The audit log records each import, each reversal and each approval.

### 9.5 Application verification (scrutiny)

Source: [05-application-verification.md](../../discovery/05-application-verification.md).

**The legacy process.** After the application and edit windows close, PRB users check each
application. In WBP Constable 2024, 35 users made 1,680,840 decisions on 1,003,363 applications
from 2024-06-03 to 2025-08-12. They rejected 14,883.

- The unit of work is the police station (PS) of the permanent address. A user gets a role with a
  scope: one district, one subdivision, one PS, or all. The scopes can overlap.
- The decision is "No Discrepancy" or "Discrepancy". A discrepancy needs one reason from a master
  list. In 2024, 11 of the 27 reasons are active.
- The approval chain is data: ASI → Sub Inspector → DSP → Member Secretary → Super Admin. Each level
  locks a PS, and the PS then goes to the next level. A senior level can change a junior decision.
  An unlock sends the whole PS back to the first level.
- The super admin then locks the task. After this lock, all verification screens are read only.
  The lock is refused while "Pending" or "Skipped" decisions exist.
- Defects: the save procedure does not check the lock, the read-only flag or the scope of the
  user. The log keeps no old values. The task lock has no audit.

**The new system** (a stage type of the library, after the application stage):

1. **Freeze.** When the edit window closes, the super admin freezes the application data. The system
   makes the base record for the verification and the admit cards. In the legacy system, this is
   `DAT_DataForAdmit`.
2. **Allocation.** The configuration sets the unit of work: PS, subdivision or district of the
   permanent or the present address. The super admin gives each PRB user a level of the chain and
   a scope. My call: a first-level user takes one application at a time from a work queue, so two
   users do not check the same application. The senior levels see all applications in their scope.
3. **The check.** The screen shows the photo, the signature and the fields that the configuration
   lists for the check. The user selects "No Discrepancy" or "Discrepancy". A discrepancy needs one
   or more reasons from the reason list of the drive. My call: a free-text remark is optional, and
   it is required for the reason "Other". The reason list is part of the drive configuration, and
   the 11 active legacy reasons are the default.
4. **The chain.** The configuration sets the levels and their roles. The legacy chain is the
   default. Each level locks a unit and sends it to the next level. A senior level can change a
   junior decision, and it must give a reason. A senior level can send one application or a whole
   unit back.
5. **The final lock.** The super admin locks the stage. The system refuses the lock while any
   application has no final decision. The PRB admin confirms the result before the lock (§9.2).
6. **Server checks.** The API checks the scope, the level and the lock state for each save. The
   screen does not decide the permissions.
7. **Audit.** The audit log records each decision with the old and the new value, each lock and
   unlock, each change of scope, and each change of the chain.
8. **Dashboard.** Counts by unit, by level, by decision and by reason, and the progress of each user.

Release 1 must store the district, the subdivision and the PS of the permanent and the present
address as typed columns, because the allocation uses them.

### 9.6 Centre allocation, venue allocation and admit generation (super admin)

**The legacy process.** One procedure groups the approved candidates by home PS and gender. An
admin then selects a centre for each group by hand. The code has no rule for capacity, distance or
preference. No procedure assigns a venue or a room. Scripts outside the code did this (inferred).
The copy of the verification result into `DAT_DataForAdmit` is also not in the code.

**The new system** (my calls):

1. **Venue master.** The central database holds the centres, the venues and the rooms with their
   capacity. The legacy `db_wbprb_global` venue and room master is the start data.
2. **Centre allocation.** The configuration sets the grouping, for example home PS and gender, or
   subdivision. The super admin gives each group a centre. The system shows the capacity used and
   refuses an allocation over the capacity.
3. **Venue and room allocation.** The system assigns the venues, the rooms, the seats and the roll
   numbers by a configured order. The roll-number format is part of the drive configuration.
4. **Approval and lock.** The PRB admin confirms the allocation, and the super admin locks it. A
   change after the lock needs an unlock with a reason.
5. **Admit generation and venue documents.** The worker service and the PDF renderers make all
   admit PDFs, the attendance sheets and the other venue documents from the templates of the drive
   and the stage (§12.2 to §12.6). The candidate downloads the admit card after the release date.
6. **Audit.** The audit log records each allocation, each change, each lock and each admit batch.

## 10. Roles and permissions

| Role         | Functions                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| ------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Candidate    | Register, apply, pay, edit in an edit window, submit a caste change, upload documents, download admit cards, see results. The portal opens the functions stage by stage.                                                                                                                                                                                                                                                                                                                                                    |
| Super admin  | Configure drives and stages, freeze the application data, allocate the verification work, lock the verification, run the centre and venue allocation, generate the admit cards, import data, run calculations, approve stage moves, manage staff accounts, open, see and cancel the requests to change a lost mobile number or e-mail address (R1-105), lock and unlock a candidate account with a reason (R1-116), keep the master data: the states and the areas (R1-107), search the sent messages (R1-114).             |
| PRB admin    | See the dashboards of all drives, confirm stage results, read the audit log, remove a wrong link of 2 candidate accounts with a reason code and a reason text (§7; owner answer Q3 A of 2026-12-10, R1-50), find a candidate (name, date of birth and masked contact values) and open a request to change a lost mobile number or e-mail address (R1-105). A new request can replace the open request of the candidate, also one of another staff member. Read the master data (R1-107). Search the sent messages (R1-114). |
| VLE operator | Register a candidate and fill the application at an e-Sahaj kiosk, with an OTP to the candidate (§8.7). Only in drives that switch on the e-Sahaj channel.                                                                                                                                                                                                                                                                                                                                                                  |
| PRB user     | Only the tasks that the super admin gives: application verification at one level of the chain and in one scope (§9.5), helpdesk search, document check, interview marks, payment reconciliation, caste-change review, duplicate check. Each permission applies to one drive, and when necessary to one board or venue. With a grant that has no drive, search the sent messages (R1-114).                                                                                                                                   |

My calls:

- Each staff member has a personal account. No shared accounts.
- Each staff login uses a second factor from an authenticator app. No fixed OTP.
- The create and the cancel of a contact change request (R1-105), and the lock and the unlock of a
  candidate account (R1-116), need a second factor of the last 300 s. The send of a configuration
  draft (R1-108) also needs a second factor of the last 300 s.
- A PRB user sees only the data that the task needs.
- The API checks each permission on the server for each request. It does not trust IDs from the browser.

## 11. Release 1 scope (decided: the application part)

The first drive is not known. It can be a constable drive, or an SI drive for KP or for WBP.
Release 1 must support all of them.

### 11.1 Candidate side

1. Registration with mobile OTP and email OTP. Aadhaar optional.
2. Login, password reset with OTP, profile.
3. Drive list: the drives that are open now, with the eligibility shown before the candidate starts.
4. The form from the drive configuration, with the checks in the browser and on the server.
5. Photo and signature: crop in the browser, size and KB checks, direct upload to object storage.
6. Document upload, if the configuration asks for documents.
7. Preview with the checklist and the declarations.
8. Payment (§13).
9. Confirmation by SMS and email, and the application PDF.
10. The edit window, with OTP, when the configuration opens it.
11. "My applications": the state of each application in each drive.
12. The e-Sahaj kiosk channel for the VLE operators, when the drive switches it on (§8.7).

### 11.2 Admin side

1. Drive configuration: library, visual editor, file view, agent helper, test candidates,
   2-person publish.
2. Seat matrix entry.
3. Dashboard: registrations, applications by step, payments, by category and by post, live.
4. Helpdesk search: find a candidate and see the state, with no change of data.
5. Payment reconciliation: the nightly compare and the list of mismatches.
6. Duplicate-check queue.
7. Staff accounts, roles and permissions.
8. Audit log view and export.
9. The template editor and the PDF renderers, for the application PDF (§12.2, §12.3). Release 2
   uses the same parts for the admit cards and the venue documents.
10. Master data: the states and the areas. A super admin adds and changes them, with a reason and
    the audit log. A PRB admin reads them (R1-107; owner answer Q8 A of 2026-12-23).

### 11.3 Order of work inside release 1 (my call)

The date of the first drive is not known, so the build goes in this order. Each step gives a
system that can run a drive:

1. Candidate side, with the configuration as a versioned file and test candidates.
2. Payment, reconciliation, audit log, dashboard, helpdesk.
3. 2-person publish and the file view of the configuration.
4. The visual editor.
5. The agent helper.

If the time is short, steps 4 and 5 move to a later release.

### 11.4 Acceptance tests

- **Drive configurations.** Configure the 2024 drives again in the new system: ExamID 31 (KP SI),
  32 (KP Constable), 33 (WBP SI) and 34 (WBP Constable). For each one, test candidates must get the
  same eligibility, age result and fee as in the legacy rules.
- **Load.** A load test at 3 times the measured peak (§15) passes before the first drive opens.
- **Security.** A security test covers the legacy problems of 00-summary §5. None of them is present.
- **Audit.** A test changes data through each function and through SQL, and the audit log shows each
  change.

## 12. Files, photos and documents

### 12.1 Upload and storage

- The candidate crops the photo and the signature in the browser. The browser makes the JPEG at
  the size and the KB limits of the drive.
- The browser sends each file directly to object storage with a signed link that expires after a
  short time. The files do not go through the API service.
- The API checks the file after the upload: type, size, dimensions. Then it records it.
- The database stores only the file key, the size, the type and the checksum.
- No file is public. A candidate or a staff member gets a file only through a signed link after a
  permission check.
  Exception: the approved official PDF of a published advertisement (R1-131, owner decision of
  2026-12-26). Any visitor gets it through a signed link with a short life; the store stays private.
- **Print copy (my call).** After the check, the worker service makes a print copy of the photo and
  of the signature at a fixed size and quality for print, for example about 25 KB and 10 KB. All
  admit cards and venue documents use the print copies. The worker makes them at upload time, not
  during a bulk job.

### 12.2 Document templates (decided: configurable for each drive and each stage)

Each printed document comes from a template:

| Template type                                                             | Example stages               | For whom   |
| ------------------------------------------------------------------------- | ---------------------------- | ---------- |
| Application PDF                                                           | Application                  | Candidate  |
| Admit card                                                                | PWE, PMT/PET, FWE, interview | Candidate  |
| Attendance sheet (photo, signature, space for the signature at the venue) | PWE, PMT/PET, FWE, interview | Venue, PRB |
| Seating plan of each room                                                 | PWE, FWE                     | Venue      |
| Door list (notice-board list of roll numbers for each room)               | PWE, FWE                     | Venue      |
| Venue and room summary                                                    | All exam stages              | PRB, venue |
| Other static reports that the board asks for                              | Any                          | PRB        |

Rules (my calls):

1. The library has a standard template for each type. A drive and a stage select a template and can
   change a copy of it.
2. A template is HTML and CSS with placeholders from a fixed list of fields, for example
   `{{roll_no}}`, `{{photo}}`, `{{venue.address}}`, and with repeated blocks for the rows of a list.
   A template contains no script and no outside link.
3. The admin console shows a preview with test candidates, on A4 paper size.
4. Templates follow the configuration rules: versions, 2-person approval, lock after publish.
5. Each document records the template version and the data that made it.
6. A change after the release needs a reason and makes the documents again. The audit log records it.
7. Later: the agent helper can make a draft template from a sample PDF of the board.

### 12.3 PDF generation

- The PDF renderers are containers with a headless browser (Chromium). They print the HTML of the
  template to PDF. More copies start for a bulk job and stop after it. (My call. If the speed test
  of §12.6 fails, the builder can change the engine, for example to Typst.)
- **The photos do not go through signed links inside the browser.** The worker reads the data and
  the print copies of the photos and signatures from object storage before the render. It reads
  many files in parallel. The worker runs in the same cloud region as the storage, so each read
  takes some milliseconds.
- The renderer makes many pages in one render, for example 500 admit cards, and then splits them
  into one PDF for each candidate. This is much faster than one render for each candidate.

### 12.4 Admit cards for the candidates (my call: make all of them before the release)

The PRB template sets the layout. The admit cards are made from it before the release, not at the
time of the download:

1. After the allocation lock (§9.6), the super admin starts the admit job for the stage.
2. The worker makes all admit PDFs and stores each one in object storage with its checksum.
3. The candidate summary (§6.4) records the file key and "admit ready".
4. On the release date, the admit and result service checks the login and gives a signed link to
   the PDF, through a CDN. A download is a file transfer only.
5. If the data of one candidate changes after the job, the system makes that admit card again at
   once. If a file is missing, the service makes it at the time of the request and stores it.

Why not at the time of the download: on a release day, many candidates download in the first hours.
A render for each download needs much CPU at the worst time. Admit cards made before the release
also give the same file with the same checksum each time. The VLE prints the same file.

Optional for each drive: a QR code on the admit card with signed data (roll number, application
number, name). The venue staff scan it to check the admit card.

### 12.5 Bulk venue documents for print

The PRB needs printed attendance sheets and other venue documents at each venue on the exam day.

1. After the allocation lock, the super admin starts a bulk job for a stage. The job uses the
   locked allocation data.
2. The worker splits the job into one task for each venue.
3. Each task reads the candidates of the venue in the order of room and roll number. It reads the
   print copies of the photos and signatures in parallel. It renders each document of the venue:
   attendance sheet for each room, seating plan, door list, venue summary.
4. The task stores the PDFs in object storage, in a folder for each drive, stage, district and
   venue. It records the page count, the checksum and the template version.
5. When all tasks are complete, the worker makes one ZIP for each district and a manifest with the
   checksum of each file.
6. The admin console shows the progress for each venue. A failed task runs again. One venue can be
   made again alone.
7. If the allocation of a venue changes after the job, the system makes the documents of that venue
   again and marks the old files as replaced. It keeps the old files for the audit.
8. The PRB admin downloads the ZIP files, or gives a time-limited link to the print vendor. The
   audit log records each job, each download and each link.

### 12.6 Speed estimates (to be measured)

These are estimates. The builder measures them in a test before release 2.

| Work                                         | Size                                                | Estimate                                                                                          |
| -------------------------------------------- | --------------------------------------------------- | ------------------------------------------------------------------------------------------------- |
| Print copies to read for a bulk job          | 6 lakh candidates, photo and signature, about 21 GB | A few minutes with 8 workers in the same region                                                   |
| Admit cards, rendered in groups of 500 pages | 6 lakh pages                                        | About 30 to 60 milliseconds for each page: about 5 to 10 CPU-hours, so under 1 hour with 16 cores |
| Attendance sheets                            | About 20 candidates on each A4 page                 | About 30,000 pages for 6 lakh candidates                                                          |

A release-day job for all admit cards starts at least 2 days before the release, and the venue
documents at least 3 days before the exam. The load test of §11.4 includes a bulk job at full size.

## 13. Payment

The payment gateway and the holder of the merchant contract are not known yet.

My call: the code accesses payments through one payment interface with one adapter for each
gateway. The builder makes the first adapter with the test mode of a common gateway. The adapter for
the real gateway comes when the board chooses it. The interface must also allow an offline challan
flow, because the legacy system has one.

Rules for all adapters:

- The server checks each payment response: the hash or signature, the amount against the fee of the
  candidate, and the status from the status API of the gateway.
- The application is complete only after the server check passes. There is no "mark as success"
  step without these checks.
- Each night, the system compares its payments with the settlement file of the gateway and lists
  each mismatch.
- A late or repeated response from the gateway does not make a second payment record.
- The "paid" decision happens in one database transaction with a row lock on the application. It
  is safe to repeat for the same gateway transaction.

**The payment service (decided as a separate service, §5.2).** It holds the merchant keys,
receives the bank callbacks and does the checks above. It keeps the gateway attempts, the raw
responses and the reconciliation records in its own payment database. When a payment passes all
checks, it sends a signed message to the API. The API marks the application as paid in the drive
database and in the candidate summary.

**No lost payment (my call, revision 3).** The payment service writes each verified result to an
outbox table of the payment database, in the same transaction as the payment record. It sends the
signed message again until the API confirms it. The API can be down, and the payment is not lost.
The "paid" step of the API is safe to repeat, so a second message changes nothing.

**Refunds (revision 3).** The reconciliation lists each double payment for one application. The
payment service keeps a refund record for each one: the amount, the gateway transaction, the state,
the person who approved it and the reference of the gateway. A refund needs the approval of a
second person. The refund policy of the board is open item 13. Until the board decides, the system
only lists the double payments.

**The legacy payment service** (`docs/discovery/06-payment-service.md`). The organization has a
shared .NET payment service, `portal-pg-service`, for WBPRB, higher education and WBJEE. It has 6
gateways: BillDesk, HDFC PayU, CCAvenue, SBI ePay, HDFC BillDesk v2 and HDFC Razorpay.

- The new system does not call it, also not during the transition. It needs SQL Server, writes into
  the payment table of the portal, and does not do the checks above: no amount check anywhere, and
  no signature check for HDFC BillDesk v2.
- The builder ports the field mappings, the encryption, the status-API calls and the special cases
  of each gateway into TypeScript adapters. The Razorpay code is the best model.
- The legacy service has no e-Sahaj part. The e-Sahaj adapter is new.
- The legacy drives keep the legacy service.

## 14. Audit log (hard requirement)

1. **The application log.** The API logs each action of each user: candidate, PRB user, PRB admin and
   super admin. Each record holds the user, the role, the action, the object, the old value and the
   new value, the time, the IP address, the device, and the reason or the order number when the
   action needs one.
   **Exceptions (owner decisions of 2026-12-26, review of #158).** These write no event: (a) a read
   by a candidate of the own data, and "Stay signed in" of a candidate; (b) a step before a change,
   for example a code is sent or a code is checked: the last step writes the event. The opening of
   an own uploaded file by a candidate is not an exception: it writes an event (R1-135).
   Also, by the older owner decision of R1-06, the log-in and the log out of a candidate write only
   a line of the service log (README, "Audit actions").
2. **The database log.** Triggers on all data tables write each change to a history table, also when
   a person changes data with SQL. The `pgaudit` extension logs the statements of the SQL logins.
   `pgaudit` is a condition for the go-live (R1-33; owner decision of 2026-12-26, review of #158):
   before it, a read with direct SQL does not show. The table `notification_log` is a log and has
   no normal triggers. An UPDATE or a DELETE of it is recorded with the row ID and the login,
   without the text or the recipient (R1-137).
3. **No change to the log.** The audit tables accept INSERT only. No login can do UPDATE or DELETE
   on them, and this includes the application login. Each record holds a hash of the record before
   it, so a change to an old record is easy to find.
4. **A copy that no one can change.** Each day, the worker service copies the log to write-once
   storage (S3 Object Lock or Azure immutable Blob storage).
   **Hourly anchor (my call, revision 3).** Each hour, the worker service also writes the last
   hash of each audit chain to the write-once storage. A person with the highest database right
   then cannot change rows and calculate the chain again without a mismatch against an anchor.
5. **Retention.** The Board keeps the audit log for 10 years after the end of the recruitment (owner
   decision of 2026-12-24, §19 item 3).

## 15. Load and capacity

Measured in the legacy 2024 season database. This one database served 3 drives with about
2 million applications:

| What          | Total      | Peak day | Peak hour | Peak minute |
| ------------- | ---------- | -------- | --------- | ----------- |
| Registrations | 1,207,370  | 53,189   | 6,815     | 417         |
| Form step 1   | 2,035,570  | 98,170   | 10,970    | 241         |
| Status events | 13,122,418 | 617,387  | 66,546    | 1,401       |
| OTP rows      | 6,733,892  | 607,872  | 136,775   | 2,601       |

- The worst minute is about 45 writes a second. A PostgreSQL server with 8 vCPUs does thousands of
  simple transactions a second.
- The largest OTP peak (607,872 in one day, on 2025-11-10) was after the application period. An
  admit or result release is the probable cause. The admit and result days need the most capacity.

Design rules:

- The API service has no state. More copies start at peak time.
- PgBouncer pools the database connections.
- The SQL team and the reports use a read replica.
- Files go directly to object storage (§12).
- PDFs for a release day are made before the release and given through signed links or a CDN (§12.4).
- The admit and result service reads only the candidate summary and the files (§5.2, §6.4).
- The candidate group and the admin group of the API scale separately (§5.1).
- Redis holds the OTP limits and the rate limits for each mobile number and each IP address.
- The job queues use a separate Redis from the limits and the sessions (my call, revision 3). A
  queue needs the policy `noeviction`, and a bulk job must not slow the logins. The setting
  `REDIS_QUEUE_URL` gives the Redis of the queues. If it is empty, the queues use `REDIS_URL`, as in
  the development stack.
- A business event does not depend on Redis. It is an outbox row in PostgreSQL (§6.4, §13).
- The load test at 3 times the measured peak is a release condition (§11.3).

## 16. Security

The new system must not have any of the legacy problems of 00-summary §5. In particular:

- No dynamic SQL from user input. All queries use parameters.
- Each endpoint checks the login and the permission on the server.
- Passwords are stored as hashes (Argon2id or bcrypt). The password reset uses OTP and the date
  of birth of the candidate (R1-159, owner decision of 2026-12-31).
- OTPs come from a cryptographic random source. The server never sends an OTP back to the browser.
  An OTP expires, has a limit on tries, and is valid one time.
- The text of each SMS and email is saved in `notification_log` of the central database, with the
  full recipient. An OTP is saved with its code in clear, as in the legacy system (owner decision
  D1 of 2026-12-23, after the risk was given). The code of a staff password reset is not saved (owner decision D3 of 2026-12-24). No
  log line, job error, audit event, metric or API answer has the text, the code or the full
  recipient, and the job data in Redis is encrypted.
- Staff search the messages in the admin console. An OTP code shows there only after it ended, and
  each search goes to the audit log (owner decision D2 of 2026-12-23, R1-114). The only exception to the
  rule above is the message search: its answer has the text of a message, and never of a live code.
  As built (R1-114): the permission is `message.search`; the text shows 60 seconds after the end of
  the code; the audit event has the message IDs, and no search text.
- Of all persons, only the database operator can read the text of a live OTP. The login `prb_app` of
  the candidate group and the worker cannot read a message: `prb_app` can insert a row and select only
  the column `job_id`. The login `prb_admin` of the admin group can select the messages, so the query
  of R1-114 hides the text of a live OTP.
- No fixed OTP and no master password.
- No secret in code, in configuration files or in tables (exception: the OTP code in the text of a
  message, owner decision D1). All secrets are in the secret manager of the cloud (Azure Key Vault
  or AWS Secrets Manager).
- The application database login has only the permissions it needs. It is not the owner. The recorder
  has its own login with only the table rights of its task. No service that runs all the time has the
  owner login.
- Error pages show no technical details.
- Aadhaar and the TOTP secret of the staff are encrypted in their columns. The date of birth, the
  category, the mobile number, the e-mail address and the postal address are not, because the search
  and the rules read them: the encryption of the disks (R1-32) and the database rights protect them
  (owner answer Q6 of 2026-12-25, review of #148).

### 16.1 Security perimeter (my calls, revision 3)

- A CDN and a web application firewall (WAF) with DDoS protection are in front of the candidate
  portal, the admin console and the APIs. No container has a public address.
- The admin console and the admin group of the API have their own WAF policy. An IP allow list or a
  VPN for the staff is open item 15.
- The bank callbacks of the payment service come through the WAF, with an allow list of the gateway
  addresses where the gateway gives one.
- PostgreSQL, Redis and the payment database have private network endpoints only. No database has
  a public address.
- The object storage has no public file (§12.1). A browser gets or sends a file only with a signed
  link that expires after a short time, directly or through the CDN. The services read the storage
  through the private network.
- Registration and the OTP request have a bot check: after a limit of requests from one IP address
  or one device, the candidate must pass a CAPTCHA. The limits in Redis stay (§15).
- The system has no separate API gateway product. The load balancer, the WAF and the limits in the
  code do this work.

## 17. Hosting and operations

- Containers for the portal, the admin console, the 2 API groups, the payment service, the OTP and
  notification service, the admit and result service, the worker service, the recorder service and
  the PDF renderers.
- Managed PostgreSQL: Azure Database for PostgreSQL Flexible Server or AWS RDS / Aurora PostgreSQL,
  with high availability and a read replica.
- Managed Redis and object storage of the same cloud.
- Terraform defines the infrastructure. Release 1 builds and tests it for the first cloud only.
  The interfaces keep a later move to the other cloud possible. The state data centre is not a
  target of release 1. (My call.)
- The code accesses files, payments, SMS and email through interfaces, so a change of cloud or of
  provider is a configuration change.
- **Access for the SQL team.** Each person has a personal login. They connect with TLS through a
  VPN or an IP allow list. They query the read replica. Only a few named persons get write access
  to the main database, and `pgaudit` logs each statement that they run.

### 17.1 Reliability and recovery (my calls, revision 3)

- The containers and the managed PostgreSQL run in more than one availability zone. The database
  has automatic failover.
- The managed PostgreSQL has point-in-time recovery. A runbook has the restore steps for the
  central database and for one drive database. The team tests the restore before the first drive
  opens, and then on a schedule.
- The recovery point objective (RPO) and the recovery time objective (RTO) are open item 12. The
  backup settings and the runbooks follow them.
- A second region for disaster recovery is open item 14, because it has a cost.
- Each app sends traces and metrics with OpenTelemetry, and structured logs with the trace
  identifier. The logs, the traces and the metrics go to one monitoring service of the cloud. A log
  line holds no OTP, no password and no Aadhaar number.
- A deployment starts the new version beside the old version. If the health checks or the error
  rate fail, the pipeline goes back to the old version. A database migration must work with the old
  and the new version of the code, so a rollback of the code is always possible.
- The system does not need Kubernetes. A managed container service of the cloud runs the
  containers, for example Azure Container Apps or AWS ECS with Fargate.

## 18. Notifications

SMS and email go through interfaces with one adapter for each provider. The worker service sends
them from the queue. The SMS templates must meet the DLT rules. (My call. The providers are not
chosen yet.)

The worker writes one row of `notification_log` for each message: the time, the channel, the
template, the status, the provider ID, and since R1-113 the subject, the text, the full recipient
and the end time of an OTP (owner decision D1 of 2026-12-23, §16). The rows are for questions of
candidates and for queries. Staff search them in the admin console, where an OTP code shows only
after it ended (owner decision D2, R1-114, permission `message.search`). The retention period is 10 years after the end of the
recruitment (owner decision of 2026-12-24, §19 item 3).

## 19. Open items

| No. | Item                                                                                                                                                         | Who decides                 | Needed for                |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ | --------------------------- | ------------------------- |
| 1   | Payment gateway and merchant contract holder                                                                                                                 | Board                       | Go-live of release 1      |
| 2   | First cloud: Azure or AWS                                                                                                                                    | Project owner               | Start of the build        |
| 3   | Retention period of the audit log and of candidate data. Closed: 10 years after the end of the recruitment (owner decision of 2026-12-24)                    | Board, government rules     | Closed                    |
| 4   | SMS and email providers                                                                                                                                      | Project owner               | Go-live of release 1      |
| 5   | DigiLocker integration                                                                                                                                       | Client                      | Later release             |
| 6   | The first drive and its date                                                                                                                                 | Board                       | Release 1 plan            |
| 7   | Does a candidate see the verification result and the reason? Is there a grievance window?                                                                    | Board                       | Release 2                 |
| 8   | The chain levels for each drive type: are the legacy levels the rule?                                                                                        | Board                       | Release 2                 |
| 9   | Social login or a government single sign-on (MeriPehchaan, DigiLocker)                                                                                       | Client                      | Later release             |
| 10  | The templates for each stage and the list of printed venue documents                                                                                         | Board                       | Release 2                 |
| 11  | The legacy HDFC BillDesk v2 handler does not check the signature. Repair it, and change the secrets of the legacy payment service (`06-payment-service.md`). | Owner of the legacy service | Now, outside this project |
| 12  | The recovery point objective (RPO) and the recovery time objective (RTO)                                                                                     | Board                       | Go-live of release 1      |
| 13  | The refund policy for a double payment                                                                                                                       | Board                       | Go-live of release 1      |
| 14  | A second region for disaster recovery                                                                                                                        | Project owner               | R1-32                     |
| 15  | An IP allow list or a VPN for the admin console                                                                                                              | Board                       | Go-live of release 1      |

## 20. Left to the builder

- The libraries inside the stack: ORM or query builder (it must support one connection for each
  drive database and columns added for each drive), validation library, UI component library, test
  tools.
- The format of the rule expressions, if it meets §8.2: data only, the same result in the browser
  and on the server, with tests.
- The names of tables, services and packages.
- The CI/CD pipeline and the environments.
- The schema of the standard drive database, from the legacy form columns in `docs/discovery/02`.

## 21. Next steps

1. Done: the project owner approved this document. Revision 2 adds the decisions of the second
   discussion.
2. Done: the animated flow document is published, with the Archify diagrams. It shows the data
   flow at each step and where the system stores the data. The teammates of the project owner
   approve it.
3. We write the build plan for release 1.
4. The build starts.

## 22. External review of 2026-12-07: suggestions that the design does not use

The report is in [docs/reviews](../../reviews/2026-12-07-chatgpt-architecture-review.md). The review
used only the architecture diagram.

| Suggestion                                                                     | Decision                                                     | Reason                                                                                                                                                                                                                                                                                                         |
| ------------------------------------------------------------------------------ | ------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| One common database with a drive identifier, partitions and row-level security | Not used. One database for each drive stays (§6.1, decided). | Goal 2 and anti-goal 1. Each drive can have its own typed columns (§6.3). Each drive is a legal record that the board can freeze, restore or archive alone. The SQL team has direct SQL access. A season has 2 to 5 drives. The migrations, the candidate summary and the reporting database answer the costs. |
| The audit log as a separate service                                            | Not used.                                                    | An audit row is in the same database transaction as the change (§14). A separate service gets the event later, and a failure between the 2 steps can lose a row.                                                                                                                                               |
| Azure Service Bus, AWS SQS or RabbitMQ for the business events                 | Not used.                                                    | The cloud-neutral constraint (§3). The outbox rows in PostgreSQL keep each business event safe.                                                                                                                                                                                                                |
| A separate API gateway product                                                 | Not used.                                                    | §16.1.                                                                                                                                                                                                                                                                                                         |
| An external OIDC identity provider for the logins                              | Not used in release 1.                                       | The candidate login is the mobile OTP (§7). The staff login has a second factor (§10). A government single sign-on stays open item 9.                                                                                                                                                                          |
| Python for some services                                                       | Not used.                                                    | One language for the agents and the team (§4.1).                                                                                                                                                                                                                                                               |
