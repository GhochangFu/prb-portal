# 04 — Admin panel and Warder 2023 portal (legacy WBPRB)

Date of analysis: 2026-12-05. Method: read-only reading of two git clones, `git log` and `git diff`, and a
comparison of the stored-procedure (SP) names with `legacy/db_objects/index.csv`. No database connection
was opened. No PDF, image, archive or Crystal report data was opened. Secrets are given only as file and
line.

This document adds to [00-summary.md](00-summary.md), [01-code-analysis.md](01-code-analysis.md) and
[02-database-analysis.md](02-database-analysis.md). It does not repeat them. The SP logic is analysed in
`03-stored-procedure-analysis.md`.

**Reference prefixes.** All paths are relative to `legacy/`. Short forms:

| Prefix | Path |
|---|---|
| `A/` | `adminpanelwbprb/adminwbprb.applythrunet.co.in/` |
| `AS/` | `adminpanelwbprb/SQL/` |
| `W/` | `portal-wbprb-warder2023/OnlineApplicationWarder_23/` |
| `WS/` | `portal-wbprb-warder2023/SQL/` |
| `P24/` | `portal.wbprb_conssi_2024/OnlineApplicationConstable_24/` |
| `DB/<db>/` | `db_objects/db_wbprb_<db>/employment/procedures/` |

"Inferred" marks a statement that the code suggests but does not prove.

---

## 0. Key findings

1. The admin panel is a separate ASP.NET Web Forms back office. It is not the `dbo` JSON-API back office
   (`Proc_APILander_R`, `dbo.Usr`, `AdminRole`, `Milestone`). It uses `employment.MST_User`,
   `employment.MST_Menu` and `employment.DAT_UserMenu`.
2. One deployment serves one drive database at a time. The developers change `Web.config` to move the
   site to the next drive. Since 2026-11-26 the site points to `db_wbprb_silsi_wbp_2024` (WBP SI 2024).
3. The panel has 3 generations of function:
   - 2019–2024: application-phase reports, bank reconciliation, call centre and helpdesk.
   - 2026-01 to 2026-09: document verification at PMT/PET and interview for WBP Constable 2024.
   - 2026-11: interview marks capture and interview change requests for WBP SI 2024.
4. There is no cut-off, merit, result or selection logic in the panel. The panel stores interview marks
   and sets `IsQualified` (average marks ≥ `MinMarksAllowed`). All selection work stays outside the code
   (see 00-summary §4).
5. 32 of the 124 SP names that the panel calls do not exist in any exported database. The pages that use
   them (user, role and menu management, approvals, some reports, admit SMS) do not work against the
   current databases.
6. Security is weak. Unauthenticated endpoints return candidate personal data (including Aadhaar
   number), a live Google Drive access token, and application receipts. Any logged-in user can run any
   stored procedure by name. Board users can change the marks of any candidate. Candidate PDFs and
   archives are committed to git.
7. The Warder 2023 repository is an older copy of the 2024 portal. 91 of its 102 shared page files are
   identical. Its unique value is the Warder (ExamID 30) and KP SI 2023 (ExamID 31) form rules and the KP
   SI 2023 sub-category capture workflow.

---

# Part A — Admin panel (`adminpanelwbprb`)

## 1. Repository facts

| Item | Value |
|---|---|
| Branch, commits | `master`, 54 commits, 2023-08-30 to 2026-12-05 |
| Remote history | Started in GitLab group `wbprb_2023`, later `wbprb_2024` (merge messages) |
| Authors | Ranadeep Dhar (2023–2024 reports, 2026-01 interview muster), Santanu Santra (2023 issue feedback), Mrinal (2026 verification, marks capture) |
| Tracked files | 372: 54 `.aspx`, 77 `.cs` (including copies such as `*.cs_cons21`, `*.cs_ws20`, `GoogleAuthService.cs1`), 3 `.ashx`, 13 `.rpt`, 7 files in `SQL/` |
| Code size | About 21,300 lines of C#. The largest pages are the 3 marks-capture pages (781 lines each) and the bank CSV pages (760 lines each). |
| Business JS | `A/js/ApplicantDocVerificationReview.js` (139 KB), `ApplicantDocVerificationByInterviewer.js` (87 KB), `ApplicantDocVerification.js` (72 KB), 3 marks-capture scripts (about 50 KB each) |

**Sensitive binary files in the tracked tree (not opened):**

| Location | Count | Size | Content (from the file names) |
|---|---|---|---|
| `A/IntvCons24/` | 10 PDF | 1.04 MB | Interview attendance rolls, testimonials, candidate info of WBP Constable 2024. 5 testimonial names carry an 8-digit number (inferred: application number). |
| `A/IntvLC23/` | 4 PDF | 0.22 MB | Muster sheets made by the marks-capture print (dates 26–29/11/2026). |
| `A/img/IntvNVF2020/`, `A/img/IntvWBCEF20/` | 3 PDF | 0.17 MB | Muster sheets of older drives (2022). |
| `adminwbprb.applythrunet.co.in.rar` (repo root) | 1 | 14.1 MB | Added on 2026-11-26 (`52c9064`). Inferred: a full copy of the deployed site. |
| `adminwbprb.applythrunet.co.in_30082023.rar` (repo root) | 1 | 7.7 MB | Inferred: site copy of 2023-08-30. |
| `A/Bin.rar` | 1 | 1.7 MB | Inferred: the binary folder with `DataAccessHandler.dll`, `Common.dll`, `WebUtility.dll` and Crystal assemblies. |
| `A/Report/*.rpt` | 13 | 1.87 MB | Crystal reports (muster sheets for 6 drives, testimonial, candidate info, score sheet, attendance roll, change-marks status). |

## 2. Architecture

### 2.1 Stack

- ASP.NET Web Forms "Web Site" on .NET Framework 4.8.1. There is no project file and no test.
- jQuery 1.9 and jQuery UI, DataTables, page methods (`[WebMethod]`) called with AJAX.
- Crystal Reports runtime 13.0.2000 (`A/Web.config:31-40`). Reports export PDF files to disk.
- Google Drive for documents (`A/App_Code/GoogleAuthService.cs`), with OAuth refresh tokens read from the
  database (`Get_GoogleAccountByAccID`).
- SMTP and SMS gateway with credentials read from `employment.MST_EmailSMSSettings`
  (`A/App_Code/Utility.cs:56-110`).
- The default document is `log.aspx` (the login page).

### 2.2 Data access

The panel uses 2 data-access paths. Both point to the same database.

| Path | Configuration | Used by |
|---|---|---|
| `DataAccess.DBHandler` from `DataAccessHandler.dll` (no source). Positional parameters, as in the candidate portal (01 §1.5). Started in `A/Global.asax` (`DBHandler.InitializeDB()`). | `<DataBaseDetails>` section with keys `SERVER`, `DATABASE`, `UID`, `PWD` (`A/Web.config:54-79`) | Most pages, reports and page methods |
| `adminwbprb.DbHandler` / `DalBase` (`A/App_Code/DbHandler.cs`, `DalBase.cs`). Plain ADO.NET with named parameters and table-valued parameters (TVP). | `<connectionStrings>` entry `constring` (`A/Web.config:15-19`) | Document-verification DAL, CIS change-request DAL, marks save |

All SPs are in schema `employment`, except `dbo.Get_BoardMembers`. Page code builds no SQL text, with
two exceptions: `A/SendSms.aspx.cs:18`, `A/SendSmsPassword.aspx.cs:18` (fixed text, run with
`GetDirectResult`). The CIS page also lets the browser choose the SP name (see §5).

**One database for each deployment.** `Web.config` holds the drive databases as commented blocks:
`db_wbprb_warder_2023_stage`, `db_wbprb_warder_2023`, `db_wbprb_constable_wbp_2024`,
`db_wbprb_constable_kp_2024_live` and `db_wbprb_silsi_wbp_2024`. The active block is
`db_wbprb_silsi_wbp_2024` on the legacy Azure SQL server (`A/Web.config:17`, `:71-75`). Commit
`415abce` (2026-11-26) moved the site from `db_wbprb_constable_wbp_2024` to `db_wbprb_silsi_wbp_2024`.
This is the same "one copy for each drive" pattern as the candidate portal (00 §2).

**Consequence.** The document-verification SPs exist only in `db_wbprb_constable_wbp_2024`. With the
current `Web.config`, the 4 document-verification pages and the 3 upload handlers fail (inferred from
the SP map in §3.10).

### 2.3 Login, users, roles and menus

| Item | How it works | Evidence |
|---|---|---|
| Login | `Get_LoginCredentials` compares user name and **plain-text password** with `employment.MST_User`. Status 1 = success, 2 = locked (`LockFlag`), 3 = failure. | `A/Log.aspx.cs:48`, `DB/silsi_wbp_2024/Get_LoginCredentials.sql` |
| Login audit | The SP inserts one row in `employment.DAT_AdminUserLog`: IP address (from `X-Forwarded-For`), browser data and the MAC address of the **server** network card (`A/Log.aspx.cs:38-43`). | same |
| Session data | `UserID`, `Name`, `BoardID`, `BoardName`, and the full user row (`A/Log.aspx.cs:58-62`, `A/App_Code/SiteConstants.cs`) |  |
| User types | `MST_User.UserType` selects the landing page only: 1 and 2 → `ApplicantDocVerification.aspx`. 3, 4 and 5 → `welcome.aspx`. Types 4 and 5 are "muster sheet edit" users (an SMS alert to a hard-coded mobile number is commented out). | `A/Log.aspx.cs:63-95`, `:72-79` |
| Board binding | `MST_User.BoardID` binds an interview or PMT/PET board user to one board. Some SPs use it (`Get_CapturedTotSummaryDateWise`). | `DB/silsi_wbp_2024/Get_CapturedTotSummaryDateWise.sql` |
| Marks-edit roles | `employment.DAT_MarksCaptureEditPermission.RoleId`: `E` = may edit locked marks, `V` = view only. | `GetApplicantDataToCaptureMarks.sql`, `check_IsLocked.sql` |
| Menu | `Get_Menu` reads `employment.MST_Menu` joined with `employment.DAT_UserMenu` (menu per **user**, not per role). `A/usercontrol/HMenu.ascx.cs:34-61` builds the menu HTML. | `DB/silsi_wbp_2024/Get_Menu.sql` |
| Page access | There is **no server check** that a user may open a page. The menu only hides links. A user who knows a URL can open any page. | all pages |
| User admin pages | `UserMaster`, `UserTypeMaster` and `MenuAccess` call SPs that do not exist in any database (§3.9). Inferred: users and menus are maintained directly in the database. | §3.10 |

Comparison with the admin tables in 02-database-analysis:

| Table set | Used by this panel | Used by |
|---|---|---|
| `employment.MST_User`, `DAT_UserMenu`, `MST_Menu`, `DAT_AdminUserLog`, `DAT_MarksCaptureEditPermission` | Yes | This panel. `MST_User` is also read by the interview attendance API procedures `dbo.Proca_IntvApplicantData_R` and `dbo.Proca_IntvAttendanceSync_IUD`. |
| `dbo.Usr`, `AdminRole`, `RoleScreenMap`, `AdminMenu`, `Milestone`, `Task`, `MilestoneTaskMap`, `RoleTaskMap`, `MilestoneCenter/Venue/Room` | No | The `dbo` API back office (§6). |
| `db_wbprb_global.GlobalUsr`, `GlobalDriveUsrMap`, `AdminUsrAudit` | No | The `dbo` API back office (inferred). |

### 2.4 Session and authorisation pattern

- Session timeout is 940 minutes (`A/Web.config:44`). `authentication mode="Windows"` is set, but the
  site uses its own session login (`A/Web.config:46`).
- The master page redirects to the login page when the session is empty. It calls
  `Response.Redirect(..., false)`, so the page continues to run (`A/MSCMaster.master.cs:14-17`). Inferred:
  a crafted postback can run a button handler without a session, because `enableEventValidation="false"`.
- Page methods do not pass through the master page. Each method must check the session itself. 33 page
  methods do not do this check (§6).
- No page checks the user type, the role or the board before it returns data or saves data.

### 2.5 Audit

| What | Where |
|---|---|
| Login | `DAT_AdminUserLog` |
| Marks change | Each save copies the old row to `DAT_PmtPetFIT_Hist` before the update (`Save_ApplicantIntvIndividualMarksDetails`). `UpdateBy`, `LockedBy`, `LockedOn` on `DAT_PMTPETFit`. |
| Document verification | `ApprovalStatusUpdatedBy/On`, `INTVApprovalStatusUpdatedBy/On`, `FinalApprovalStatusUpdatedBy/On` on `DAT_ApplicantUploadDoc`, `DAT_ApplicantAddFieldValue`, `DAT_ApplicantUploadMaster`. Only the last value is kept. |
| Interview change request | `InsertedBy/On`, `UpdatedBy/On`, `DeletedBy/On` on `DAT_ApplicantFieldChangeReq` |
| Call centre | `Insert_CallCenter` |
| Other actions | No audit. Reports, downloads, bank uploads and password resets are not logged. |

## 3. Functions by area

The column "DBs" gives the exported databases that contain the SP: `all` = all 5 drive databases,
`WC24` = `constable_wbp_2024`, `SI24` = `silsi_wbp_2024`, `KPSI23` = `kp_silsi_sergent_2023`,
`missing` = in no database. No page passes a hard-coded ExamID. The application reports cover all exams
that the database holds. `CallCenterReport` and `CheckApplicant` let the user select the exam
(`Get_ExamDDL`).

### 3.1 Application-phase reports (2023–2024)

| Page | What it does | SPs | DBs |
|---|---|---|---|
| `AllReports` | Unsubmitted applications by date range and post | `Get_AllReport`, `Get_AdvertisementNo`, `Get_PostDDL` | all |
| `RegistrationStatusReport` | Registration and step status counts | `Get_RegistrationStatus` | all |
| `RegistrationFeesReport` | Fee collection by date | `Get_RegistrationFees` | all |
| `CategoryReport`, `CategoryWiseReport` | Counts by caste category, with summary | `Get_CategoryWiseReport`, `Get_CategoryReportSummary`, `Get_CategoryReport` | all |
| `DistrictWiseCategoryReport`, `...CWR` | District × caste × fee amount | `Get_DistrictCasteWiseReport` (source in `AS/`) | all |
| `DistrictPSWiseSummaryReport` | District, sub-division, police station × ex-servicemen/home guard × exempted category × gender | `Get_DistPSExSrvExemptGender` (source in `AS/`) | all |
| `GenderWiseCategoryReport` | Post × gender × caste | `Get_GenderCasteWiseReport` (source in `AS/`) | all |
| `PostWiseCategoryReport` | Post × caste | `Get_PostCasteWiseReport` | all |
| `PostWiseCategoryReportCWR` | Constable/Warder variant | `Get_PostCasteWiseReportConsWarder` | missing |
| `PostWiseCategoryReportOld` | Old copy, no master page, no session check | `Get_PostCasteWiseReport` | all |
| `PostSMReport` | Post report | `Get_PostReport` | missing |
| `VLEWiseCategoryReport` | Applications made through e-Sahaj VLE kiosks, by VLE and caste | `Get_VLEIDWiseCasteWiseReport` | all |
| `OnlineTranResReport` | Payment gateway responses for one date | `Get_OnlineTranResReport` | all |
| `CallCenterReport` | Call-centre log by exam, mode and dates | `Get_CallCenterReport`, `Get_ExamDDL` | all |
| `WPSTOAList` | Applications that give a W.P.S.T. or O.A. court-case number, up to a date | `Get_WANoOANoSubmittedDetails` (reads `MST_WPSTNo`, `MST_OANo`) | all |
| `AllApplicants` | List of submitted applicants | `Get_AllSubmittedApplicants` | missing |

### 3.2 Payment reconciliation

| Page | What it does | SPs | DBs |
|---|---|---|---|
| `BankCSVDetails` | 1. Upload the bank CSV for challan (offline) payments. The file is saved under `~/BankToWBPRB/` with the client file name (`A/BankCSVDetails.aspx.cs:235-257`). 2. Show bank and application summaries. 3. Load rows into a staging table. 4. For each row, find the application and set the payment as received. | `Insert_BankCSV`, `Get_BankCSV`, `Get_BankCSVY`, `Get_BankCSVSummary`, `Get_AppCSVSummary`, `Get_BankCSVError`, `Get_AppCredentials`, `Update_OfflinePaymentStatus` (`:539-602`) | all |
| `BankCSVDetailsOffline` | Same flow for the offline / e-Sahaj file. Saves under `~/BankToWBPRBOffline/`. | `Insert_BankCSVOffline`, `Get_BankCSVOffline`, `Get_BankCSVYOffline` | all |
| `BankErrorPage` | Rows of the bank file that did not match | `Get_BankCSVError` | all |
| `OffLinePayDetails` | Make the text file of pending challans for the bank. Writes to `~/WBPRBtoBank/`. | `Get_OffLinePayDet`, `Update_BankFileText` | all |
| `FormOffLinePayDetails` | Same for offline forms. Writes to `~/OfflineWBPRBtoBank/`. | `Get_FormOffLinePayDet`, `Update_OfflineBankFileText` | all |

**Short payment and repay.** No admin page handles short payment or repay. `A/App_Code/GoogleDal.cs`
holds copies of the portal methods for the application PDF, the "OtherPay" (repay) PDF and the UB/AB PDF.
No admin page calls them (inferred: copied code). The repay flow is in the candidate portal (01 §2.6.2).

### 3.3 Applicant search and support

| Page | What it does | SPs | DBs |
|---|---|---|---|
| `CheckApplicant` | Call centre search by type (mobile, email, application no. etc.), status and exam. Log the call. Send an email to the candidate through a hard-coded SMTP account. | `Get_ApplicationSearchCallCenterNew`, `Insert_CallCenter`, `Get_ExamDDL` | all |
| `CheckApplicantSahaj` | Same for e-Sahaj VLE applications | `Get_ApplicationSearchSahajCallCenterNew`, `Get_VLEDetailsByVLEID` | all |
| `ChangeSahajPassword` | Reset the password of a VLE operator (stored in plain text) | `Get_VLEDetailsByVLEID`, `Update_PassBySahajUserID` | all |
| `ApplicationReceipt` | Show the application receipt for `?A=<ApplicationID>&E=<ExamID>&U=<ApplicationUserID>`. **No login.** | `Get_ApplicationFormByIDOnline` | all |
| `IssueFeedback` | Helpdesk tickets: search by date and status, reply with optional Google Drive attachment | `Get_TicketStatus`, `Get_SearchTicketInfo`, `Insert_TicketFeebackDetails` | all |

### 3.4 SMS and email

| Page | What it does | Status |
|---|---|---|
| `SendSms` | Sends "application submitted" SMS to all candidates submitted between two dates of **2015** (hard-coded query, `A/SendSms.aspx.cs:18`, `:47`). No login. | Obsolete and dangerous |
| `SendSmsPassword` | Sends candidate **passwords in clear text** by SMS (hard-coded 2015 query, `A/SendSmsPassword.aspx.cs:18`). No login. | Obsolete and dangerous |
| `SendAdmitSms`, `SendAdmitSmsOffline` | Admit SMS by PMT district. The SP does not exist. No login. | Not working |
| `Utility.SendSMS`, `Utility.SendMail` | Direct SMTP and HTTP SMS calls with credentials from `Get_EmailSMSSettings`. The candidate portal uses outbox tables instead (00 §1). | Library |

### 3.5 User management and old modules

| Page | SPs | Status |
|---|---|---|
| `Log`, `login.ashx`, `Logout`, `welcome`, `AdminPanel` | `Get_LoginCredentials` | Working |
| `UserMaster`, `UserTypeMaster` | `Get/Insert/Update/Delete_UserMaster`, `..._UserType`, `Get_EmployeeDdl`, `Get_SectorDdl` | SPs missing |
| `MenuAccess` | `Get_MenuByUser`, `Get_MenuTree` (present), `Insert_MenuAccess`, `Delete_MenuAccessByUser`, `CheckMenuAccessByUser`, `Get_UserDdl` (missing) | Partly missing |
| `AllowEditMasterData`, `EditedMasterData` | `..._AllowMasterData` (IFMS ID / GPF number fields: from another project) | SPs missing |
| `ApproveApplicants` | `Approve_Applicant`, `NotApprove_Applicant`, `Get_DeclarationDetailsById` | SPs missing |
| `testService` | Starts N threads that call the live candidate portal URL. No login. | Load-test tool, must not be deployed |

### 3.6 Document verification (WBP Constable 2024, 2026-01 to 2026-09)

The candidate uploads post-written-test documents in the portal (`MST_DocToUpload`, 02 §3). The panel
checks them in 3 tracks. Each track writes its own status columns on the same rows.

| Track | Page | Who (inferred from names) | Selects by | Status types (`MST_ApprovalStatus.ApprovalStatusTypeID`) | Save SP |
|---|---|---|---|---|---|
| 1. PRB check at PMT/PET | `ApplicantDocVerification` | PRB / RRB (PMT/PET board) users, user types 1–2 | RRB board, PMT/PET date and half (`Get_RRBBoard`, `Get_PMTPETDate`, `Get_PMTPETHalf`) | 2 = applicant status, 1 = document status | `SP_saveAllVerificationDetails` → `ApprovalStatusID` columns |
| 2. Interview board check | `ApplicantDocVerificationByInterviewer` | Interview board user (session `BoardID`) | Interview board, date, half (`Get_IntvBoard`, `Get_IntvDateById`, `Get_IntvHalfByIDDate`) | 4 = applicant, 3 = document | `SP_saveAllVerificationDetailsByInterviewer` → `INTVApprovalStatusID` columns |
| 3. Final review | `ApplicantDocVerificationReview` | Interview admin (`Get_IntvBoardInterviewAdmin`) | Board, date, half | 5 = applicant, 6 = document, 7 = new category documents | `SP_SaveApplicantFinalVerificationDetailsByInterviewAdmin` → `FinalApprovalStatusID` columns |
| 3b. New category documents | same page (2026-08) | PRB | Candidates of the category-change round | 7 | `SP_SaveApplicantNewDocVerificationDetailsByWbprb` → updates `DAT_DataForSubCatCapture` |
| Report | `ApplicantFinalCheckingReport` | Interview admin | Board, date range, final status | 5, 6 | read only (`Get_FinalCheckingStatusList`, `Get_FinalCheckingStatus_Details`), Excel export |

Rules seen in the code:

- The list in track 1 contains candidates with `PrelimSelectYN='Y'`, `Rejected='N'`, `PMTPETFit='Y'`
  (`DB/constable_wbp_2024/Get_ApplicantListForDocVerification.sql`).
- In track 1, a document status of 1 (not set) blocks the save. Status 3 ("not approved", inferred
  label) needs a remark (`A/js/ApplicantDocVerification.js:730-750`).
- Negative statuses shown in red are IDs 1, 3, 4, 5 (PRB) and 9, 11, 12, 13 (interview)
  (`A/js/ApplicantDocVerificationReview.js:1520-1538`). The labels are in the `MST_ApprovalStatus` data,
  which was not read.
- The officer can add a new document on behalf of the candidate (`SP_saveApplicantNewDocument`,
  `DocSlNo` from 20 upwards). The file goes to Google Drive.
- The interviewer prints the candidate testimonial from `Report/Testimonial.rpt` to `~/IntvCons24/`
  (`A/ApplicantDocVerificationByInterviewer.aspx.cs:178-290`).
- A venue upload API (`login.ashx`, `GetApplicantDetails.ashx`, `SubmitDocuments.ashx`) lets a device
  look up a candidate by application number ("QR code") and upload documents to Google Drive
  (`Get_ApplicantDetailsForDocVerificationByInterviewer_Upload`, `Get_GoogleAccountDetailsForINTVDOCUpload`,
  `Update_ApplicantDocumentPathOnINTV`). `A/README.md` describes these handlers as "sample" templates.

### 3.7 Interview reports (Crystal)

| Page | Reports | Output folder |
|---|---|---|
| `INTVReports` | `IntvAttendanceRoll`, `candidateinfo`, `CandidateScoreSheet`. The browser sends the report name (`A/INTVReports.aspx.cs:68`, `:175`). | `~/IntvCons24/<ReportName>/` |
| `ApplicantDocVerificationByInterviewer` | `Testimonial` | `~/IntvCons24/` |
| `MarksCapture*` | `MusterSheet` | `~/IntvLC23/` |
| `MarksUpdationReport` | `ChangeMarksStatus` | `~/IntvWarder19/` (Warder 2019 path) |

`MusterSheet_Cons21`, `_Excise19`, `_NVF`, `_WBCEF`, `_WS` and `Marksheet_WS` are muster sheets of
older drives. No current code loads them. The Crystal engine connects to SQL Server itself with the
`UID`/`PWD` keys from `Web.config` (`A/MarksCaptureWBPSIINTV2024.aspx.cs:617-630`).

### 3.8 Interview marks capture and change requests (2026)

See §4.

### 3.9 Selection logic

There is no cut-off, merit list, result or selection code in this repository. The only decision that
the code makes is `IsQualified` in `Save_ApplicantIntvIndividualMarksDetails` (§4.1).

### 3.10 SP map summary

| Group | Count | Note |
|---|---|---|
| SP names called by active code | 124 | After removal of commented lines |
| Present in all 5 drive DBs | 52 | Application-phase reports, payment, call centre, tickets, login, menu |
| Present only in `constable_wbp_2024` | 25 | Document verification and the upload API |
| Present in `constable_wbp_2024`, `kp_silsi_sergent_2023`, `silsi_wbp_2024` | 12 | Marks capture and CIS change request |
| Present in 2 DBs (`Get_ApprovalStatus`, `Get_PMTPETDate`, `Get_RRBBoard`) | 3 | `constable_wbp_2024`, `kp_silsi_sergent_2023` |
| Missing in all DBs | 32 | User/menu/role admin, approvals, `Get_PostReport`, `Get_PostCasteWiseReportConsWarder`, `Get_AllSubmittedApplicants`, `Get_AdmitSMSDataByPMTDistrict*` |

## 4. Interview marks and change-request workflow (commits of 2026-11-26)

Commits `52c9064` and `415abce` (same content, 2 branches, merged in `a618455` "soved" on 2026-12-05)
added:

- `A/MarksCaptureWBPSIINTV2024.aspx(.cs)` and `A/js/MarksCaptureWBPSIINTV2024.js`. These are copies of
  `MarksCaptureINTV2024`. The only change is that the "Member Inspector" marks column is hidden.
- A new `A/Report/MusterSheet.rpt`.
- `AS/INTV_MissingObjects_db_wbprb_silsi_wbp_2024.sql` (1,131 lines) and `AS/INTV_MissingObjects_Report.md`.
  The script copies the marks-capture and CIS objects from `kp_silsi_sergent_2023` into
  `silsi_wbp_2024`. The export of 2026-12-05 contains these objects in `silsi_wbp_2024`, so the script
  was run (inferred).
- The `Web.config` switch to `db_wbprb_silsi_wbp_2024`.
- 3 muster-sheet PDFs in `A/IntvLC23/` and a 14 MB site archive.

The 3 marks pages are near-identical copies:

| Page | Drive (inferred) | Difference |
|---|---|---|
| `MarksCaptureINTV` | KP SI 2023 (folder name `IntvLC23`) | No board-member list |
| `MarksCaptureINTV2024` | WBP Constable 2024 | Adds `GetBoardMembers` (`dbo.Get_BoardMembers` → `MST_INTVMembers`) |
| `MarksCaptureWBPSIINTV2024` | WBP SI 2024 | Same as `...2024`, Inspector column hidden |

### 4.1 Marks capture

1. The board user logs in. `Get_CapturedTotSummaryDateWise` lists the sessions of the user's board:
   board, venue, date, time, total, captured, absent, lock state.
2. The user opens one session (board, venue, date, time). `check_PreviousDateLocked` blocks the session
   if a session of an earlier date of the same board is not locked.
3. `GetApplicantDataToCaptureMarks` lists the candidates: `IntvSelcted='Y'`, `IntvRejected='N'`,
   `FWERejected='N'`, with the rescheduled board, date, venue and time. The order is caste, then roll
   number.
4. For each candidate the user enters Present/Absent, marks of each board member and a remark. The
   member columns are Chairman, Member Secretary, Member DSP, Member Inspector (hidden for WBP SI),
   Member ADM and Member Minority (`A/App_Code/MarksCaptureINTVModel.cs`).
5. Save (one row or all rows). The **browser** sends the marks and `NoofBoardMember`. The server
   computes total = sum and average = total / `NoofBoardMember` (`A/MarksCaptureWBPSIINTV2024.aspx.cs:262-281`).
6. `Save_ApplicantIntvIndividualMarksDetails` copies the old row to `DAT_PmtPetFIT_Hist`, updates
   `DAT_PMTPETFit`, then sets `IsQualified = 1` if `AverageMarks >= MinMarksAllowed`, else 0.
   `MaxMarksAllowed` and `MinMarksAllowed` come from `DAT_PMTPETFit`. Only the JavaScript checks the
   maximum.
7. Lock (`Lock_CaptureData`): the number of captured plus absent candidates must equal the total. At
   least one row must have marks from 3 or more members. The lock sets `IsLocked`, `LockedBy`,
   `LockedOn`.
8. Print (`PrintCapturedData`): only after the lock. Crystal `MusterSheet.rpt` writes a PDF to
   `~/IntvLC23/<post>_<board>_<venue>_<date>_<time>.pdf` and the browser opens it.
9. A user with `DAT_MarksCaptureEditPermission.RoleId = 'E'` sees only locked sessions and can edit
   them. Role `V` can only view.

Defects seen in the code:

- `Lock_CaptureData` has 5 parameters but the page passes 6 (`OMRPostID`) (`A/MarksCaptureWBPSIINTV2024.aspx.cs:467`).
  The result depends on `DataAccessHandler.dll` (no source).
- `Lock_CaptureData` and `check_IsLocked` filter on `IntvBoardID`, `IntvTime`, `IntvVenueID`. The capture
  list filters on `IntvRescheduleBoardID`, `IntvRescheduleDate`, `IntvRescheduleVenueID`. A rescheduled
  candidate can fall outside the lock (inferred).
- The save SP does not check the lock or the board. The page checks the lock only for the board, venue,
  date and time that the browser sends.

### 4.2 Interview change request (CIS)

1. `INTVCISApplicantDetails`: the board user enters an application number. `SP_INTVCISFieldToShow`
   builds the Candidate Information Sheet with dynamic SQL from the column list in
   `MST_INTVCISField`. `Get_INTVMSTFieldToUpdate` lists the fields that the board may change
   (`MST_IntvFieldToUpdate`, ExamID 33 rows in `silsi_wbp_2024`).
2. For a pick-list field, the page method `GetDropdownList` runs the SP named in
   `MST_IntvFieldToUpdate` (field `FieldDataQuery`). The **browser** sends this name
   (`A/INTVCISApplicantDetails.aspx.cs:215-235`).
3. Final save: `Update_FinalSaveFieldUpdate` with a TVP (`TYP_FieldUpdateChangeReq`) inserts or updates
   rows in `DAT_ApplicantFieldChangeReq` (`A/App_Code/INTVCISApplicantDetailsDAL.cs:41-88`).
4. `ValidateFieldsToUpdate` runs for each request:
   - no rule and `IsDirectRejection = 1` → not allowed ("Direct Rejection Applied")
   - no rule and `IsDirectRejection = 0` → allowed
   - a rule → `EXEC(<ValidationRule> + ' ' + FieldChangeReqID)`. Examples: `ValidateDOBForUpdate`,
     `ValidateCasteForUpdate`, `ValidateSubCasteForUpdate`, `ValidateDEPTForUpdate`.
5. If one request is not allowed, `DAT_PMTPETFit.IsINTVFieldUpdtRejected = 1` and the page shows
   "Candidature of this candidate is cancelled". Otherwise `INTVFieldUpdtRemarks = 'ALLOWED'`.
6. `INTVCISChangeRequest` shows the request log of one application (`Get_IntvFieldChangeReqLog`).

The workflow **records and validates** the requests. No code in this repository writes the new values
into `DAT_DataForAdmit` or `DAT_PMTPETFit` (inferred: a later hand-run SQL step).
`AS/INTV_MissingObjects_Report.md` §4 reports a known defect: `Get_ValidateDOB` in the 2024 databases
needs `@Gender`, but 3 validation SPs call it without it. The DOB, caste and department checks then fail.

### 4.3 Who does what

| Actor | Evidence | Actions |
|---|---|---|
| PRB / RRB board user (user types 1–2) | Landing page, `Get_RRBBoard` | Document check at PMT/PET (track 1). New category documents (track 3b). |
| Interview board user (`MST_User.BoardID`) | `SSN_INT_BOARD_ID`, board filters | Document check at interview (track 2), testimonial print, marks capture, lock, muster print, CIS change requests |
| Board members (Chairman, Member Secretary, DSP, Inspector, ADM, Minority) | Marks columns, `MST_INTVMembers` | They do not log in. The board user enters their marks. |
| Interview admin | `Get_IntvBoardInterviewAdmin` | Final review (track 3), final checking report |
| Marks editor (`RoleId = 'E'`) / viewer (`'V'`) | `DAT_MarksCaptureEditPermission` | Edit or view locked marks |
| Call centre (user type 3, inferred) | `CheckApplicant`, `CallCenterReport` | Search, log calls, send email |

There is no maker-checker step and no chairman approval in the code. The lock is the only control.

## 5. Same back office as the `dbo` API procedures?

**No. This is a different back office.** Evidence:

1. The panel calls no `dbo.Proc*` procedure. It calls only `employment.*` procedures and
   `dbo.Get_BoardMembers` (§3.10).
2. The panel authenticates against `employment.MST_User` (`Get_LoginCredentials`). `Proc_APILander_R`
   authenticates against `dbo.Usr` (`db_objects/db_wbprb_constable_wbp_2024/dbo/procedures/Proc_APILander_R.sql:98`, `:108`).
3. The panel gives menus per user (`DAT_UserMenu`). The API uses roles (`AdminRole`, `Proca_AdminRole*`).
4. The API operation keys cover work that the panel does not do: milestones, exam centre and venue
   allocation, verification allocation, record and task locks, `ChangeRequest*`, image info, master data.
   This matches the "Admin back office" of 00 §4 (venue, room, roll, admit upload, OMR). The client of
   that API is not in any repository that we have.
5. `Proc_APILander_R` has the same create date (2023-08-01) in all 5 drive databases, so it was copied
   with the databases.

One overlap: the interview attendance procedures in `dbo` (`Proca_IntvApplicantData_R`,
`Proca_IntvAttendanceSync_IUD`) read `employment.MST_User.BoardID` to bind a device user to an
interview board. Inferred: the venue biometric app uses the same user table as this panel.
`Get_LoginCredentials` returns `LandingUrl = '/Home/PostWiseCategoryReport'`. Inferred: an MVC variant
of this panel also existed.

## 6. Security and quality issues

Severity: C = critical, H = high, M = medium.

| # | Sev | Issue | Where |
|---|---|---|---|
| 1 | C | Unauthenticated handler returns name, father's name, DOB, gender, caste, **Aadhaar number** and the document list for any application number. CORS allows any origin. | `A/GetApplicantDetails.ashx:15-60` |
| 2 | C | Unauthenticated upload handler. It accepts files for any application number and trusts `LoginUserID` from the form. It writes debug data, including database row values, to `~/Uploads/sample.txt` under the web root. | `A/SubmitDocuments.ashx:34-127` |
| 3 | C | `GetGoogleToken` has no session check. It returns a live Google Drive access token (account 2) and the folder IDs. | `A/ApplicantDocVerificationReview.aspx.cs:243-262` |
| 4 | C | Any logged-in user can run any stored procedure by name: `GetDropdownList` executes the SP name that the browser sends. | `A/INTVCISApplicantDetails.aspx.cs:215-235` |
| 5 | C | Secrets in the repository: drive DB logins with passwords (the same password in several blocks), `machineKey`, SMTP credentials, a commented Google client secret and refresh token, commented DB passwords. The 14 MB and 7.7 MB `.rar` files are inferred to hold more copies. | `A/Web.config:16-18`, `:56-75`, `:29`; `A/CheckApplicant.aspx.cs:230-231`; `A/CheckApplicantSahaj.aspx.cs:232-233`; `A/App_Code/GoogleAuthService.cs1:78-80`; `A/MarksCapture*.aspx.cs:615`, `:633`; `A/ApplicantDocVerificationByInterviewer.aspx.cs:263`, `:281` |
| 6 | C | Candidate PDFs (testimonials with application numbers, attendance rolls, muster sheets) are in git and in web-served folders with predictable names. | §1 table, §3.7 |
| 7 | H | 33 page methods have no session check. They return candidate lists and details for any board, date and application number. | `A/ApplicantDocVerification.aspx.cs:59-126`, `A/ApplicantDocVerificationByInterviewer.aspx.cs:64-132`, `A/ApplicantDocVerificationReview.aspx.cs:61-171`, `A/ApplicantFinalCheckingReport.aspx.cs:58-149`, `A/INTVReports.aspx.cs:47-54` |
| 8 | H | IDOR in marks capture. A board user can save marks for any application number and roll number. The save SP has no board or lock check. The divisor `NoofBoardMember` comes from the browser. | `A/MarksCaptureWBPSIINTV2024.aspx.cs:230-300`, `DB/silsi_wbp_2024/Save_ApplicantIntvIndividualMarksDetails.sql` |
| 9 | H | No role or page authorisation on the server. The menu only hides links. The master page redirect does not stop the page (`Redirect(..., false)`), and event validation is off. | `A/MSCMaster.master.cs:16`, `A/Web.config:48` |
| 10 | H | Plain-text passwords for admin users (`MST_User`) and VLE operators. `SendSmsPassword` sends candidate passwords by SMS. | `Get_LoginCredentials.sql`, `A/ChangeSahajPassword.aspx.cs:165`, `A/SendSmsPassword.aspx.cs:18` |
| 11 | H | Unauthenticated pages: `ApplicationReceipt` (receipt for sequential IDs), `SendSms`, `SendSmsPassword`, `SendAdmitSms*`, `testService` (thread flood against the live portal), `PostWiseCategoryReportOld`. | `A/ApplicationReceipt.aspx.cs:49-60`, `A/testService.aspx.cs:10-47` |
| 12 | H | Path control from the browser: `INTVReports.PrintReport` loads `~/Report/<ReportName>.rpt` and writes to `~/IntvCons24/<ReportName>/`. Bank uploads use the client file name. | `A/INTVReports.aspx.cs:144`, `:175`; `A/BankCSVDetails.aspx.cs:248-257` |
| 13 | H | SQL text stored as data and run with `EXEC`: `MST_INTVCISField` column expressions, `MST_IntvFieldToUpdate.ValidationRule`. A user who can change these masters can run any SQL. | `SP_INTVCISFieldToShow.sql`, `ValidateFieldsToUpdate.sql` |
| 14 | M | Bank files, challan files and Crystal PDFs are written under the web root (`~/BankToWBPRB`, `~/WBPRBtoBank`, `~/IntvCons24`, `~/IntvLC23`). | §3.2, §3.7 |
| 15 | M | `compilation debug="true"`, `customErrors Off`, `validateRequest="false"`, exception text shown in `alert()`. Menu HTML is built without encoding. | `A/Web.config:30`, `:47-48`; `A/usercontrol/HMenu.ascx.cs:48` |
| 16 | M | Crystal Reports 13 runtime with direct SQL logon from the web server. Old, unsupported runtime. 6 report files for drives that ended years ago. | §3.7 |
| 17 | M | Login IP from `X-Forwarded-For` (can be forged). The "MAC address" is the server's. | `A/Log.aspx.cs:24-43` |
| 18 | M | Dead and copied code: `*_cons21`, `*_ws20`, `*_ASI2023`, `GoogleAuthService.cs1`, 3 near-identical marks pages, 32 missing SPs, binary DLLs without source in `Bin.rar`. | §3 |

Recommended actions now (independent of the rewrite): remove the handlers and pages of rows 1–4 and 11
from the server, purge the PDFs and archives from git history, and rotate all credentials of row 5.

---

# Part B — Warder 2023 portal (`portal-wbprb-warder2023`)

## 7. Repository facts

| Item | Value |
|---|---|
| Branch, commits | `master`, 47 commits, 2023-05-23 to 2026-09-04 |
| Authors | Ranadeep Dhar (31), Dhananjoy Manna (10), mrinalkantiseth (6) |
| Files | 800 tracked. `W/` has 117 page and handler files and 55 `App_Code` files. `WS/` has subfolders `ShortPayment_SQL/` (22), `KP_SILSI/` (27), `KP_SLLSI_Sub_CatChange/` (8), `EditPage_Proc/` (30). Also `NEW_SQL_CHANGES/` (7), `azure_scripts/` (4). |
| Phases | 2023-05 to 2023-09: application for Warder 2023 (ExamID 30) and KP SI/LSI/Sergeant 2023 (ExamID 31). 2025-07 to 2026-09: post-application stages of **KP SI 2023 only** (WT admit, sub-category capture, PMT/PET admit, FWE admit with category change, final category change). |
| Relation to 2024 portal | No common commit. The 2024 repository starts on 2024-02-20 as a file copy of this tree (inferred from 91 identical shared files). |
| Active database | `db_wbprb_kp_silsi_sergent_2023` (`W/web.config:17-19`, `:82-86`). The Warder blocks are commented out (`:77-81`, `:87-91`). The deployment is now the KP SI 2023 post-application site. |

**Sensitive binary files (not opened):**

| Location | Count | Size |
|---|---|---|
| `W/AdmitFWE_KP23/`, `W/AdmitPMTPET_KPSILSISER23/`, `W/AdmitWT_KPSILSISER/` | 14 admit PDFs, named `<venue>/<ApplicationSlNo>.pdf` | 0.87 MB |
| `W/ApplicationDoc/` | 7 notice and FAQ PDFs | 3.5 MB |
| `W/OnlineApplicationWarder_23.rar` | 1 | 15.95 MB |
| `W/Report/*.rpt` | 3 (`ConsAdmit`, `PrlimAdmit`, `PrlimAdmit_SILSISERKP23`) | 1.0 MB |
| Removed from the tree by `9c45ed0`, still in history | `Bin.rar` (3.06 MB), `BinKPSISER.rar` (3.02 MB), `OnlineApplicationWarder_23_050823.rar` (11.2 MB) | 17.3 MB |

## 8. Comparison with the 2024 portal (question 6)

- 102 page files exist in both repositories. 91 are byte-identical. 11 differ.
- The identical files include the complete short-payment repay flow (`ApplicationFormWA23RePay.*`,
  `OnlinePGResponseOtherPay.*`, `OnlinePaymentCompletePGOtherPay.*`, `ApplicationCompeteNewPGOtherPay.*`,
  `App_Code/GetDataRepay.cs`, `RepayApplication.cs`, `js/applicantWA23Repay.js`), the UB/AB page
  `GetUBABSI.*`, `Login`, `Signup`, `GetAdmit`, `OTPService.cs`, `SendSMS.cs` and `WS/ShortPayment_SQL/`.
  The 2024 portal already has the repay and UB/AB flows (01 §2.6.2).
- This repository calls 149 distinct SPs. The 2024 portal calls 163. Only 4 are unique to this
  repository. `Get_ValidateApplicantSubCatCapture`, `Validate_SubcategoryApplicationSlNo` and
  `Update_SubCategoryFinalSubmission` exist only in `kp_silsi_sergent_2023`. `Get_SubCategoryList_New` is
  also in the 2024 databases.
- Same name, different signature: `Get_DataByApplicationNoCasteChange` and
  `Update_CategoryChangeReqFinalSubmission` have an extra `@IPAddress` in the KP SI 2023 database.
  `Validate_CategoryChangeRequestApplicationSlNo` has 8 parameters there and 7 in `silsi_wbp_2024`.

File-level differences that matter:

| File(s) | Warder 2023 repository | 2024 repository | Why it matters |
|---|---|---|---|
| `ApplicationFormWA23(.Edit).aspx(.cs)`, `js/applicantWA23*.js` (5.7k and 5.9k lines C#, 12.5k lines JS) | Form for ExamID 30 and 31 | Replaced by `ApplicationFormCons24*`: the same code with 30→32/34 and 31→33 | The 30/31 rules exist only here (§9) |
| `CaptureSubCategory.aspx(.cs)`, `js/CaptureSubCategory.js` | KP SI 2023 OBC sub-category capture | Not present (only `CaptureSubCategoryModel.cs` is reused) | Unique workflow |
| `GetAdmitPMTPET_KPSILSISER23*`, `GetAdmitFWE_KPSILSISER23*`, `js/admitKPFWESILSISER23.js` | KP SI 2023 PMT/PET and FWE admit, with category change and Aadhaar capture before FWE | 2024 equivalents `*_SILSI24`, `*_KPCons24`, `*_Cons24`, `GetAdmitINTV_*` | Same pattern for each drive (01 §2.9) |
| `GetAdmitWT_KPSILSISER.*` | Small differences | 2024 adds an offline application-number path | Minor |
| `GetCategoryChangeSILSI24.*`, `js/CatChangeReqSILSI24.js` | Copied back from 2024 in 2026-09 and retitled for KP SI/LSI/Sergeant 2023 (`W/GetCategoryChangeSILSI24.aspx:255`). Adds IP logging, `SubCatgeoryID`, `Get_SubCategoryList_New`, background OTP. | Original of 2025-10-28 | A page with a 2024 name serves a 2023 drive |
| 2024-only pages | — | `GetApplicationNoByMobile*`, `GetCategoryChangeCons24`, `GetCategoryInfoByApplicationNo`, interview admits, `App_Code/GetAdmint_INTV/PMTPET.cs` | The 2024 portal is a superset |
| `App_Code/ApplicationMaster.cs` | No Aadhaar fields, no data-driven gender fields | Adds `AadharNo`, `GenderID/GenderName/GenderDeclarationYN/ShowGenderText`, `MSPID/MSPName`, `PostType`, `RankOrder`, `Min/MaxDate` | 2024 moved more rules to data |
| `WS/KP_SLLSI_Sub_CatChange/` (8 scripts) | Present | Not present | Rule source for sub-category capture |

## 9. What the rewrite must keep from this repository (question 7)

### 9.1 Warder 2023 (ExamID 30) form rules

All rules are hard-coded in `W/ApplicationFormWA23.aspx.cs`:

| Rule | Line |
|---|---|
| Computer literacy is mandatory. The 2024 form has this rule commented out (`P24/ApplicationFormCons24.aspx.cs:2562-2566`). | `:2516-2521` |
| Minimum qualification is Class X. Class 10+2 is optional, but if the HS board is given, the year and marks are mandatory. | `:2611-2617`, `:2730-2750` |
| The Class X year must be ≥ the birth year and ≤ the current year. The older rule "DOB + 13 years" was relaxed on 31/08/2023 at the request of PRB. | `:2632-2638` |
| Ex-serviceman: the Y/N answer is mandatory. If the answer is not N, the length of service is mandatory. The minimum years come from `Get_ExservicemenMinExpYr` for each ex-serviceman type, exam and state. | `:2389-2417` |
| Departmental employee, previous departmental attempt and PT are not allowed. | `:915-918`, `:2437-2443`, `:4034-4037` |
| Meritorious Sports Person (MSP): the Y/N answer is mandatory. If Y, area, discipline and from/to dates are mandatory. The from-year must be ≥ DOB + 7 years. | `:2884-2915` |
| Fee text: Rs 200 + Rs 20 processing charge. SC/ST of West Bengal pay no fee. Declarations for each drive. | `:116-120`, `:147-170` |

### 9.2 KP SI 2023 (ExamID 31) form rules

| Rule | Line |
|---|---|
| Post option and preference are mandatory. Option `T` needs a second preference. | `:2168-2180` |
| Ex-serviceman and MSP are not allowed. Computer literacy and course fields do not apply. | `:2419-2426`, `:2541-2560`, `:2917+` |
| Class 10+2 and graduation are mandatory. | `:2677-2728` |
| The language for Paper III of the FCCE is mandatory. | `:3916` |
| Departmental employee Y/N is mandatory. Previous-attempt years must be ≥ the graduation year and < the current year. | `:4039-4060` |

### 9.3 Height, chest and female warder

- The repository has **no height or chest field**. This agrees with 00 §3: PMT measures them.
- The gender list comes from data. The fixed Male/Female items are commented out
  (`W/ApplicationFormWA23.aspx:304-346`). Inferred: Warder and Female Warder are two posts, selected by
  gender.
- "Husband name only for a married female" is a client-side rule (`W/js/applicantWA23.js:1506`).

### 9.4 Sub-category capture (KP SI 2023, OBC-A/B candidates who passed the written test)

This is the rule "OBC-A/B who do not confirm become UR and are checked again" (02 §5).

1. The candidate logs in with application number and DOB (`W/CaptureSubCategory.aspx.cs:429-448`,
   `Get_ValidateApplicantSubCatCapture`). Only active, not-rejected rows of `DAT_DataForSubCatCapture`
   can log in.
2. The candidate confirms 2 OTPs (`Update_OTPValueSubCatCapture`, `:697-730`).
3. The candidate selects a sub-category from `MST_SubCategory`, or "Not listed"
   (`Validate_SubcategoryApplicationSlNo`, `:646-653`).
4. A listed sub-category maps to its caste (the same caste or another OBC caste). "Not listed" sets the
   caste to UR (`G`) and runs `Get_ValidateDOB` again. If the candidate is above the UR age limit, the
   page says that the candidature will be rejected
   (`WS/KP_SLLSI_Sub_CatChange/Validate_SubcategoryApplicationSlNo.sql:52-110`).
5. The candidate confirms and submits (`Update_SubCategoryFinalSubmission`, `:671-678`).
6. Each change is copied to `DAT_DataForSubCatCapture_Hist`. The window is hard-coded as 2025-08-02 to
   2025-08-09 in `employment.GetWindowActiveStatus`
   (`WS/KP_SLLSI_Sub_CatChange/GetWindowActiveStatus.sql:13-20`). The rewrite must make the window
   configurable.

### 9.5 FWE admit gate (KP SI 2023)

Before the FWE admit download, the candidate must finish the category/sub-caste change request and give
the Aadhaar number and the Aadhaar-linked mobile number. A regular expression checks the format. The
Verhoeff check is commented out. `Validate_AadhaarNoAadhaarMobile` checks the data
(`W/GetAdmitFWE_KPSILSISER23.aspx.cs:699-720`, `:940-997`). The 2024 FWE pages use the same pattern.

### 9.6 Repay and UB/AB

These flows are already in the 2024 repository with identical files. Keep them as requirements, from 01.

## 10. Latest commits (question 8)

| Commit | Date | Change |
|---|---|---|
| `9c45ed0` "IGNORE AND UNTRACK" | 2026-09-03 | Adds 3 `.rar` files to `.gitignore` and removes them from the tree. The blobs stay in history. |
| `ed3c4e7` "FULL & FINAL CATEGORY UPDATE" | 2026-09-03 | Adds `GetCategoryChangeSILSI24.aspx` (+701 lines), `.aspx.cs` (+752) and `js/CatChangeReqSILSI24.js` (+2,359). These are copies of the WBP SI 2024 category-change page, retitled for KP SI 2023. Changes against the 2024 copy: the client IP (from `X-Forwarded-For`) goes to `Get_DataByApplicationNoCasteChange` and `Update_CategoryChangeReqFinalSubmission`. `SubCatgeoryID` goes to `Validate_CategoryChangeRequestApplicationSlNo`. The page uses `Get_SubCategoryList_New`. The commit also replaces the 16 MB `.rar`. Inferred: this is the last caste-change round of KP SI 2023 before the final result. |
| `826a26b` "Improve OTP async handling and add config for DB connection" | 2026-09-04 | In `W/GetCategoryChangeSILSI24.aspx.cs:628-690`, the OTP SMS and email go out in the background (`HostingEnvironment.QueueBackgroundWorkItem` + `Task.Run`). Errors go to text logs. The email OTP has the same value as the mobile OTP (`:654`). The commit adds a `<connectionStrings>` entry `constring` for `db_wbprb_kp_silsi_sergent_2023` with a SQL login and a plain-text password (`W/web.config:17-19`). |

## 11. Security issues in the Warder repository

| # | Sev | Issue | Where |
|---|---|---|---|
| 1 | C | Credentials in source: DB logins (one password for 3 logins), `machineKey`, scripts that create logins with literal passwords and grant `db_owner`, ZeptoMail key, reCAPTCHA private key. `compilation debug="true"`, `customErrors Off`. | `W/web.config:18`, `:79-80`, `:84-85`, `:89-90`, `:36`, `:37`, `:72`; `portal-wbprb-warder2023/azure_scripts/change_create_user_login_*.sql:3`, `:19`; `W/App_Code/SendEmail.cs:62`, `:195`, `:299`, `:383`; `W/ApplicationFormWA23.aspx.cs:5509-5514` |
| 2 | C | `GetGoogleToken` reads the session but does not check it. It returns a live Google Drive access token. | `W/CaptureSubCategory.aspx.cs:889-907` |
| 3 | H | `Update_FinalSaveValidate` has no session check. It takes `ApplicationSLNo` from the browser and locks the change request of any application. The SP does not check that the OTP was verified. The same code is in the 2024 FWE page (`P24/GetAdmitFWE_SILSI24.aspx.cs:529`). | `W/GetAdmitFWE_KPSILSISER23.aspx.cs:525-538`, `DB/kp_silsi_sergent_2023/Update_CategoryChangeReqFinalSubmission_FWE.sql:27-64` |
| 4 | H | `GenerateOTP(string Data)` replaces the session application number, mobile and email with browser data. The Aadhaar check takes the application number from the browser. | `W/GetAdmitFWE_KPSILSISER23.aspx.cs:665-668`, `:958`, `:997` |
| 5 | H | Either OTP passes, and both OTPs have the same value. This is one factor, not two. | `W/CaptureSubCategory.aspx.cs:724`, `W/GetAdmitFWE_KPSILSISER23.aspx.cs:885`, `W/GetCategoryChangeSILSI24.aspx.cs:743` |
| 6 | H | Admit PDFs under the web root with guessable names `~/<folder>/<VenueID>/<ApplicationSlNo>.pdf`. 14 of them are in git. | `W/GetAdmitFWE_KPSILSISER23Response.aspx.cs:100`, `W/GetAdmitPMTPET_KPSILSISER23Response.aspx.cs:97` |

---

# Part C — Verdict

## 12. Use for the rewrite

| Repository | Use it for | Ignore |
|---|---|---|
| Admin panel | **Requirements for the back office:** the list of application-phase reports (§3.1) and their dimensions (post, caste, gender, district, sub-division, police station, ex-servicemen, exempted category, VLE, court case). The challan reconciliation steps (§3.2). The call-centre and helpdesk functions (§3.3). The 3-track document verification with its status vocabulary (§3.6). The interview workflow: board sessions, member marks, present/absent, `IsQualified` rule, lock order by date, edit/view roles, muster sheet, testimonial, attendance roll, score sheet (§4.1). The interview change-request rules with direct rejection and validation rules (§4.2). The actor list (§4.3). | The code itself. The user, role and menu pages (SPs missing). The 2015 SMS pages, `testService`, `ApproveApplicants`, `AllowEditMasterData`. The old report variants and old Crystal muster sheets. The "sample" upload handlers. The Google Drive and Crystal plumbing. |
| Warder 2023 portal | **Rules and test cases:** the ExamID 30 and 31 form validations (§9.1, §9.2), as test cases for the rule engine for each drive. The Warder computer-literacy and MSP rules. The sub-category capture workflow and its SQL (§9.4). The KP SI 2023 gates before FWE (sub-category, category change, Aadhaar capture). The history of caste-change rounds of KP SI 2023. | Everything that is identical to the 2024 portal (91 files, including repay and UB/AB, already covered by 01). Commented code of older drives (ExamID 13/14/20/21/29). Archives, `.rpt` files, admit PDFs, dated SQL copies. |

The new system must add what both repositories do not have:

- role-based access checked on the server for each action and each board
- one admin identity for all drives, with audit of every change and every download
- a selection engine (cut-off, merit, result), which today is hand-run SQL
- generated documents (muster sheet, testimonial, admit) stored outside the web root, with signed access

## 13. Open questions

1. Where is the client of the `dbo` API back office (`Proc_APILander_R`)? It does venue allocation,
   milestones and verification allocation. It is not in any repository that we have.
2. Where are the Warder 2023 post-application pages (PMT/PET, written, interview)? `warder_2023` holds
   404 code objects in the export (the count of 11 came from a query before the `VIEW DEFINITION`
   grant). Its stage procedures cover the written test only (`Get_WTAdmitData`, `Get_WTVenue*`,
   `Get_WTDeskSlipVenue`, `get_candcnt_assubdiv_logic_omr`). Inferred: the later Warder stages use a
   code base that we do not have, or the shared `GetAdmit.aspx`.
3. Resolved for the WBP Constable 2024 database (read on 2026-12-05). `MST_ApprovalStatus` has 32 rows
   in 7 types:
   - Type 1 `PRB_DOC`: Pending, Checked OK, Checked Not Ok, Required Rechcking-Document to be uploaded at
     RRB, Irrelevant Document Uploaded.
   - Type 2 `PRB_OverAll`: Pending, Completed, Required Rechecking.
   - Type 3 `INTV_DOC`: Pending, Checked And Verified Ok, Checked And Verified Not Ok (inactive), Required
     Re-Upload (upload required), No Valid Document Provided.
   - Type 4 `INTV_OverAll`: Pending, Checked And Verified Ok, May be Rejected, May be Allowed, Allowed By
     Chairman, Rejected By Chairman, Required Re-Upload (upload required).
   - Type 5 `PRB_Review_OrevAll`: Pending, Completed, Completed with Change Requested, Requires
     Re-checking, MSP Recheck.
   - Type 6 `PRB_Review_DOC`: Pending, Approved by PRB, Not Approved by PRB, Document Not Required.
   - Type 7 `PRB_Review_NewDOC`: Pending, Approved by PRB, Not Approved by PRB.

   `MST_IntvFieldToUpdate` has 22 rows for ExamID 34: DOB, Name, FathersName, Caste, SubCaste, minimum
   qualification, rejected under other circumstance, domicile certificate, EWS, EC, CV, Home Guard, NVF
   and ex-servicemen certificates, MSP certificate, Aadhaar number change, accepted as CV / NVF / Home
   Guard / ex-servicemen at RRB, experience at RRB, and Govt. employee. 3 rows reject directly
   (`IsDirectRejection`): minimum qualification, rejected under other circumstance, and domicile
   certificate. Still open: the rows for the WBP SI 2024 database.
4. Which hand-run step applies the accepted interview change requests to the candidate data?
5. Is the admin panel still deployed with the unauthenticated handlers and pages of §6 rows 1–4 and 11?
   If yes, they must be removed now.
6. Source of `DataAccessHandler.dll` (same gap as 00 §6).
