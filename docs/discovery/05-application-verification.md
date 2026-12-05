# 05 — Application verification and allocation

Date of analysis: 2026-12-05. This document is written in ASD-STE100 Simplified Technical English.

Method: read-only reading of the exported database code in `legacy/db_objects/` and read-only SELECT
queries on master tables and aggregate counts. Access: the `prb_reader` login from `.env`,
`ApplicationIntent=ReadOnly`. The analysis did not change data. It did not run a procedure. It did not
copy candidate rows. For transaction tables, this document gives column lists and counts only.

This document adds to [02-database-analysis.md](02-database-analysis.md),
[03-stored-procedure-analysis.md](03-stored-procedure-analysis.md) (section 2.13, `Proc_APILander_R`)
and [04-admin-panel-and-warder-portal.md](04-admin-panel-and-warder-portal.md). It does not repeat them.

**Reference prefixes.** All paths are relative to `legacy/db_objects/db_wbprb_constable_wbp_2024/`.

| Prefix | Path |
|---|---|
| `P/` | `dbo/procedures/` |
| `V/` | `dbo/views/` |
| `F/` | `dbo/functions/` |
| `T/` | `dbo/triggers/` |
| `E/` | `employment/procedures/` |

The verification procedures are the same in all 5 drive databases. The `norm_sha1` values in
`index.csv` are equal for `Proca_ApplicationVerificationSave_IUD`, `Proca_AllocateVerificationSave_IUD`,
`Proca_LockRecordSave_IUD`, `Proca_LockTaskSave_IUD`, `Proca_MilestoneTaskInfoFetch_R`,
`Proca_MilestoneExamCenterAllocateInit_IUD`, `UDF_ValidateTaskStatus` and `T_MilestoneTaskRecordLock_U`.
`Proca_ApplicationVerificationSearch_R` differs only in comments and white space between the 2023 and
2024 copies.

"Inferred" marks a statement that the code suggests but does not prove.

---

## 0. Key findings

1. **The scrutiny module is the `dbo` JSON API.** The client calls `Proc_APILander_R` with an
   operation key (`ApplicationVerification*`, `AllocateVerification*`, `LockRecord*`, `LockTask*`).
   The client UI is not in our sources (`P/Proc_APILander_R.sql:241-331`).
2. **The unit of work is the police station (PS).** A user sees the applications of the PS values in
   the scope of the user. The scope comes from `UsrRoleMap` (district, subdivision or PS, or all). An
   application belongs to the PS of the permanent address of the candidate (`PermPSID`)
   (`V/V_AdminUsrAccess.sql:4-24`, `P/Proca_ApplicationVerificationSearch_R.sql:124-149`, `:196`).
3. **The decision has 4 values.** "No Discrepancy" (`APPROVED`), "Discrepancy" (`REJECTED`),
   "Skipped" (`SKIPPED`) and "Pending" (`PENDING`, the default). A reject needs one reason from
   `employment.DSH_RejRemarks`. There is no free-text remark (`P/Proca_ApplicationVerificationSave_IUD.sql:75-135`).
4. **The approval chain is a chain of PS locks by designation.** The active chain for the 2024 drive is
   ASI → Sub Inspector → DSP → Member Secretary → Super Admin. A level "locks" a PS. The lock passes the
   PS to the next senior level. The senior level can change any decision of a junior level. An unlock
   sends the PS back to the first level (`P/Proca_LockRecordSave_IUD.sql:104-119`,
   `P/Proca_LockRecordSearch_R.sql:96-101`, `:207`, `P/Proca_ApplicationVerificationSearch_R.sql:188-193`).
5. **The final lock is a screen lock (task lock).** The Super Admin locks the task "PWE – Verify
   Application". The lock makes every verification screen read-only. The lock is refused while a
   Pending or Skipped decision exists (`P/Proca_LockTaskSave_IUD.sql:88-94`, `F/UDF_ValidateTaskStatus.sql:22-32`).
6. **The save procedure does not check the lock or the scope.** `Proca_ApplicationVerificationSave_IUD`
   reads `@ReadOnlyFlag` but does not use it. It does not check that the PS of the application is in
   the scope of the user. Only the client enforces these rules (inferred)
   (`P/Proca_ApplicationVerificationSave_IUD.sql:54`, `:91-114`).
7. **The audit is partial.** `ApplicationApprovalLog` keeps one row for each decision (who, when,
   action, reason). It does not keep the old value. `MilestoneTaskRecordLockAudit` keeps each lock
   change of a PS (trigger). The screen lock has no audit table.
8. **2024 numbers.** 1,003,363 applications. All have a final decision: 988,480 "No Discrepancy" and
   14,883 "Discrepancy". 35 users made 1,680,840 decisions from 2024-06-03 to 2025-08-12. All 538 PS
   are locked at Member Secretary level. The task lock was set on 2025-08-19.
9. **Centre allocation is a manual step by PS and gender.** After the lock, a procedure groups the
   approved candidates by home PS and gender. An admin user picks one exam centre for each group.
   No procedure assigns a candidate to a venue or a room. That step is outside the code (inferred)
   (`P/Proca_MilestoneExamCenterAllocateInit_IUD.sql:75-104`, `P/Proca_MilestoneExamCenterAllocateSave_IUD.sql:94-117`).
10. **The count-based "allocate verification" screen was not used in 2024.** `AllocateVerification` has
    0 rows. That screen gives a number of rejected applications to a user for a second check.

---

## 1. Tables of the verification module

### 1.1 Transaction tables

| Table | Purpose | Key columns | Rows (2024) |
|---|---|---|---|
| `dbo.ApplicationApprovalStatus` | The current decision for each application and each milestone task. One row for each (`DataForAdmitId`, `MilestoneTaskMapId`). | `MilestoneTaskMapId`, `DataForAdmitId`, `ApplicationSlNo`, `PermPSID`, `ApplicationStatusId`, `ApplicationStatusUpdatedBy` (user id), `ApplicationStatusUpdatedDesignation`, `ApplicationStatusUpdatedDesignationId`, `ApplicationStatusUpdatedOn`, `ApplicationStatusUpdatedComment` (copy of the reason text), `RejRemarkID`. Also `DistrictId`, `SubDivisionId`, `PoliceStationId` (never filled, see 7.1). | 1,003,363 |
| `dbo.ApplicationApprovalLog` | One row for each save of a decision. | `DataForAdmitId`, `ApplicationSlNo`, `MilestoneTaskMapId`, `Action` (status label), `ApprovedYN`, `RejRemarkID`, `CreatedUsrId`, `CreatedDate` | 1,680,840 |
| `dbo.ApplicationVerification` | The register of applications that were rejected at least one time. It is the pool for the count-based allocation (section 2.3). | `MilestoneTaskMapId`, `ApplicationSLNo`, `RejectedFlag`, `AllocateVerificationId`, `AllocatedUsrId`, `RankIdentifier` (random), `Action`, `Comment` | 15,943 |
| `dbo.AllocateVerification` | One row for each user who gets a count of rejected applications to check again. | `MilestoneTaskMapId`, `AllocatedUsrId`, `AllocatedCount` | 0 |
| `dbo.MilestoneTaskRecordLock` | The lock state of each PS for each milestone task. | `MilestoneTaskMapId`, `DistrictId`, `SubDivisionId`, `PoliceStationId`, `LockedFlag`, `LockedBy`, `LockedDate`, `LockedDesignationId`, `LockedComment` | 538 |
| `dbo.MilestoneTaskRecordLockAudit` | A copy of each update of `MilestoneTaskRecordLock`. The trigger `T_MilestoneTaskRecordLock_U` writes it. | The lock columns, plus names of milestone, task, district, subdivision, PS and designation, `AuditUsrId`, `AuditDate` | 2,866 |
| `dbo.MilestoneTaskScreenLock` | The lock of a full milestone task (all screens of the task). | `MilestoneTaskMapId`, `LockedFlag`, `LockedBy`, `LockedDate`, `LockedDesignationId`, `LockedComment`, `TranReferenceNum`, `ReferenceMemoNum` | 23 |
| `employment.DAT_DataForAdmit` | The candidate record. The search reads the form data, the photo and the signature from it. | `DataForAdmitId`, `ApplicationSLNo`, `PermPSID`, `CropPhotoDataFile`, `CropSignDataFile`, `ApplicationPDFDataFile`, `Rejected`, `RejectedRemarks`, `CenterCode`, `OMRVenueID`, `OMRRollNo` | 1,003,363 |

### 1.2 Masters and configuration

| Table | Purpose | Rows (2024) |
|---|---|---|
| `dbo.ApplicationStatus` | The decision values (section 3.2). | 5 |
| `employment.DSH_RejRemarks` | The rejection reasons (section 3.3). `RejRemarkID`, `RejRemarkDesc`, `RemarkShortform`, `RemarkType`, `ActiveFlag`. | 27 |
| `dbo.Designation` | The rank of a user. A lower `DesignationId` is a more senior rank (section 4.1). | 10 |
| `dbo.Milestone`, `dbo.Task`, `dbo.MilestoneTaskMap` | The stages of a drive, the tasks, and the task of each stage. The scrutiny is task `VERIFICATION` of milestone `OMR_ONE` (PWE), `MilestoneTaskMapId` 2. | 6, 23, 117 |
| `dbo.MilestoneTaskAccess` | The designations that take part in the chain of a milestone task (`ActiveFlag`). | 30 |
| `dbo.AdminRole`, `dbo.RoleTaskMap` | The roles, and the milestone tasks of each role (`ReadOnlyFlag`). | 7, 339 |
| `dbo.UsrRoleMap` | The role of each user, with the scope: `DistrictId`, `SubDivisionId`, `PoliceStationId`. A null value means "all". | 268 |
| `dbo.Usr` | The admin user. `DesignationId`, `SuperUserFlag`. | 115 |
| `dbo.AdminScreen`, `dbo.RoleScreenMap` | Screen rights. Codes `ALLOCATEREC` (allocation), `RECLOCK` (PS lock), `TASKLOCK` (task lock). | |
| `dbo.District`, `dbo.SubDivision`, `dbo.PoliceStation`, `employment.MST_PSSubdDistrict` | The geography of the scope. `MST_PSSubdDistrict` maps the admin PS (`MappedPoliceStationId`) to the PS code of the candidate (`PSID` = `PermPSID`). | 24, 69, 538, 1,193 |

There is no table of check items. The check is one decision with one reason. The reason list is the
only list of rules.

---

## 2. Allocation of applications to users

### 2.1 Scope by geography (the method used in 2024)

1. An admin user gives a role to a user with `AdminUserSave`. The role row has a district, a
   subdivision, a PS, or no value (all) (`P/Proca_AdminUserSave_IUD.sql:127-156`). The procedure refuses
   the same role and scope two times for one user (`:105-118`).
2. The role gives access to milestone tasks through `RoleTaskMap`. The role "Application Verification"
   (`AdminRoleId` 3) has the task `MilestoneTaskMapId` 2.
3. `V_AdminUsrAccess` expands the scope to a list of PS values. A district scope gives all PS of the
   district. A subdivision scope gives all PS of the subdivision (`V/V_AdminUsrAccess.sql:9-15`).
4. The search maps each admin PS to the candidate PS code through `MST_PSSubdDistrict`. It shows only
   the applications with a `PermPSID` in that list (`P/Proca_ApplicationVerificationSearch_R.sql:141-149`, `:196`).

Facts about this method:

- The allocation unit is the PS. The smallest scope is one PS. There is no allocation of single
  applications in this method.
- The scope is not exclusive. Two users with the same PS see the same applications. The last save wins.
- The search needs a district or an application number (`P/Proca_ApplicationVerificationSearch_R.sql:109-116`).
  It returns 20 rows for each page by default (`:45`).
- The scope can change at any time. The admin edits `UsrRoleMap`. There is no history of the scope
  (inferred: no audit table or trigger exists for `UsrRoleMap`).
- The search filter is the permanent-address PS of the candidate. It is not the PS of the exam centre.

### 2.2 Users and scope in 2024

Users with the role task `VERIFICATION` (`UsrRoleMap` joined to `RoleTaskMap`), by scope and designation:

| Scope | Constable (13) | ASI (10) | Sub Inspector (8) | Other ranks |
|---|---|---|---|---|
| One or more PS | 21 users, 120 rows | 9 users, 62 rows | | |
| Subdivision | 19 users, 35 rows | 9 users, 17 rows | | |
| District | 3 users | 2 users | 1 user, 6 rows | |
| All | 8 users | 4 users | 1 user | 1 user each for X, CH, IG, MS, ME, DS, IN |

A user can have more than one scope row. 35 different users saved a decision (section 7.1).

### 2.3 Count-based allocation of rejected applications (`ALLOCATEREC`)

This is a second, optional method. It was not used in 2024 (`AllocateVerification` has 0 rows).

1. Each save of a "Discrepancy" adds the application to `ApplicationVerification` with
   `RejectedFlag` 1. A later "No Discrepancy" sets `RejectedFlag` to 0
   (`P/Proca_ApplicationVerificationSave_IUD.sql:204-237`).
2. A user with the screen `ALLOCATEREC` opens the task. The procedure lists the users who have the
   task in their role (`P/Proca_AllocateVerificationSearch_R.sql:106-121`). It shows the total, the
   rejected, the allotted and the unallotted counts (`:164-192`).
3. The user enters a count for a verifier. The procedure gives that number of unallotted rejected rows
   to the verifier. It uses `SET ROWCOUNT` and no `ORDER BY`. The choice of rows is therefore arbitrary
   (`P/Proca_AllocateVerificationSave_IUD.sql:187-202`).
4. A lower count releases rows from the verifier (`:203-220`). A higher count adds rows. The count
   cannot be more than the unallotted rows (`:125-134`).
5. Delete is not possible. The delete branch tests `RowStateFlag = 'U'` a second time and never runs
   (`:181-185`).
6. The verifier sees the rows with the search category `ALLOTTED`
   (`P/Proca_ApplicationVerificationSearch_R.sql:218-272`).

Re-allocation is possible in both methods: change `UsrRoleMap` (2.1) or change the count (2.3).

---

## 3. The check

### 3.1 What the user sees

`Proca_ApplicationVerificationSearch_R` returns for each application (`:166-193`):

- The application number, name, father, spouse and mother names, marital status, sex, date of birth,
  email, mobile, religion, sub-caste and category (`UR`, `SC`, `ST`, `OBCA`, `OBCB` from `CasteID`).
- A link to the application PDF.
- Links to the cropped photo and the cropped signature. The links use the hard-coded host
  `repserver.applythrunet.co.in` (`:162`, `:175-176`).
- The PS, subdivision and district.
- The current status, the reason text, the name and designation of the last decider, the date.
- `ReadOnlyFlag` (section 4.3).

The user compares the photo and the signature with the form data. There is no list of check items
in the database. The reasons in 3.3 show what the user checks: photo, signature, name against
signature, gender, and a signed form.

### 3.2 The decision values (`dbo.ApplicationStatus`)

| Id | Label | Code | Use |
|---|---|---|---|
| 1 | Pending | `PENDING` | Default. No row is needed (`ISNULL(..., @PendingStatusId)`). |
| 2 | No Discrepancy | `APPROVED` | Accept. `ApprovedYN` = 1. |
| 3 | Discrepancy | `REJECTED` | Reject. A reason is needed. `ApprovedYN` = 0. |
| 4 | Skipped | `SKIPPED` | Postpone. `ApprovedYN` = 1. The task lock is refused while it exists. |
| 6 | Cancelled | `CANCELLED` | Active in the table. The save refuses it (`:75-79`). |

### 3.3 Rejection reasons (`employment.DSH_RejRemarks`, 2024 database)

The reasons are master data, not personal data. "Active" means `ActiveFlag` = 1. The load procedure
sends only the active reasons to the client (`P/Proca_ApplicationVerificationLoad_R.sql:107-115`).

| Id | Reason text | Short | Type | Active |
|---|---|---|---|---|
| 1 | NAME AND SIGNATURE MISMATCH | NSM | O | yes |
| 2 | SIGNATURE UNINTELLIGIBLE | SUI | O | yes |
| 3 | LAST NAME MISMATCH | LNM | O | no |
| 4 | PHOTOGRAPH UNINTELLIGIBLE | PUI | O | no |
| 5 | SIGNATURE IN BLOCK LETTERS | SBL | O | yes |
| 6 | GENDER INCORRECTLY FILLED UP | GIF | O | yes |
| 7 | PHOTOGRAPH NOT UPLOADED | PNU | O | yes |
| 8 | INAPPROPRIATE PHOTOGRAPH UPLOADED | IPU | O | yes |
| 9 | PHOTOGRAPH OF IMPROPER SIZE | PIS | O | no |
| 10 | INCOMPLETE SIGNATURE | ICS | O | yes |
| 11 | MULTIPLE APPLICATIONS SUBMITTED | MAS | O | no |
| 12 | PHOTOGRAPH NOT TO STANDARD | PNS | O | no |
| 13 | TRUNCATED SIGNATURE IMAGE | TSI | O | no |
| 14 | INAPPROPRIATE SIGNATURE UPLOADED | ISU | O | no |
| 15 | LAST NAME NOT MENTIONED | LNN | O | no |
| 16 | UNSIGNED APPLICATION SUBMITTED | UAS | O | yes |
| 17 | UNFAIR MEANS | UFM | O | no |
| 18 | IMPROBABLE CATEGORY | IMC | O | no |
| 19 | NON PAYMENT OF APPLICATION FEES | NPF | O | no |
| 20 | (E-PAYMENT NOT RECEIVED) EPNR | ENRP | F | no |
| 21 | (APPLICATION FORM NOT FILLED UP) APNF | APNF | F | no |
| 22 | (SIGNATURE IN BLOCK LETTERS) SBL | SBL | F | no |
| 23 | (GENDER WRONGLY FILLED UP) GWF | GWF | F | no |
| 24 | (PHOTO NOT TO STANDARD) PNS | PNS | F | no |
| 25 | (DECLARATION NOT SIGNED) DNS | DNS | F | no |
| 27 | CANDIDATURE CANCELLED (FOR ADOPTING UNFAIR MEANS IN PREVIOUS RECRUITMENT DRIVE) | CAN | O | yes |
| 28 | PHOTOGRAPH OF FACE OF THE CANDIDATE IS NOT CLEAR | PFC | O | yes |

11 reasons are active in 2024. The meaning of `RemarkType` `O` and `F` is not in the code. All `F`
rows are inactive. The procedure `employment.DSH_GetRejRemarks` has a `@RejType` parameter but does
not use it. It returns all rows (`E/DSH_GetRejRemarks.sql:1-11`).

### 3.4 What the save records (`Proca_ApplicationVerificationSave_IUD`)

Input: `DataForAdmitId` or `ApplicationSLNo`, `NewApplicationStatusCode`, `RejRemarkID` (`:62-73`).

1. The status code must be `APPROVED`, `REJECTED` or `SKIPPED` (`:75-79`).
2. For a reject, the reason id must exist in `DSH_RejRemarks` (`:127-135`). The procedure does not
   check `ActiveFlag`. An inactive reason id passes (inferred from the code).
3. The procedure copies the reason text into `ApplicationStatusUpdatedComment`. There is no free-text
   remark field. The user cannot add a comment of his own.
4. It reads the name and designation of the user (`:137-142`).
5. It updates or inserts the row in `ApplicationApprovalStatus` (`:146-184`). It writes the status,
   the user id, the designation name and id, the date, the reason text and the reason id.
6. It inserts a row in `ApplicationApprovalLog` (`:186-202`).
7. It updates or inserts the row in `ApplicationVerification` (`:204-237`).
8. It returns the search result for the application (`:242-250`).

The save has no check of the lock state, the read-only flag or the scope of the user (key finding 6).
The client must hide the save button (inferred). A direct API call can change a locked record
(inferred).

---

## 4. The approval chain

### 4.1 Levels and roles

The chain uses `dbo.Designation`. A lower id is a more senior rank. `DesignationId` 1 is the super user
(`P/Proca_LockRecordSearch_R.sql:155`).

| Id | Designation | Code | In the chain of task 2 (`MilestoneTaskAccess.ActiveFlag`) |
|---|---|---|---|
| 1 | Super Admin | X | yes |
| 2 | Chairman | CH | no |
| 3 | IG | IG | no |
| 4 | Member Secretary | MS | yes |
| 5 | Member | ME | no |
| 6 | DSP | DS | yes |
| 7 | Inspector | IN | no |
| 8 | Sub Inspector | SI | yes |
| 10 | ASI | AS | yes |
| 13 | Constable | CN | no |

`Proca_MilestoneTaskAccessFetch_R` creates one inactive row for each designation the first time a task
is opened (`:70-90`). An admin sets `ActiveFlag` with `MilestoneTaskAccessSave` (`P/Proca_MilestoneTaskAccessSave_IUD.sql:84-95`).
The chain is therefore data, not code. Each milestone task can have a different chain.

The procedures find the "next junior level" of a user as the active designation with the smallest id
that is larger than the id of the user (`P/Proca_ApplicationVerificationSearch_R.sql:153-158`,
`P/Proca_LockRecordSearch_R.sql:96-101`). The query uses `ORDER BY DesignationId DESC` and assigns a
variable. SQL Server then keeps the last row, which is the smallest id. This behaviour is not
guaranteed (inferred).

For the 2024 chain this gives:

| User designation | Next junior level | Effect |
|---|---|---|
| Constable (13), ASI (10) | none | First level. Constable is not in the chain but works as a first-level user. |
| Sub Inspector (8) | ASI (10) | |
| DSP (6) | SI (8) | |
| Member Secretary (4) | DSP (6) | |
| Super Admin (1) | MS (4) | |

### 4.2 The lock of a PS passes the work up

1. `LockRecordSearch` (screen `RECLOCK`) needs a district. It creates a lock row with `LockedFlag` 0
   for each PS in the scope of the user that has no row (`P/Proca_LockRecordSearch_R.sql:105-153`).
2. A non-super user sees only the PS rows where the lock designation is the next junior level, or the
   own level. A first-level user sees the rows with no lock (`:199-207`). The super user sees all rows
   (`:155-178`).
3. The list always shows `LockedFlag` as 0 (`:187`). The user sets 1 to lock or 0 to unlock.
4. `LockRecordSave` writes `LockedFlag`, `LockedBy`, `LockedDate`, `LockedDesignationId` and the
   comment "Locked upto <designation>" (`P/Proca_LockRecordSave_IUD.sql:85-87`, `:104-119`).
5. An unlock clears `LockedBy`, `LockedDate`, `LockedDesignationId` and the comment (`:109-112`). The
   PS then has no lock designation. It goes back to the first level (inferred from 2).
6. The lock save does not check that all applications of the PS have a decision. It does not check
   that the junior level locked the PS first. The list filter in step 2 is the only control.

### 4.3 What each level can do on an application

The search computes `ReadOnlyFlag` for each row (`P/Proca_ApplicationVerificationSearch_R.sql:188-193`):

| Order | Condition | Result |
|---|---|---|
| 1 | The task is screen-locked (`MilestoneTaskScreenLock.LockedFlag` = 1). | read-only |
| 2 | The PS is locked and the user has no junior level. | read-only |
| 3 | The PS is locked by a level that is not the next junior level of the user. This includes the own level. | read-only |
| 4 | The status is Pending or Skipped. | editable |
| 5 | The last decider has the same or a more junior designation. | editable (override) |
| 6 | Other cases (a more senior level decided last). | read-only |

So:

- **Approve or reject.** Each level that has the record open can set "No Discrepancy", "Discrepancy"
  or "Skipped".
- **Override.** A senior level can change the decision of a junior level (rule 5). There is no
  separate "confirm" action. A senior who agrees saves the same value again, or only locks the PS.
- **Send back.** There is no send-back of one application. An unlock of the PS sends the full PS back
  to the first level (4.2 step 5).
- **Lock own work.** After a user locks a PS, the user cannot edit it (rule 3). Only the next senior
  level can edit it.

### 4.4 Dashboards of the chain

- `ApplicationVerificationSummary` gives Pending, Skipped, Approved and Rejected counts by district,
  subdivision and PS for the scope of the user (`P/Proca_ApplicationVerificationSummary_R.sql:108-242`).
- `ApplicationVerificationGlobal` gives the same counts for all districts in the scope (`P/Proca_ApplicationVerificationGlobal_R.sql:84-178`).
- `ApplicationVerificationLockData` counts the locked PS for each designation by district,
  subdivision and PS. The designation codes `X`, `CH`, `IG`, `MS`, `ME`, `DS`, `IN`, `SI`, `AS`,
  `CN` are hard-coded (`P/Proca_ApplicationVerificationLockData_R.sql:102-111`).
- `ApplicationVerificationSummaryAssigned` lists the non-super users who have the task in a district,
  subdivision or PS (`P/Proca_ApplicationVerificationSummaryAssigned_R.sql:73-87`).
- `ApplicationVerificationRejectionList` gives the count of rejects for each reason (plus "OTHER" for a
  null reason), and the list of rejected applications. `ViewMode = 'EXPORT'` returns all rows
  (`P/Proca_ApplicationVerificationRejectionList_R.sql:110-166`).

---

## 5. Lock

There are 2 lock tables. Both use the same pattern: one row for each object, `LockedFlag` 0 or 1.

| Lock | Table | Object | Screen | Who | Effect |
|---|---|---|---|---|---|
| Record lock | `MilestoneTaskRecordLock` | one PS for one milestone task | `RECLOCK` | each level of the chain | Passes the PS to the next level (section 4.2). |
| Task lock (screen lock) | `MilestoneTaskScreenLock` | one milestone task | `TASKLOCK` | a user with the screen. In 2024 the Super Admin. | `Proca_MilestoneTaskInfoFetch_R` returns `ReadOnlyFlag` 1. All verification screens become read-only for all users (`P/Proca_MilestoneTaskInfoFetch_R.sql:85-96`). |

Task lock rules (`P/Proca_LockTaskSave_IUD.sql`):

- One task for each save (`:76-80`).
- For milestone `OMR_ONE` and task `VERIFICATION` only, the lock is refused if a Pending or Skipped
  decision exists (`:88-94`, `F/UDF_ValidateTaskStatus.sql:22-32`). The rule does not count the
  applications that have no row in `ApplicationApprovalStatus` (inferred). In 2024 every application
  had a row (section 7.1).
- The lock writes a reference number `<drive code>-<lock id>`, for example `WBPCONS-2024-1`, and the
  memo number from the user (`:96-100`, `:122-133`).
- An unlock is possible. It clears the fields (`:98-99`, `:124-127`). There is no audit row for a task
  lock or unlock.

After the task lock, the data is final for the scrutiny. The next tasks of the milestone use the
approved list (section 8). The task lock does not copy the result into `DAT_DataForAdmit`. The admit
procedure reads `DAT_DataForAdmit.Rejected` and `RejectedRemarks`, not `ApplicationApprovalStatus`
(`E/Get_AdmitDataByApplicationNoONLWT.sql:63`, `:76`, `:104`, `:144-147`). The copy step is not in
the code (gap, section 9).

---

## 6. Logs and audit

| Log | Writer | Content | Old value | New value | Who | When |
|---|---|---|---|---|---|---|
| `ApplicationApprovalLog` | `Proca_ApplicationVerificationSave_IUD:186-202` | one row for each save | no | status label, `ApprovedYN`, reason id | `CreatedUsrId` | `CreatedDate` |
| `ApplicationApprovalStatus` audit columns | same, `:148-157` | the last decision only | no | yes | `ApplicationStatusUpdatedBy`, `ModifiedUsrId` | `ApplicationStatusUpdatedOn` |
| `MilestoneTaskRecordLockAudit` | trigger `T_MilestoneTaskRecordLock_U` (`T/T_MilestoneTaskRecordLock_U.sql:2-36`) | a copy of each updated PS lock row, with names | no (the new row only) | yes | `AuditUsrId` | `AuditDate` |
| `MilestoneTaskScreenLock` | `Proca_LockTaskSave_IUD` | the current state only | no | yes | `LockedBy`, `ModifiedUsrId` | `LockedDate`, `ModifiedDate` |
| `AllocateVerification` | `Proca_AllocateVerificationSave_IUD` | the current count only | no | yes | `CreatedUsrId`, `ModifiedUsrId` | dates |
| `ErrorLog` | `Proc_APILander_R:83`, `:547-560` | the full input and output JSON of each call, if the config flag `AUDIT` is on | | | `UsrId` | `LogDateTime` |

`ApplicationVerificationLog` shows the decision history of one application (`P/Proca_ApplicationVerificationLog_R.sql:83-97`).
Line 53 assigns `@DataForAdmitId = @DataForAdmitId`. The input id is therefore lost. The procedure
works only with the application number. `LockRecordLogFech` shows the lock history of one PS
(`P/Proca_LockRecordLogFech_R.sql:65-76`).

The old value of a decision is not stored. It can be rebuilt from the order of the log rows
(inferred). The reason text is not in the log. The log keeps the reason id only.

---

## 7. Counts (aggregates only)

### 7.1 `db_wbprb_constable_wbp_2024` (WBP Constable 2024, PWE scrutiny, `MilestoneTaskMapId` 2)

**Volume and result.**

| Item | Count |
|---|---|
| Applications (`DAT_DataForAdmit`) | 1,003,363 |
| Rows in `ApplicationApprovalStatus` | 1,003,363. All rows have `CreatedDate` 2024-04-18. A bulk job made a row for each application before the work started (inferred). |
| Final "No Discrepancy" | 988,480 |
| Final "Discrepancy" | 14,883 |
| Final Pending or Skipped | 0 |
| Rejected one time and approved later | 1,060 |
| Rows with `DistrictId`, `SubDivisionId` or `PoliceStationId` filled | 0 (only `PermPSID` is filled) |
| PS values (`PermPSID`) with decisions | 534 |
| Decision dates (log) | 2024-06-03 to 2025-08-12 |

**Final decision by the designation of the last decider.**

| Designation | No Discrepancy | Discrepancy |
|---|---|---|
| Constable (13) | 586,433 | 6,428 |
| ASI (10) | 397,940 | 3,996 |
| DSP (6) | 4,107 | 4,459 |

**Final rejects by reason.**

| Id | Reason | Count | By Constable | By ASI | By DSP |
|---|---|---|---|---|---|
| 1 | NAME AND SIGNATURE MISMATCH | 5,919 | 2,637 | 1,681 | 1,601 |
| 10 | INCOMPLETE SIGNATURE | 3,890 | 2,365 | 912 | 613 |
| 2 | SIGNATURE UNINTELLIGIBLE | 1,543 | 138 | 435 | 970 |
| 8 | INAPPROPRIATE PHOTOGRAPH UPLOADED | 1,508 | 197 | 592 | 719 |
| 5 | SIGNATURE IN BLOCK LETTERS | 1,370 | 951 | 275 | 144 |
| 28 | PHOTOGRAPH OF FACE OF THE CANDIDATE IS NOT CLEAR | 552 | 99 | 83 | 370 |
| 16 | UNSIGNED APPLICATION SUBMITTED | 47 | 31 | 5 | 11 |
| 7 | PHOTOGRAPH NOT UPLOADED | 35 | 10 | 0 | 25 |
| 27 | CANDIDATURE CANCELLED (UNFAIR MEANS IN PREVIOUS DRIVE) | 19 | 0 | 13 | 6 |

No approved row has a reason id.

**Decision log (`ApplicationApprovalLog`, 1,680,840 rows).**

| Action | Rows |
|---|---|
| No Discrepancy | 1,632,566 |
| Skipped | 31,223 |
| Discrepancy | 17,051 |

| Designation of the user | Log rows | Users |
|---|---|---|
| Constable (13) | 1,124,382 | 23 |
| ASI (10) | 547,661 | 11 |
| DSP (6) | 8,797 | 1 |

| Saves for one application | Applications |
|---|---|
| 1 | 346,116 |
| 2 | 639,706 |
| 3 | 15,086 |
| 4 | 2,251 |
| 5 or more | 204 |

| Different designations that decided one application | Applications |
|---|---|
| 1 | 652,718 |
| 2 | 347,365 |
| 3 | 3,280 |

The most frequent paths (designation id : first 2 letters of the action, in log order) are
`13:No>13:No` (273,425), `13:No>10:No` (225,078), `13:No` (206,735), `10:No` (132,469),
`10:No>13:No` (101,691) and `10:No>10:No` (27,527). Many applications got a second "No Discrepancy" by
the same or another first-level user. A Constable often confirmed the decision of an ASI. The two
first-level ranks worked as peers, not as a chain (inferred).

**Locks.**

| Item | Value |
|---|---|
| PS lock rows (`MilestoneTaskRecordLock`) | 538. All have `LockedFlag` 1 and level Member Secretary. All lock dates are 2025-08-19. |
| PS lock audit rows | 2,866 |
| Lock events by level | ASI 840, Sub Inspector 638, DSP 594, Member Secretary 538 |
| Unlock events | 256 on 180 PS, from 2024-08-28 to 2024-12-03 |
| Lock events, date range | 2024-07-08 to 2025-08-19 |
| Users who did the lock changes | 1 for each level (5 users, with 8 events by the Super Admin) |
| Task lock of `OMR_ONE` / `VERIFICATION` | locked by the Super Admin on 2025-08-19, reference `WBPCONS-2024-1`, memo number set |
| Other task locks | 22 rows, all unlocked |

**Count-based allocation.** `AllocateVerification` 0 rows. `ApplicationVerification` 15,943 rows:
14,883 with `RejectedFlag` 1 and 1,060 with `RejectedFlag` 0. None are allocated.

**Users and units.** 115 admin users. 35 users saved a decision. 24 districts, 69 subdivisions and
538 PS are active. All 268 `UsrRoleMap` rows belong to a role that has the `VERIFICATION` task
(section 2.2).

### 7.2 Other database

The same queries ran on `db_wbprb_silsi_wbp_2024` (WBP SI 2024) and on
`db_wbprb_constable_kp_2024_live` (KP Constable 2024). The masters are the same as in 7.1: the same 5
statuses, the same 27 reasons with the same active flags, the same 10 designations and the same chain
(X, MS, DS, SI, AS active for `MilestoneTaskMapId` 2).

| Item | WBP SI 2024 | KP Constable 2024 |
|---|---|---|
| Applications | 234,977 | 735,134 |
| Final "No Discrepancy" | 232,149 | 724,801 |
| Final "Discrepancy" | 2,828 | 10,328 |
| Final Pending or Skipped | 0 | 0. But 5 applications have no row in `ApplicationApprovalStatus` (735,134 − 735,129). The task-lock check does not see them. |
| Final decision by Constable (A / R) | 146,463 / 1,065 | 547,135 / 3,173 |
| Final decision by ASI (A / R) | 81,225 / 535 | 175,755 / 1,458 |
| Final decision by Sub Inspector (A / R) | 0 / 0 | 0 / 502 |
| Final decision by DSP (A / R) | 4,461 / 1,228 | 1,908 / 5,192 |
| Final decision by Member Secretary (A / R) | 0 / 0 | 3 / 3 |
| Users who decided | 22 (CN 13, AS 8, DS 1) | 33 (CN 21, AS 9, SI 1, DS 1, MS 1) |
| PS values with decisions | 531 | 536 |
| Decision dates | 2024-12-19 to 2025-08-12 | 2024-04-15 to 2025-08-07 |
| Log rows: No Discrepancy / Skipped / Discrepancy | 232,762 / 6,959 / 3,283 | 1,457,863 / 20,924 / 12,714 |
| Applications with 1 save | 227,497 | 2,066 |
| Applications with 2 saves | 6,952 | 713,829 |
| Applications with 3 or more saves | 528 | 19,234 |
| Rejected one time and approved later | 184 | 498 |
| `AllocateVerification` rows | 0 | 0 |
| PS lock rows at Member Secretary level | 538 of 538 | 538 of 539 (1 row unlocked) |
| PS lock audit: lock / unlock events | 2,373 / 0 | 6,856 / 1,190 (unlock on all 538 PS) |
| Task lock of `OMR_ONE` / `VERIFICATION` | 2025-08-13, `WBPSI-2024-1` | 2025-08-20, `KPCONS-2024-1` |

Final rejects by reason:

| Id | Reason | WBP SI 2024 | KP Constable 2024 |
|---|---|---|---|
| 1 | NAME AND SIGNATURE MISMATCH | 864 | 4,207 |
| 10 | INCOMPLETE SIGNATURE | 960 | 2,448 |
| 2 | SIGNATURE UNINTELLIGIBLE | 463 | 1,209 |
| 8 | INAPPROPRIATE PHOTOGRAPH UPLOADED | 306 | 1,004 |
| 5 | SIGNATURE IN BLOCK LETTERS | 123 | 981 |
| 28 | PHOTOGRAPH OF FACE OF THE CANDIDATE IS NOT CLEAR | 96 | 415 |
| 16 | UNSIGNED APPLICATION SUBMITTED | 9 | 34 |
| 7 | PHOTOGRAPH NOT UPLOADED | 5 | 13 |
| 27 | CANDIDATURE CANCELLED (UNFAIR MEANS IN PREVIOUS DRIVE) | 2 | 17 |

In KP Constable 2024 almost every application has 2 saves. A two-person check for each application is
probable (inferred). In WBP SI 2024 most applications have 1 save.

Centre allocation (task 6):

| Item | WBP SI 2024 | KP Constable 2024 |
|---|---|---|
| Groups (PS × gender) | 1,569 (M 971, F 590, T 8) | 710 (M 456, F 254) |
| Candidates in groups | 232,140 | 12,781 |
| Groups with no centre | 0 | 0 |
| Centres (active) | 18 (18) | 5 (3) |
| Venues | 544 | 35 |
| Rooms, room capacity | 7,586, 232,140 | 439, 12,781 |

In WBP SI 2024 the room capacity equals the number of allotted candidates. In KP Constable 2024 the
centre groups hold 12,781 candidates, not the 724,801 approved candidates. The KP data of task 6 is
therefore not the full PWE plan (inferred).

---

## 8. After the lock: admit and centre allocation

### 8.1 Stages and tasks

The milestone `OMR_ONE` (PWE) has these tasks after `VERIFICATION`: `VENUE_UPLOAD`,
`VENUE_ALLOCATION`, `ROOM_UPLOAD`, `ROOM_ALLOCATION`, `ADMIT_UPLOAD`, `SEND_NOTIFICATION`,
`ATTENDANCE_SHEET`, `DESK_SLIP`, `VERIFICATION_SHEET`, `ATTENDANCE_LABEL` (`MilestoneTaskScreenLock`
rows 1-12). The centre and venue procedures use the task `ROOM_ALLOCATION` (`MilestoneTaskMapId` 6)
for their read-only state.

### 8.2 Venue master

1. `MilestoneExamVenuePush` copies centres, venues and rooms from a JSON input into `MilestoneCenter`,
   `MilestoneVenue` and `MilestoneRoom` with `MERGE` on the global ids (`P/Proca_MilestoneExamVenuePush_IUD.sql:94-157`, `:182-335`).
   The global registry `db_wbprb_global` holds the master (02 section 1). The caller of the push is
   not in our sources.
2. A venue has `SupportedGender`, `DefaultCapacity`, the PS, subdivision and district, and the
   location.
3. `MilestoneExamVenueSave` updates room names and capacities. It adds the room capacities to the
   venue and the venue capacities to the centre (`P/Proca_MilestoneExamVenueSave_IUD.sql:128-157`).
4. `MilestoneExamVenueAddSave`, `MilestoneExamVenueListSave` and `MilestoneExamCenterListSave` move
   venues between centres and set them active or inactive.

### 8.3 Centre allocation

1. `MilestoneExamCenterAllocateInit` maps the milestone `OMR_ONE` to the source task `VERIFICATION`
   and the status `APPROVED`. Other milestones are not mapped (`P/Proca_MilestoneExamCenterAllocateInit_IUD.sql:51-60`).
2. It groups the approved candidates by home state, home district, home PS and sex. It writes one row
   with `CandidateCount` for each group into `MilestoneCenterAllocation` (`:75-104`). It adds the
   subdivision from `MST_PSSubdDistrict` (`:106-110`).
3. It runs only one time. If rows exist for the task, it returns with no message (`:66-71`). The
   allocation therefore does not change if a decision changes after the init (inferred).
4. `MilestoneExamCenterAllocateLoad` shows the centres with "Total Capacity" and "Total Allocation"
   (`P/Proca_MilestoneExamCenterAllocateLoad_R.sql:55`).
5. `MilestoneExamCenterAllocateFetch` lists the groups by state, district, subdivision, PS, gender, and
   allotted or not allotted (`P/Proca_MilestoneExamCenterAllocateFetch_R.sql:65-137`).
6. The user picks a centre for selected groups. `MilestoneExamCenterAllocateSave` writes the centre
   id and computes the totals of the centre by gender (`P/Proca_MilestoneExamCenterAllocateSave_IUD.sql:94-117`).

Facts about the logic:

- The allocation is manual. The procedures have no rule for distance, preference or capacity. The
  save does not refuse a group when the centre is full. The user sees the capacity in the list.
- The allocation unit is one PS and one gender. A group is not split. In 2024, 2 PS-gender pairs are
  split over 2 centres (data).
- The candidates do not choose a centre. The home PS decides the group.
- The "other" gender total uses code `O` (`:107`). The groups use code `T` (fetch line 67). The
  "AllocatedOther" total is therefore always 0 (inferred). In 2024, 17 groups with 20 candidates have `T`.
- The procedure that the super admin runs is not marked in the code. Any user with the role task
  can run it (inferred).

### 8.4 Venue, room, roll number and admit

- No procedure in the export assigns a candidate to a venue or a room. `DAT_DataForAdmit.OMRVenueID`
  and `CenterCode` have no writer in the code. The tables `employment.tempPWEAllocationROLL`,
  `tempPWEAllocationROLL_SlgTown` and `TMP_WEAllocationData_03112025` have the columns
  `MileStoneCenterId`, `MilestoneVenueId` and `MilestoneRoomId`. Ad-hoc scripts did the seat
  allocation (inferred).
- `UPDT_GenerateRollNoNew` makes the roll number for each `CenterCode`:
  `OMRCenterRollCode` + a 5-digit serial in the order `RollGenerateOrder`, `OMRRollDistrictID`,
  `RandCode`, for rows with `Rejected <> 'Y'` (`E/UPDT_GenerateRollNoNew.sql:19-53`). The join to
  `ApplicationApprovalStatus` is commented out (`:36`).
- The admit download reads `Rejected`, `RejectedRemarks`, `OMRRollNo` and `OMRVenueID` from
  `DAT_DataForAdmit` (`E/Get_AdmitDataByApplicationNoONLWT.sql:63`, `:76-77`). A rejected candidate
  sees "Rejected - Your Application Form was not properly filled up - Rejection Reason: <text>"
  (`:144-147`).

**2024 centre data.**

| Item | Value |
|---|---|
| Groups (PS × gender) | 2,673: male 1,891 (753,336 candidates), female 765 (235,087), `T` 17 (20) |
| Groups with no centre | 15 (8 male, 7 female) |
| Centres | 68, all active. Total capacity 960,352. Total allocation 960,352. |
| Groups for each centre | 3 to 1,060 |
| Home districts for each centre | 1 to 114 (the home district can be outside the state) |
| Candidates whose centre district name equals the home district name | 592,631 of 960,352 |
| Venues for the task | 329 (`SupportedGender` F 48, M 15, O 266) |
| Rooms for the task | 4,601, room capacity 150,197 |
| Init date, last change | 2025-09-12, 2025-10-18, 1 user |

The room capacity (150,197) is much smaller than the number of candidates. The venue and room tables
of task 6 do not show the full seat plan (inferred).

**2024 candidate flags (`DAT_DataForAdmit`, aggregates).**

| Item | Count |
|---|---|
| `Rejected = 'N'` | 988,426 |
| `Rejected = 'Y'` (all with `RejectedRemarks`) | 14,937 |
| `RejectedRemarks` equal to a reason text of `DSH_RejRemarks` | 14,883 |
| Scrutiny "Discrepancy" and `Rejected = 'Y'` | 14,883 |
| Scrutiny "No Discrepancy" and `Rejected = 'Y'` | 54 (rejected for another cause, inferred) |
| Scrutiny "No Discrepancy" and `Rejected = 'N'` | 988,426 |
| Rows with `CenterCode`, `OMRVenueID` and `OMRRollNo` | 988,443 each. 64 centre codes, 2,266 venue ids. |
| `employment.tempPWEAllocationROLL` | 29,658 rows, 2,199 venues, 63 centres |

The scrutiny result was copied to `DAT_DataForAdmit` with the reason text. 54 more candidates are
rejected there with a text that is not a scrutiny reason. The copy step and the 54 extra rejects are
not in the code. 988,443 candidates have a centre, a venue and a roll number. This is 17 more than the
988,426 not-rejected candidates (inferred: some rejected candidates kept a seat).

---

## 9. Gaps

1. The client UI that calls `Proc_APILander_R` is not in our sources. The screen layout, the photo and
   signature viewer, and the client-side checks are unknown.
2. The server does not enforce the read-only flag, the lock or the scope on save (section 3.4). We do
   not know whether the client or the API layer adds a check.
3. The step that copies the scrutiny result into `DAT_DataForAdmit.Rejected` and `RejectedRemarks` is
   not in the code.
4. The bulk job that made the 1,003,363 rows of `ApplicationApprovalStatus` on 2024-04-18 is not in the
   code.
5. The meaning of `RemarkType` (`O`, `F`) is not documented.
6. The seat allocation (venue, room) and the fill of `CenterCode`, `OMRVenueID`, `OMRCenterRollCode`,
   `RollGenerateOrder` and `RandCode` are not in the code (ad-hoc scripts, inferred).
7. The caller of `MilestoneExamVenuePush` and the source of its JSON are not in our sources.
8. The business rule for who may lock at each level, and whether a level must wait for the junior
   level, is only in the list filter (section 4.2). The owner must confirm the intended rule.
9. The Constable rank is not in the 2024 chain but made most decisions. The owner must confirm whether
   Constables and ASIs are one level.
10. There is no history of the user scope (`UsrRoleMap`) or of the chain configuration
    (`MilestoneTaskAccess`).
11. The selection of the next junior level depends on undocumented SQL Server behaviour (section 4.1).

---

## 10. Notes for the new system (inferred from the findings)

- Keep the PS as the unit of scope. Store the scope with a history.
- Store the chain of levels as data for each stage. Make the "next level" rule explicit.
- Enforce the lock, the level and the scope on the server for each save.
- Keep the reason master with codes. Add an optional free-text remark if the owner needs it.
- Store the old and the new value of each decision.
- Write the final result to the candidate record in the same transaction as the final lock.
- Make the centre allocation repeatable, with a capacity check and a record of each change.
