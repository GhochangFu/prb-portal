# 00 — Discovery summary: legacy WBPRB system

Date: 2026-12-05. This document is written in ASD-STE100 Simplified Technical English.

## 0. Sources

| No. | Source | Detail document |
|---|---|---|
| 1 | Candidate portal 2024: GitLab `wbprb_2024/portal.wbprb_conssi_2024`, branch `master`, head `820d814` | [01-code-analysis.md](01-code-analysis.md) |
| 2 | 6 Azure SQL databases from `.env`, login `prb_reader` (read-only) | [02-database-analysis.md](02-database-analysis.md) |
| 3 | 2,632 database code objects, exported to `legacy/db_objects/` | [03-stored-procedure-analysis.md](03-stored-procedure-analysis.md) |
| 4 | Admin panel: GitLab `wbprb_2024/adminpanelwbprb`, branch `master`. Warder 2023 portal: GitLab `wbprb_2023/warder2023/portal-wbprb-warder2023` | [04-admin-panel-and-warder-portal.md](04-admin-panel-and-warder-portal.md) |
| 4b | Application verification (scrutiny), PS allocation, approval chain, lock, centre allocation | [05-application-verification.md](05-application-verification.md) |
| 4c | Legacy payment service `portal-pg-service` (6 gateways, hand-off, signature and amount checks) | [06-payment-service.md](06-payment-service.md) |
| 5 | PRBReports project memory: selection, cut-off, caste-change and roll-number rules, verified against official results in 2026 | — |

All 3 repositories are cloned read-only to `legacy/`. Their push URL is set to `DISABLED`. We did not
change any database. The login `prb_reader` has `db_datareader` and `VIEW DEFINITION`. It has no
EXECUTE permission.

## 1. Components of the legacy system

| Component | Technology | In our sources |
|---|---|---|
| Candidate portal (one copy for each season) | ASP.NET Web Forms, .NET Framework 4.8.1, jQuery 1.9 | Yes: 2024 portal and 2023 portal |
| Admin panel (reports, payment reconciliation, document check, interview marks) | ASP.NET Web Forms, Crystal Reports | Yes |
| Database logic: about 2,383 stored procedures in 6 databases | T-SQL on Azure SQL | Yes: exported |
| `dbo` API back office (`Proc_APILander_R`): venues, milestones, verification allocation | Unknown client | No: only the procedures |
| External payment portal (PayU, BillDesk) | Unknown | No |
| Email and SMS outbox dispatcher | Unknown | No |
| Venue biometric app | Unknown | No |
| Data access DLL (`DataAccessHandler.dll`) | .NET | No: binary only |

The candidate files (photo, signature, certificates, application PDF) are on Google Drive. The email
goes through ZeptoMail. The SMS goes through an Azure-hosted notification API.

## 2. How the legacy system handles drives

| ExamID | Drive | Application window | Fee (Rs.) | Submitted |
|---|---|---|---|---|
| 30 | Warder / Female Warder 2023 | 06–26 Aug 2023 | 200 | 185,018 |
| 31 | KP SI / Sub-Inspectress / Sergeant 2023 | 01–21 Sep 2023 | 250 | 116,252 |
| 32 | KP Constable / Lady Constable 2024 | 01–29 Mar 2024 | 150 | 735,129 |
| 33 | WBP SI (UB) / SI (AB) 2024 | 09 Mar–07 Apr 2024 | 250 | 234,977 |
| 34 | WBP Constable 2024 | 07 Mar–05 Apr 2024 | 150 | 1,003,363 |

1. **One database and one deployment serve one application season.** Drives that are open at the
   same time share them. A drive is one row in `MST_Exam`. Most master tables have an `ExamID` column.
2. **After the application phase, the team copies the season database once for each drive.** Each
   copy gets its own deployment of the portal and of the admin panel. The team changes `web.config`
   by hand to point a deployment at the next drive. `GlobalConfig.EID` holds the active drive of a copy.
3. **Each drive copy has its own copy of the stored procedures.** No active procedure has a
   hard-coded ExamID. The drive differences are inside the copies: window dates, exam dates, server
   paths, admit folder names, marking schemes and certificate dates.
4. **The candidate login is inside each season database.** One login can apply to many drives in one
   season. A candidate must register again in the next season.
5. **`db_wbprb_global` is a registry.** It holds the drive list (`GlobalDrive`), the stage plan of each
   drive (`GlobalMilestone`), the venue and room master, and the field-verification data. It holds no
   candidate account.

### 2.1 Where the drive rules are

| Rule | Where it is |
|---|---|
| Dates: open, close, edit window, reprint, challan, repay | Data: `MST_Exam` |
| Age bands by category, state and gender, with separate bands for ex-servicemen and departmental candidates | Data: `MST_Category`. The check runs in 3 families of `Get_ValidateDOB*` procedures. `MST_Exam.ValidateDOB` selects the procedure name. |
| Fee components and gateways | Data: `MST_Exam`, `MST_PaymentGateway` |
| Fee by category (UR and OBC pay the full fee, SC and ST pay the processing charge only) | Code: C# |
| Sections and fields for each drive (education levels, ex-servicemen, MSP, post options, paper language, previous attempts) | Code: C# and about 200 `ExamID` branches in JavaScript |
| Pick-lists, genders, post options, preview checklist | Data |
| Post-exam documents and extra questions | Data, but as SQL text (`ApplicableFor`) and procedure names that the database runs with `EXEC` |
| Interview field corrections | Data: `MST_IntvFieldToUpdate`, with validation procedure names |
| Instruction text, application PDF and admit-card PDF layouts | Code: 16 admit generators that are almost the same |
| Marking scheme of the OMR tests | Code: procedure copies for each drive |
| Merit list, cut-off, final selection | Not in any code. Operators do them with SQL and Excel. |

## 3. Candidate journey

1. The candidate registers with mobile and email OTP.
2. The candidate logs in and selects a drive.
3. The candidate completes a form with 5 tabs: personal and education, address and other details,
   photo and signature upload with crop, preview checklist, payment.
4. The external payment portal takes the fee. A database trigger then submits the application.
5. The candidate gets a confirmation and the application PDF.
6. An edit window can open. The candidate uses OTP, and the system copies, edits and replaces the form.
7. Category-change windows can open later.
8. The candidate downloads an admit card for each stage: written test, PMT/PET with document upload,
   final written test, interview.

The portal does not record height or chest. The board measures them at PMT/PET.

## 4. Work after the application

The stages are: Application, PWE (OMR test), PMT/PET, FWE or FCCE (OMR test), Interview, Closure.

- **Admin panel:** application reports, bank and challan reconciliation, helpdesk search, SMS
  sending, and document check in 3 tracks (PRB/RRB at PMT/PET, the interview board, the final review).
- **Interview:** a board user enters the marks of each board member and locks each session. A
  candidate qualifies if the average mark is at least `MinMarksAllowed`. Change requests at the
  interview use validation rules from data. One rejected request cancels the candidature.
- **`dbo` API back office:** venue and room upload and allocation, roll numbers, admit data upload,
  OMR upload. We do not have its client code.
- **Selection:** the rules are known and verified (PRBReports). The merit key is total marks, then
  written marks, then Paper I for KP SI, then date of birth (older first). UR seats fill first by merit
  from all candidates. Then SC, ST, OBC and EWS seats fill. Then the horizontal seats fill (Civic
  Volunteer, NVF/Home Guard, EC, MSP, ex-servicemen). Unfilled horizontal seats go back to the vertical
  category. No program in the legacy system does this. Operators write the result with SQL.

## 5. Security problems

**Warning: these problems are in the live system now. They do not wait for the rewrite.**

The 3 problems below are confirmed in the source:

1. **SQL injection.** `employment.Insert_ApplicantDocUpload` puts the client IP address into dynamic
   SQL without escaping. The IP address can come from the `X-Forwarded-For` header. A public admit-card
   page calls this procedure with only the application number and the date of birth.
2. **Personal data without login.** `GetApplicantDetails.ashx` in the admin panel has no session
   check. It returns name, date of birth, caste and Aadhaar number for any application number.
3. **Any procedure from the browser.** The admin page method `GetDropdownList`
   (`INTVCISApplicantDetails.aspx.cs:215-235`) runs the procedure that the browser names.

The detail documents report these problems:

4. Payment: the step `complete-as-success-txn` marks a payment as successful without the hash check.
   No procedure compares the paid amount with the fee. Old BillDesk response pages are still
   deployed, and their key is in `web.config`.
5. OTP: fixed admin OTPs `000000` and `666666` in `Proc_GlobalUsrLogin_IUD`. `Send_OTP` returns the OTP
   to the caller. Two admit pages send the OTP to the browser. The OTP comes from `RAND()`. One correct
   OTP of two is enough.
6. Passwords: candidate and admin-panel passwords are in plain text. The password reset sends a new
   password with no OTP.
7. Secrets in source, configuration and tables: database passwords (`web.config`,
   `GlobalDrive.DriveDBName`), SMTP and SMS passwords, Google OAuth tokens, the payment checksum key,
   the encryption passphrases of `func_Encrypt` and `UDF_GlobalEncrypt`, the ZeptoMail and reCAPTCHA keys.
8. Access control: about 33 admin page methods and most portal page methods have no session check or
   trust the IDs from the browser. The biometric endpoints have no login. A page method gives a live
   Google Drive token to the browser. Uploaded files are public.
9. The admin panel and Warder repositories hold candidate PDFs and site archives in git.
10. The application logins have `db_owner`. `customErrors` is Off.

Actions that the team must do now:

1. Remove the endpoints that have no login, and the old BillDesk pages.
2. Fix `Insert_ApplicantDocUpload`.
3. Rotate all exposed credentials and keys.
4. Remove the candidate PDFs and archives from the git history.

## 6. Problems to solve in the new system

1. **Structure.** The team copies databases for each season and each drive. Candidate identity is not
   shared. The schema drifts between copies. Each new process round adds columns and backup tables.
   No migration history exists.
2. **Rules in 5 places.** The rules are in data, in SQL text inside data, in procedure-name switches, in
   procedure copies and in `ExamID` branches. No rule has a version or a test.
3. **Duplication.** The source has 3 form code files of about 6,000 lines each, 4 JavaScript copies of
   about 13,000 lines, 16 admit generators and 80 dated or backup database objects.
4. **Manual work after the application.** Selection, cut-off, rejection and caste change run as SQL
   that operators write by hand.
5. **Missing parts.** 8 procedures that the portal calls and 32 procedures that the admin panel calls
   are in no database.

## 7. Open items

1. The source of the `dbo` API client, the external payment portal, the outbox dispatcher, the
   biometric app and `DataAccessHandler.dll`.
2. The pages that the Warder 2023 drive uses after the application.
3. The drive advertisements, to compare the configured rules with the official text.
4. The step that applies the accepted interview change requests to the candidate data.

## 8. Decisions for the next step

1. The target stack: backend, frontend, database engine, hosting (Azure or the state data centre).
2. The data model: one central store for identity, profile and drive configuration, with one store
   for each drive or one store with a drive key.
3. Profile reuse: the fields that move from one drive to the next, and the fields that the candidate
   must confirm again.
4. The rule engine: declarative rules for each drive, with versions and test cases. The rules cover
   eligibility, age, fees by category, sections and fields, documents, preview, edit and
   category-change windows.
5. The scope of phase 1: the application only, or also admit cards, the back office and selection.
6. File storage: Google Drive, or object storage with signed URLs.
7. Payment: the external payment portal, or direct gateway integration with verification on the server.
