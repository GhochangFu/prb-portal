# 02 — Database analysis (legacy WBPRB portal)

Date of analysis: 2026-12-05. Access: login `prb_reader` from `.env`, `ApplicationIntent=ReadOnly`,
SELECT on catalog views and master tables only. The analysis did not change data. It did not copy
candidate rows. It examined the transaction tables by column list and row count only.

## 1. Servers and databases

All databases are on one Azure SQL server (the legacy Azure SQL server (host name not in this repository)).

| Database | Drive (GlobalDrive) | Active ExamID (`GlobalConfig.EID`) | Exams present in `MST_Exam` | Tables | Code objects |
|---|---|---|---|---|---|
| `db_wbprb_global` | registry of all drives | — | — | 74 | 3 |
| `db_wbprb_warder_2023` | WARDER-2023 | (none) | 30, 31 | 213 | 11 |
| `db_wbprb_kp_silsi_sergent_2023` | KP-SILSI-2023 | 31 | 30, 31 | 311 | 12 |
| `db_wbprb_constable_kp_2024_live` | KP-Cons-2024 | 32 | 32, 33, 34 | 316 | 19 |
| `db_wbprb_silsi_wbp_2024` | WBP-SILSI-2024 | 33 | 32, 33, 34 | 346 | 13 |
| `db_wbprb_constable_wbp_2024` | WBP-Cons-2024 | 34 | 32, 33, 34 | 361 | 27 |

Application rows for each exam (`employment.DAT_ApplicationForm`, all rows / `SubmittedFlag='Y'`):

| Database | Exam 30 Warder 2023 | Exam 31 KP SI 2023 | Exam 32 KP Cons 2024 | Exam 33 WBP SI 2024 | Exam 34 WBP Cons 2024 |
|---|---|---|---|---|---|
| warder_2023 | 197,179 / 185,018 | 122,014 / 116,252 | | | |
| kp_silsi_sergent_2023 | 197,179 / 185,018 | 122,014 / 116,252 | | | |
| constable_kp_2024_live | | | 763,310 / 735,129 | | |
| silsi_wbp_2024 | | | | 245,627 / 234,977 | |
| constable_wbp_2024 | | | 763,310 / 735,129 | 245,627 / 234,977 | 1,026,633 / 1,003,363 |

### How the legacy system handles drives (the main finding)

1. **One database for each application season, not for each drive.** Drives that open at about the
   same time share one database during the application phase. 2023 = Warder + KP SI. 2024 = KP
   Constable + WBP SI + WBP Constable. `MST_Exam` holds one row for each drive (exam). All master
   tables have an `ExamID` column.
2. **After the application phase, the season database is copied for each drive.** Each copy keeps
   the rows of its own exam (KP Cons and WBP SI copies) for the post-application stages (admit card,
   PMT/PET, written test, interview, final selection). The WBP Constable database is the original
   2024 database. It still holds the application rows of all three 2024 drives. Very large log tables
   have identical row counts across the copies (for example `DAT_ApplicationStatus` 13,122,418, and
   `DAT_SMSOutBox_14032024_Backup` 4,335,342). These counts confirm the copy.
3. **The active drive of a database** is the value of `employment.GlobalConfig` where `UniqueCode='EID'`.
4. **The candidate account is not shared across seasons.** `DAT_ApplicantUser` (login) is inside each
   season database (1,207,370 rows in the 2024 copies). A candidate who applies in 2023 and in 2024
   registers two times. Inside one season, one login can apply to more than one exam.
5. **`db_wbprb_global` is a registry and a store for exam logistics.** It does not store candidates.
   It contains these tables:
   - `GlobalDrive` (18 rows): drive code, name, `LiveFlag`, `CurrentDrive` and `DriveDBName`.
   - `GlobalMilestone` (64 rows): the stage plan of each drive (Application → PWE (OMR_ONE) → PMT/PET →
     FWE (OMR_TWO) → Interview → Closure), with planned and actual dates and input and output counts.
   - `ExamCenter`, `ExamVenue`, `ExamRoom` (57,039), tag maps and `Migrated*` tables: the venue master.
     The drive databases copy it into `MilestoneCenter/Venue/Room`.
   - `Verification*` tables: field verification (attendance and photo check) at the venues. Some of
     these tables have one set for each drive (`_KPSILSI23`, `_LC23`, `_wbpSI24_final`).
   - `GlobalUsr`, `GlobalDriveUsrMap`, `AdminUsrAudit`, `GlobalErrorLog` (407,693).

**Security finding (high):** `GlobalDrive.DriveDBName` stores the full connection string of each drive
database. Each string contains the SQL login name and the password in plain text. Any login that can
read `db_wbprb_global` can read the write-capable credentials of every drive database. `prb_reader` is
one of these logins. This report does not contain the values.

## 2. Schemas and naming

- `dbo`: admin back office (Usr, AdminRole, AdminMenu, Milestone, Task, MilestoneTaskMap,
  MilestoneCenter/Venue/Room, ApplicationApprovalStatus/Log, PoliceStation, SubDivision, District).
- `employment`: candidate side. `MST_*` = masters and drive configuration, `DAT_*` = transactions,
  `Pg*`/`Mst_Pg_*` = payment gateway, `DSH_*` = dashboards, `TMP_*`/`tmp*`/`*_Backup`/`*_<date>` = ad-hoc copies.
- There are many ad-hoc backup and temporary tables (for example `MilestoneRoom_PWE_20261116`,
  `DAT_ApplicationForm_FullBackup_300622`, `DAT_OTPToVerify_appl_admit_bckup`). There is no
  migration history table. Schema changes are applied by hand from `SQL/` and `NEW_SQL_CHANGES/`.
- The schema is different between the copies. For example, the 2023 `MST_Exam` has no `ValidateDOB`,
  `ShowAadhar` or `MinPercentOfMarks` columns. The 2023 `MST_Category` has no `Gender` column.
- Code objects: 2,632 in total (2,383 procedures), with 698 distinct names. On 2026-12-05, the PRB DBA
  granted `VIEW DEFINITION` (no EXECUTE) to `prb_reader`. Then all objects were exported to
  `legacy/db_objects/`, with the secrets masked (see its `README.md`). The active C# code calls 170
  distinct procedures. 162 of them exist in the databases, and 8 do not (old admit-card names).
- The comparison by name found 20 called procedures that differ in all 5 drive databases. The
  object-by-object comparison in
  [03-stored-procedure-analysis.md](03-stored-procedure-analysis.md) (section 3.1) found 49 that differ
  across the 5 drive databases, 28 across the 2024 databases, and 12 between WBP Constable and KP
  Constable. Refer to that section for the details. The same document analyses the procedure logic.
- The code objects contain more secrets (masked in the export):
  - the default passphrase of `func_Encrypt`/`func_Decrypt`. This passphrase protects the
    payment-link tokens.
  - a hard-coded key in `UDF_GlobalEncrypt`/`UDF_GlobalDencrypt` in the global database.

## 3. Drive configuration tables (what is data-driven today)

| Table | Key | What it configures |
|---|---|---|
| `employment.MST_Exam` | ExamID | One row for each drive: names, advertisement no., project no., post, opening and closing date-time, edit-window dates, reprint dates, fee (`ApplicationAmount` 150 / 250 / 200), `BankCharge`, `ProcessingCharge`, `ESahajCharge`, bank account, `DOBAsOn` (age reference date), name of the DOB validation routine (`ValidateDOB`), page names (`FormPageName`, `EditFormPageName`, Sahaj/offline pages), brochure/FAQ/eligibility PDF paths, YouTube how-to link, payment redirect and callback URLs, link expiry (600 s), `ShowEWS`, `ShowAadhar`, `ShowGenderText`, `MaxEditAllowedTimes`, `MinPercentOfMarks`, ticket short code. |
| `employment.MST_Post` | PostID | The post of each exam, the post abbreviation codes for online/Sahaj/offline application numbers, the minimum qualification level (M = Madhyamik, G = Graduate). |
| `employment.MST_PostOption`, `MST_PostOptionPerferenceAllowed` | ExamID, PostOptedID, Gender | Multi-post drives (SI UB / SI AB / Sergeant): the post combinations that each gender can select, and the allowed preferences. |
| `employment.MST_Gender` | ExamID, GenderID | The genders allowed for each exam, the label (Transgender / Third Gender) and the declaration text. |
| `employment.MST_Category` | ExamID, StateID, CasteID, Gender | **Age rules**: MinAge, MaxAge, MaxAge for ex-servicemen (`*Ex`), MaxAge for other-allowed (`*OA`, departmental/home guard etc.), the matching `BornNotBefore`/`BornNotAfter` dates, `AllowedFlag` and `BaseYear`. `AllowedFlag` allows the reserved categories only for West Bengal domicile (1 state Y, 35 states N). The rows repeat for 36 states × 3 genders × categories (1,623 rows). |
| `employment.MST_SubCategory`, `MST_SubCaste` | | Sub-categories / communities (Gorkha, Rajbansi, Garhwali…) for each state and caste. |
| `employment.MST_ExemptedCategory`, `MST_EWSFLag`, `MST_ExServiceHomeGuard`, `MST_SportsQuota`, `MST_SportsQuotaFlag`, `MST_SportsTournament` | ExamID, StateID, CasteID | The horizontal options (EC, EWS, ex-servicemen / home guard / civic volunteer / NVF, sports quota) that each state and caste can get. |
| `employment.MST_PreviewCheckList` | ExamID, FieldName | The fields that the candidate must confirm on the preview page (field ID, label, mandatory flag, allowed flag). In effect, this is a list of form fields for each drive. |
| `employment.MST_DocToUpload` | DocSlNo, ExamID | Documents to upload after the written stage: size range (200–400 KB), MIME types, mandatory flag and stage. **`ApplicableFor` / `ApplicableForAdminView` contain SQL WHERE fragments** (for example `CasteID in ('B','A') and exists(...)`). |
| `employment.MST_AdditionFieldValue` | FieldID, ExamID | More questions with dates (caste-certificate issue date ≥ 01-01-2023, EWS certificate ≥ 01-04-2022). Each question has the name of a validation routine, a SQL `ApplicableFor` fragment and the text that shows on failure. |
| `employment.MST_CasteAllowedCasteAdmit`, `MST_CategoryAllowedEdit`, `MST_PMTPETCasteInitStage`, `MST_PMTPETAdmitDownloadStage` | ExamID | The caste-change matrix (from → to, allowed / newly allowed), and the stage at which each caste starts the admit-download wizard. |
| `employment.MST_IntvFieldToUpdate`, `MST_INTVCISField`, `MST_INTVMembers` | ExamID | Field corrections at interview time: field type, validation routine, data query, direct-rejection flag. The CIS screen columns are **SQL select expressions stored as data**. |
| `employment.MST_PaymentGateway`, `Mst_PgTypes`, `Dat_pgKits_*` | ExamID / Code | Gateways for each exam (BillDesk, HDFC PayU, HDFC CCAvenue, e-Sahaj, PNB challan), with the allowed flag. |
| `employment.MST_EmailSMSSettings`, `MST_SMSTemplates` | | SMTP accounts and the SMS-provider account. **The passwords are in plain text** (masked in this report). |
| `employment.mst_googleApps` | | OAuth client secrets and refresh tokens of the Google accounts that store the uploaded files on Google Drive (plain text). |
| `employment.MST_PaperLanguage`, `MST_SRWLanguage`, `MST_Religion`, `MST_Board`, `MST_UGBoard`, `MST_QualificationBoard`, `MST_Qualification`, `MST_DesiredQualification`, `MST_Institute` | ExamID (some) | Pick-lists. |
| `employment.MST_State`, `MST_District`, `MST_PSSubdDistrict`, `MST_PermPSSubdDistrict`, `MST_SubDivision`, `MST_RailStationDistrict`, `MST_StateStartPin`, `MST_CommissioneratePoliceDistrict` | | Geography and PIN-code rules. |
| `employment.MST_SlangWords` | | Words that are blocked in name fields. |
| `employment.MST_OANo`, `MST_WPSTNo` | | Court-case numbers (old O.A./W.P.S.T. cases) as a pick-list. |
| `employment.GlobalConfig`, `dbo.Config` | UniqueCode | Active exam (`EID`), mode, exam name, capture level, GMT offset 330, 2FA, maintenance and audit flags. `dbo.Config` in the WBP Cons database still shows Drive Code `KPCONS-2022`. This value is from an old copy. |
| `dbo.Milestone`, `Task`, `MilestoneTaskMap`, `RoleTaskMap`, `MilestoneTaskRecordLock`, `MilestoneTaskScreenLock` | | Admin workflow: stages, tasks for each stage (venue upload, room allocation, admit upload, OMR upload, cut-off, merit list, …), role permissions and locks. |
| `employment.MST_ApprovalStatus`, `dbo.ApplicationStatus`, `DSH_RejRemarks` | | Status values for document checks (PRB, RRB/interview, review) and the reasons for rejection at scrutiny. |

### Age rules as configured (examples, West Bengal domicile row)

| Exam | Category | Gender | Min | Max | Max (Ex-SM) | Max (OA) | Born not before | Born not after |
|---|---|---|---|---|---|---|---|---|
| 34 WBP Cons 2024 | UR (G) | M/F | 18 | 30 | 40 | 35 | 1994-01-01 | 2006-01-01 |
| 34 | UR (G) | T | 18 | 33 | 40 | 35 | 1991-01-01 | 2006-01-01 |
| 34 | OBC-A/B/O | M/F | 18 | 33 | 40 | 38 | 1991-01-01 | 2006-01-01 |
| 34 | SC/ST | M/F | 18 | 35 | 40 | 40 | 1989-01-01 | 2006-01-01 |
| 34 | SC/ST | T | 18 | 38 | 40 | 40 | 1986-01-01 | 2006-01-01 |
| 33 WBP SI 2024 | UR | M/F | 20 | 30 | 30 | 35 | 1994-01-01 | 2004-01-01 |
| 33 | OBC | M/F | 20 | 33 | 33 | 38 | 1991-01-01 | 2004-01-01 |
| 33 | SC/ST | M/F | 20 | 35 | 35 | 40 | 1989-01-01 | 2004-01-01 |
| 32 KP Cons 2024 | UR | M/F | 18 | 30 | 33 | 35 | 1994-01-01 | 2006-01-01 |

The reference date `MST_Exam.DOBAsOn` is 2024-01-01. The same rule set is stored two times: as ages
and as dates. The transgender relaxation (+3) is a set of separate gender rows. The relaxation for
departmental employees (SI: max 35, then +5/+3/+3) is in the `*OA` columns.

## 4. Main transaction tables (column lists only)

- `DAT_ApplicantUser`: the login account. Columns: Name, UserName, Email, Mobile, Password, Verified, ApplicationMode, LoginAllowed.
- `DAT_ApplicantProfile`: a profile that the candidate can use again inside the season (personal, address, education, photo/sign links).
- `DAT_ApplicationForm`: one row for each application, with about 230 columns. The row is a flat copy
  of the profile. It also has step flags (`Step1`…`Step5` with dates), fee and payment fields,
  bank-file fields, Google Drive links and metadata JSON for the photo, the signature and the
  application PDF, `CheckSumValue`, post options, EWS and Aadhaar.
- `DAT_ApplicationForm_Edit` (+ `_Hist`): a copy of the form for the edit window (`EditAllowed`,
  `EditStartedOn`, `EditSubmittedOn`, `InitialCasteID`).
- `DAT_ApplicationStatus`: the status history (13 M rows), with `StatusTypeID` → `TYP_Status` (Step 1 … Step 7).
- `DAT_PaymentTrasaction`, `Mst_Pg_Requests`, `Pg_ResponsesBilldesk`, `DAT_BankCSV*`: payment
  attempts, gateway requests and responses, and bank reconciliation files. The triggers
  `TRG_OnlinePaymentResponse*` and `TRG_OnPaymentTransactionUpdate` move the payment state into the form.
- `DAT_OTPToVerify`: OTPs by mobile/email (6.7 M rows). `DAT_SMSOutBox*`, `DAT_EmailOutbox*`: outbound queues.
- `DAT_ApplicantUploadMaster` / `DAT_ApplicantUploadDoc`: the document upload after the exam, with three
  approval tracks (PRB, interview board, final).
- `DAT_DataForAdmit`: a frozen snapshot of the candidate. The admit cards and all later stages use it.
- `DAT_PMTPETFit`: the main record after the application stage. It holds the PMT/PET result, the
  written roll and scores, the interview board and date, the rejection flags, `FinalSelectYN`,
  `FinalSelectCatg` and `FinalSelectRank`.
- `DAT_DataForSubCatCapture`: the caste/category-change rounds. There are several windows, with
  columns for each round: `New*`, `FWE*`, `BfrINTV_*`, `Final*`. Each new round added new columns.
- `DAT_ApplicantFieldChangeReq`: change requests at interview time.
- `DAT_AdmitViewer`, `DAT_AdmitDownloadOpted_*`: logs of admit-card downloads.

## 5. Post-application process (from data and from the PRBReports work)

Stages (`GlobalMilestone`): Application → PWE (preliminary written, OMR) → PMT/PET → FWE (final
written, OMR) → Interview → Closure. Constable drives use PWE and FWE. SI drives use PMT/PET and FCCE.

- **Admit and roll numbers:** the venues and rooms come from the global venue master. Roll number =
  home district/state code + centre code + running number. The number is randomised by category and
  education within the district (WBPRB memo 1963 of 13/11/2026 for KP Cons FWE).
- **Category-change windows:** several rounds (before admit, before the written result, before
  interview, after interview). Each round is a set of new columns in `DAT_DataForSubCatCapture`.
  OBC-A/B candidates who do not confirm become UR. Then the system checks them again against the UR
  age limit.
- **Shortlisting for interview (SI):** the call ratio is set for each post and category (female 2×,
  male 2× or 2.5×). The Board decides the ratio. First, UR candidates are selected from all
  candidates. Then each reserved category is selected from the remaining candidates. All ties at the
  cut-off are included.
- **Final selection:**
  - The merit key is FinalTotalScore desc, written SCORE desc, (Paper I desc for KP SI), DOB asc.
  - The vertical pass fills UR first (migration on merit), then SC/ST/OBC/EWS.
  - The horizontal pass (Civic, NVF/HG, EC, MSP, Ex-servicemen) fills UR-X, then caste-X.
  - Horizontal seats that are not filled go back to the vertical category.
  - The result code is `<cat>-<M|F>[-<sub>]`, or `<cat>-<M|F>-<UB|AB|SER>` for multi-post drives.
  - Multi-post KP SI uses UB first, then merit-first AB + Sergeant.

  These rules were verified against the official results (PRBReports memory:
  `wbpcons-selection-algorithm`, `kpsi-2023-selection-rules`).
- SQL that a person runs by hand writes the results into `DAT_PMTPETFit` (`FinalSelectYN`,
  `FinalSelectCatg`, `FinalSelectRank`). The rejections go into several pairs of flag and reason
  columns. These pairs are different for each stage (`IntvFinalRejectedFlag`,
  `FWERejectStatus`/`FWERejectReasin`, `FWERejected`…).

## 6. Observations for the new design

1. The drive-as-data idea already exists (`MST_Exam` + `ExamID` everywhere). But the system applies
   it only inside one season database. Then the system breaks it, because it copies the database for
   each drive.
2. The rules are stored in three different forms:
   - as columns (age limits, dates, fees)
   - as SQL fragments in data (`ApplicableFor`, `MST_INTVCISField`)
   - as routine names (`ValidateDOB`).

   SQL fragments in data are a risk to security and to maintainability.
3. Each new process round adds columns (`BfrINTV_*`, `Final*`) and backup tables, not rows.
4. The application form is one wide row (about 230 columns). The profile, form, edit and admit tables
   all contain a copy of this row.
5. The tables contain secrets: drive connection strings, SMTP/SMS passwords, Google OAuth refresh tokens.
6. The candidate identity is for one season only. A single candidate portal for all drives must have a
   central store for identity and profile. It must keep the application data of each drive separate.
