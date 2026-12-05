# 01 — Code analysis of the legacy WBPRB online application portal

Source analysed: `legacy/portal.wbprb_conssi_2024/` (solution `OnlineApplicationConstable_24.sln`, web site `OnlineApplicationConstable_24/`).
Date of analysis: 2026-12-05. The analysis was read-only. It did not change any file in the legacy tree.

Conventions in this document:

- Paths are relative to `OnlineApplicationConstable_24/`. The exceptions are paths that start with `SQL/`, `NEW_SQL_CHANGES/`, `azure_scripts/` or `../`.
- Abbreviations: **AF** = `ApplicationFormCons24.aspx.cs`, **AFE** = `ApplicationFormCons24Edit.aspx.cs`, **JS** = `js/applicantCons24.js`, **GD** = `App_Code/GetData.cs`.
- A `file:line` reference points to the line in the original file. The SQL scripts under `SQL/` use UTF-16 LE. Their line numbers match the original files.
- **This document does not show secret values.** For each secret, the document gives only its location. The analysis did not open the PDFs under `Admit*/` and `ApplicationDoc/`, because they can contain personal data of candidates.

---

## 0. Executive summary

- The portal is a classic **ASP.NET Web Forms "Web Site" project**. It has no `.csproj`. The runtime compiles the code from `App_Code/`. The stack is **.NET Framework 4.8.1**, jQuery 1.9, iTextSharp, Crystal Reports 13 and SQL Server on **Azure SQL**.
- **One code base, one database for each drive.** Each deployment points `web.config` at the database of one drive (`db_wbprb_constable_wbp_2024`, `db_wbprb_constable_kp_2024_live`, `db_wbprb_silsi_wbp_2024`, `db_wbprb_warder_2023_stage`, `db_wbprb_warder2022`, ...). Inside a database, `ExamID` (`MST_Exam`) is the key of all data.
- **All data access uses stored procedures.** The code has about 830 `DBHandler.GetResult/Execute` calls with positional parameters, through the external `DataAccessHandler.dll`. Most business rules are **in T-SQL**: age bands, windows, fees, the payment state machine, edit limits and admit eligibility.
- **The differences between drives are in four places:**
  - DB master tables: dates, fees, age bands and options.
  - An SP name for each exam (`MST_Exam.ValidateDOB`).
  - About 200 `ExamID == 32/33/34` branches in JS, and many more in C#.
  - **Full pages that are copied for each drive and stage.** The admit cards use 16 generators in `GenAdmit.cs`, which has 23,467 lines. The form has three copies of about 6,000 lines each.
- Payment goes through an **external payment portal** (PayU / BillDesk). The portal writes into `DAT_PaymentTrasaction`, and a DB trigger completes the application. This application never verifies a gateway checksum or the amount.
- **The security of the application is weak.** The findings are:
  - plaintext passwords
  - secrets in `web.config` and in the source
  - OTPs returned to the browser on the admit pages
  - Google Drive access tokens exposed to the browser
  - biometric endpoints with no authentication
  - IDOR on almost all page methods
  - `customErrors Off` and `debug=true`.

---

## 1. Architecture

### 1.1 Solution and technology stack

| Item | Value | Reference |
|---|---|---|
| Solution | 1 Web Site project, `OnlineApplicationConstable_24` | `../OnlineApplicationConstable_24.sln` |
| Framework | .NET Framework 4.8.1, `compilation debug="true"` | `web.config:39` |
| Project type | Web Site, with no csproj. The runtime compiles `App_Code/`. | `.sln` `WebsiteProperties` |
| Binaries | Not in source control as a folder. They come in `Bin.rar` (BarcodeLib, Common, DataAccessHandler, Esskay.Web.Controls, itextsharp, log4net, MessagingToolkit.QRCode, Newtonsoft.Json, Recaptcha, RestSharp, WebUtility). | `Bin.rar` (listing only) |
| NuGet | Newtonsoft.Json 13.0.4, RestSharp 106.11.7, System.Net.Http 4.3.4, System.Security.Cryptography.* 4.3.0 | `packages.config` |
| Reporting | Crystal Reports 13.0.2000 assemblies. iTextSharp makes most PDFs. | `web.config:42-47` |
| Client | jQuery 1.9.0/1.9.1 + jquery-migrate, jQuery UI 1.10, jQuery Validate, qTip, maskedinput, Cropper.js, JCrop | `js/`, `Cropper/`, `JCrop/` |
| Hosting | IIS and Azure SQL databases. The server host is in `web.config:21`. | `web.config:18-21,86-114` |
| Archives in web root | `OnlineApplicationConstable_24.rar` (12 MB), `OnlineApplicationConstable_24_31072026.rar` (16 MB), `Bin.rar` (3 MB) | site root |

There is **no test project, no build script and no CI**. `AGENTS.md` confirms this: "No npm/test scripts".

### 1.2 Folder layout (web site)

| Folder | Content |
|---|---|
| `*.aspx` (root) | About 75 pages: landing, signup/login, form, payment, status, admit cards, look-ups, challans, static pages, `_old`/dated copies |
| `*.ashx` (root) | Biometric/attendance API handlers (`GetApplicationBio*`, `GetValidateOTPWTCenterVenue`, `Get_CurrentExamInfo`, `Get_SendOTPViaMobileNo`, `Updt_AttnBioPhoto`), `OnlinePaymentResponseSS.ashx` |
| `service/` | `AjaxFileUpload*.ashx` (legacy local upload), `GetImageOri.ashx`, `GetTextToImage.ashx`, `RaiseTicketHandler.ashx` |
| `App_Code/` | 56 C# files, plus `Cryptography/` and `Exceptions/` (see 1.4) |
| `js/` | More than 40 scripts. There are 4 copies of the form script, and each copy has about 13k lines. There is one script for each admit page. |
| `Report/` | `ConsAdmit.rpt` (not used), `PrlimAdmit.rpt`, `PrlimAdmit_SILSISERKP23.rpt` |
| `Admit*/` (9 folders) | Generated admit-card PDFs, 1–9 files in each folder, in subfolders by venue ID. **The analysis did not open these files.** |
| `ApplicationDoc/` | 12 notice PDFs (for example, notices of venue change). **The analysis did not open these files.** |
| `css/`, `images/`, `Cropper/`, `JCrop/` | Styles, fonts (with Code 3-of-9 barcode fonts), images, crop libraries |

The code creates these folders in the web root at runtime:

- `XMLDoc/EID_x/...`: JSON snapshots of forms (AF:1966-1987)
- `OrgPicOnline/`, `CroppedPhoto/`, `CroppedSign/` (Utility.cs:517-620)
- `ApplicationPDF/EID_x/`
- `AdmitONL/`
- the `Admit*` output folders.

### 1.3 Master pages

| Master | Used by | Behaviour | Reference |
|---|---|---|---|
| `HomeMast.master` | Public landing pages | Builds the board list and the exam tiles from `Get_DistinctBoardName` and `Get_BoardDetails` (StatusFlag, OfflineFlag, ReferencePage, progress bar for each ExamID) | `HomeMast.master.cs:30-92` |
| `Application.master` | Form pages | Requires `Session[UserID]`. Builds the exam menu from `Get_Exam(Board)`, which returns the exams with an open `UBIStartDate..UBIEndDate` window. Each link is `PageName?E=Encrypt(ExamID)`. Logout clears the session. | `Application.master.cs:17-138`, `SQL/Get_Exam.sql:40-43` |
| `MyAccount.master` | Account pages after login | Redirects to `login.aspx?L=P` if there is no session. Shows a menu of the applied posts from `Get_ApplicantPostAppliedOnline(UserID)`, with links `PageName?A=Enc(ApplicationID)&E=Enc(ExamID)`. | `MyAccount.master.cs:14-109` |
| `MainMast.master` | All admit-card and look-up pages | The code-behind is empty (288 bytes). **There is no session check.** | `MainMast.master.cs` |

### 1.4 App_Code inventory

| Group | Classes | Purpose |
|---|---|---|
| Data access | `DbHandler.cs`, `DalBase.cs`, `DataTableExtensions.cs`, `XMLExtensions.cs`, `JsonHelper.cs`, `JSONJavascriptHelper.cs`, `CommonExtensionMethos.cs` | ADO.NET wrapper (namespace `SendApplSMS_WBPRBGD`) and JSON/DataTable helpers. The main static class `DataAccess.DBHandler` is in the external `DataAccessHandler.dll`. |
| Form models | `ApplicationMaster.cs`, `ApplicationMasterEdit.cs`, `ApplicationMasterOff.cs`, `ApplicationMasterProfile.cs`, `ApplicationInfo*.cs`, `NewApplicationInfo.cs`, `SignUpData.cs`, `EditApplicantModel.cs`, `CaptureSubCategoryModel.cs`, `ImageData.cs` | DTOs that move as JSON between the JS and the page methods |
| Form data | `GetData.cs`, `GetEditApplicationData.cs`, `GetDataRepay.cs`, `RepayApplication.cs` | Look-ups (`Get_ExamByID`, gateways, preview checklist, profile), and the edit and repay flows |
| PDFs | `CreateApplicationFormPDF.cs` (3,741 lines), `CreateApplicationFormPDFBinary.cs` (9,381), `GenAdmit.cs` (23,467), `CRMergePDF.cs`, `IndianCurrencyConverter.cs` | Application form PDF, admit cards, PDF merge, amount in words |
| Admit | `GetAdmint_PMTPET.cs`, `GetAdmint_INTV.cs`, `ApplicantDataForAdmit_PMTPET.cs`, `ApplicantDataForAdmit_INTV.cs` | DAL and models for the PMT/PET admit and the interview admit, with document upload |
| Messaging | `OTPService.cs`, `SMSService.cs`, `SMSServiceDal.cs`, `SendSMS.cs`, `SMSResponse.cs`, `EmailService.cs`, `EmailServiceDal.cs`, `SendEmail.cs`, `EmailJSON.cs` | OTP generation and verification in the DB, SMS through the notification API, email through ZeptoMail |
| Google Drive | `Google.cs`, `GoogleAuthService.cs` (+ stray `GoogleAuthService.cs1`), `GoogleDal.cs` | OAuth token refresh, upload, permissions, folder look-up |
| Security/crypto | `Crypto.cs`, `Cryptography/CryptoAlgo.cs`, `Cryptography/IEncryptDecrypt.cs`, `AadhaarValidator.cs`, `RegexUtilities.cs` | HMAC, AES/Rijndael, Verhoeff |
| Misc | `Utility.cs` (900 lines: encrypt/decrypt, SMS, Drive download, image fetch), `ReSizeImage.cs`, `SortCommon.cs`, `SiteConstants.cs`, `ServiceLog.cs`, `RaiseTicket*.cs`, `Exceptions/*` | |

### 1.5 Data-access pattern

- **ADO.NET and stored procedures only.** The code uses two main access paths and a small number of direct calls:
  1. **`DataAccess.DBHandler`** is a static class in the external `DataAccessHandler.dll`. The repo has no source for it. `Global.asax:8` initialises it one time (`DataAccess.DBHandler.InitializeDB()`). It reads the custom config section `<DataBaseDetails><DataBaseConnection>` (`SERVER`, `DATABASE`, `UID`, `PWD`, `Connect Timeout`) and `<CommandPool PoolSize>` (`web.config:11-16, 79-119`). The calls have the form `DBHandler.GetResult("SpName", p1, p2, ...)` with **positional** parameters. There are 580 `GetResult` calls, 214 `Execute` calls and 33 `GetResults` calls. Some calls send about 70 positional arguments (AF:2030-2124).
  2. **`App_Code/DbHandler.cs` / `DalBase.cs`** (namespace `SendApplSMS_WBPRBGD`) is a thin wrapper around `SqlConnection`/`SqlCommand`/`SqlDataAdapter`. The default is `CommandType.StoredProcedure`. The connection string is `connectionStrings["constring"]` (`DbHandler.cs:22-27`, `DalBase.cs:8`). The SMS/Email DALs, `GetAdmint_*` and `NewApplicationInfo` (signup) use this wrapper.
  3. A small number of direct `SqlCommand` + `AddWithValue` calls (`employment.Update_ApplicationUploadInfoOnlineGDrive`, AF:5279-5388; AFE:5482).
- **All objects are in the schema `employment`**. ID generation uses SQL `SEQUENCE`s (`SQL/Create_sequence_scripts.sql`, `ResetAllSequence.sql`). The payment SPs use `max+1`, which can cause a race condition.
- **Dynamic SP name:** the code reads the name of the age validator SP from `MST_Exam.ValidateDOB` and executes that SP (AF:927-930, 2626-2628).
- **The C# code has no inline SQL text.** There is no `CommandType.Text` and no concatenated `SELECT`. So the SQL-injection risk is inside the SPs that use dynamic SQL. The `SQL/` folder of the repo does not contain all SPs. For example, the admit-card SPs are not in it.
- **The database export confirmed a dynamic-SQL injection** in `employment.Insert_ApplicantDocUpload` (see `03-stored-procedure-analysis.md`, section 2.9 and risk S1). This SP puts the client IP address into dynamic SQL without escaping. The client IP address can come from the `X-Forwarded-For` header.
- Times: Azure SQL runs in UTC. So the SPs call `[employment].[UDF_GlobalCurrentDate]()` and not `GETDATE()`. The script `azure_scripts/sp_to_change_all_Proc_with_Text.sql` changes each procedure that contains `getdate` to use this UDF. Some scripts still use `GETDATE()` (for example `SQL/Get_Exam.sql:43`, `verifyOtp.sql:24`).

### 1.6 How the database is selected for each drive

- **One database for each drive, and one deployment for each drive.** The application does not switch the connection string at runtime. `web.config` holds one active `constring` (`web.config:21`) and one active `DataBaseConnection` block (`web.config:108-112`). The settings of the other drives are **copies that are commented out** in the same file (`web.config:18-20, 81-106`).
- `web.config` contains these database names: `db_wbprb_constable_wbp_2024`, `db_wbprb_constable_kp_2024_live`, `db_wbprb_silsi_wbp_2024`, `db_wbprb_warder_2023_stage`, `db_wbprb_warder2022` (in a comment). The names are not secrets. This document does not show the credentials. In this copy, **both active entries point to `db_wbprb_silsi_wbp_2024`**.
- The scripts `azure_scripts/change_create_user_login_*.sql` create one SQL login and user for each drive database (`conswbpr24`, `kpcons24`, `kpsi2023`, `silsi24`, `warder2023`, `warder2023_stage`). Each login has the default schema `employment` and the **`db_owner`** role.
- In one database, `MST_Exam` can hold more than one exam (`ExamID`). The landing page lists them. `PostDetail.aspx` puts the selected `ExamID` and `FormPageName` (from `MST_Exam`) in the session (`PostDetail.aspx.cs:54-114`). The code uses these ExamIDs: **32 = KP Constable 2024, 34 = WBP Constable 2024, 33 = SI/LSI-type drive**, 30 = Warder/Lady Warder 2023. The older IDs 12, 13, 14, 20, 21 and 31 remain in the PDF code.
- The admit and biometric code also hard-codes a host (`http://conswbprb.applythrunet.co.in/`, `GetApplicationBioByVenueID.ashx:47`). It also hard-codes a Google account ID for each page (`GaccId = 2`, `GetAdmitPMTPET_Cons24.aspx.cs:803`).

### 1.7 Session and authentication model

- `web.config:63` sets `authentication mode="Windows"`, with **no `<authorization>` rules**. All authentication is custom and uses the session.
- `web.config:53` sets `sessionState mode="InProc" timeout="20"`. This mode is not safe for a web farm. A SQL Server session config is commented out (`web.config:54-56`). That comment contains a credential literal.
- Session keys (`App_Code/SiteConstants.cs:20-29`): `UserID` (`SSN_INT_USER_ID`), `UserDetails`, `EditApplicationData`, `EditApplicationInfo`, `ADMITLogin` (`SSN_ADMIT_LOGIN`), `RepayApplicationData`. Many admit pages and category-change pages use `ADMITLogin` again with different model types. The code also uses the ad-hoc keys `ExamID`, `FormPageName`, `ApplicationMode`, `RegistrationInfo` and `ResponseData`.
- **Applicant login** uses a username and a password. `Get_ApplicantLoginNew` checks them (`Login.aspx.cs:84`). The admit pages use the **application number and the DOB**. Some admit pages also use an OTP. The edit flow uses the application number or the mobile, the DOB and an OTP.
- The page methods (`[WebMethod(EnableSession=true)]`) call `CheckSession()`. This method only checks that *a* user is logged in (AF:1081-1100). The methods then trust the `ApplicationID`/`ApplicationUserID` from the client JSON. This is an IDOR (see section 6).
- `web.config:38` contains a `machineKey` with fixed keys. `web.config:57,77` also sets `viewStateEncryptionMode="Never"`, `enableEventValidation="false"`, `validateRequest="false"` and `requestValidationMode="2.0"`.
- CORS: `Access-Control-Allow-Origin: *` applies to the full site (`web.config:145`).

### 1.8 Cryptography

| Use | Implementation | Key location | Reference |
|---|---|---|---|
| Query-string tokens (`?E=`, `?A=`, `?D=`, `?P=`) | AES through `Rfc2898DeriveBytes`, a static sample salt, and an IV from the key. The tokens are deterministic and do not expire. | Hard-coded literal | `App_Code/Utility.cs:155-200` |
| Alternative token crypto (`Encryptnew/Decryptnew`) | Rijndael-256 + PBKDF (2 iterations), hard-coded IV and salt | Hard-coded | `Utility.cs:228-290`, `Cryptography/CryptoAlgo.cs:15-19` |
| AES helper class | `Aes.Create()` | The caller supplies the key | `Cryptography/IEncryptDecrypt.cs:13-60` |
| Form integrity checksum | HMAC (`sha256` from `AlgorithmApp`) over `ApplicationNo|Name|DOB|Mobile|Category|Gender`. `Update_CheckSumValueOnline` stores the value. | `appSettings AppCheckSumKey` | AF:1988-2020, 3829-3847; `Crypto.cs:41-70` |
| Old BillDesk checksum | HMAC-SHA256 over the pipe message | `appSettings CheckSumKey` | `Crypto.cs:41-60`, `SortCommon.cs:51-74` |
| Payment-link tokens | T-SQL `func_Encrypt`, and decrypt in `Validate_PaymentResponse` | In the DB | `NEW_SQL_CHANGES/Update_ApplicationPaymentOthersOnline.sql:45-49` |
| PDF protection | iTextSharp encryption, print only. 15 generators use the same owner password. | Hard-coded | `GenAdmit.cs:98,1456,...,21338` |
| Passwords | **Stored and compared in plaintext** | — | `SQL/Get_ApplicantLoginNew.sql:34`, `SQL/Insert_ApplicantUserNew.sql:70,84` |
| OTP | 5 digits from `RAND()`. `RAND()` is not cryptographically secure. | — | `SQL/Generate_OTP.sql:23`, `SQL/Send_OTP.sql:27` |
| Aadhaar | A Verhoeff checksum is available. Only some admit pages use it. | — | `AadhaarValidator.cs:34` |

### 1.9 Exception handling and logging

- The standard pattern is `catch (Exception ex) { throw new Exception(ex.Message); }`. This pattern loses the stack trace. The page methods and App_Code use it everywhere.
- The page code shows errors with `ClientScript.RegisterStartupScript(... "<script>alert('" + ex.Message.Replace("'", "") + "')</script>")` (for example `Login.aspx.cs:32,122`, AF:181,360,3825). This puts reflected text in a script context.
- `Global.asax` `Application_Error` is empty (`Global.asax:19-24`). `customErrors mode="Off"` (`web.config:76`), so users see the raw ASP.NET error pages with stack traces.
- Payment errors use `PaymentShowException(message, code, label)`, which goes to `OnlinePaymentError.aspx` with an encrypted code and message (`App_Code/Exceptions/ExceptiopnsClass.cs:9-19`, `OnlinePGREsponse.aspx.cs:21-38`). `App_Code/Exceptions/Exceptions.cs` holds unused classes from another project (`ApplicationDrive` namespace: `InvalidHashException`, `DeviceIdRetrievalException`, ...).
- File logging: `ServiceLog.WriteErrorLog*` writes text and JSON files (`App_Code/ServiceLog.cs:16-118`).
- DB logging: `Insert_*AdmitDownloadErrorException` and `Insert_CasteChangeErrorException` write the full request model and the stack trace. The model includes the OTP, the Aadhaar data and the photos (for example `GetAdmitPMTPET_Cons24.aspx.cs:669`).
- The code ignores many errors silently, for example in the JSON snapshot and in the email/SMS queue (AF:1983-1986, 5636-5684).
- `Bin.rar` contains log4net, but its assembly reference is commented out (`web.config:41`).

---

## 2. Candidate journey

### 2.1 Overview

| # | Step | Page(s) | Key SPs |
|---|---|---|---|
| 1 | Landing, notices, open drives | `index.aspx`, `Default.aspx`, `HomeMast.master` | `Get_NoticeDetails`, `Get_DistinctBoardName`, `Get_BoardDetails`, `Get_ExamDetailsForEdit` |
| 2 | Drive details, "Apply" | `PostDetail.aspx?E=Enc(ExamID)` | `Get_ExamDetailByID` |
| 3 | Registration + OTP | `Signup.aspx` (+ `js/SignUpNew.js`) | `Validate_ApplicantUserNew`, `Send_OTP`, `Check_NextOTPSendTime`, `verifyOtp`, `Insert_ApplicantUserNew`, `Insert_EmailOutbox`, `Insert_SMSOutbox` |
| 4 | Login / forgot password / change password | `Login.aspx`, `Change_PasswordOnline.aspx` | `Get_ApplicantLoginNew`, `Get_ShortPayInfoByUserId`, `Get_ResetEmailMobilePassword`, `Get_PasswordByApplicationUserID`, `Update_PassByApplicationUserID` |
| 5 | Application form (5 tabs) | `ApplicationFormCons24.aspx` (+ JS) | see 2.4 |
| 6 | Photo/signature upload and crop | tab 3 of the form; `service/AjaxFileUpload.ashx` (legacy) | `Update_ApplicationUploadInfoOnlineGDrive`, Google Drive API |
| 7 | Preview checklist | tab 4 | `Get_AllMSTPreviewCheckList`, `Update_ApplicationPreviewInfoOnline` |
| 8 | Payment | tab 5 → external portal → `OnlinePGREsponse.aspx` → `OnlinePaymentCompletePG.aspx` | `Get_PaymentGateway`, `Update_ApplicationPaymentOthersOnline`, `Validate_PaymentResponse`, trigger `TRG_OnPaymentTransactionUpdate` |
| 9 | Final submit (automatic after payment) | (DB trigger) | `Update_OfflineOnlinePaymentStatusPaymentTransaction`, `Update_ApplicationFinalSubmissionOnline` |
| 10 | Confirmation / print application | `ApplicationCompeteNewPG.aspx`, `ApplicationStatus.aspx`, `GetApplicationPDF.aspx` | `Get_ApplicationStatus`, `Get_ApplicationPDFName`, Drive PDF link |
| 11 | Short-payment repay (Warder 2023) | `welcomeapplicant.aspx` → `ApplicationFormWA23RePay.aspx` → `OnlinePGResponseOtherPay.aspx` → `OnlinePaymentCompletePGOtherPay.aspx` → `ApplicationCompeteNewPGOtherPay.aspx` | `Get_RepayAllowed`, `Update_ApplicationPaymentOthersOnline_OtherPay` |
| 12 | Edit / correction window | `GetApplicantInfo.aspx?P=Enc(ExamID)` → `ApplicationFormCons24Edit.aspx` | `Get_SearchApplicantForEdit`, `Update_ApplicantEditVerifyOTP`, `Get_EditInitiateProcess`, `*_Edit` SPs |
| 13 | Category change / sub-category acknowledgement | `GetCategoryChangeCons24.aspx`, `GetCategoryChangeSILSI24.aspx`, and inside the written-exam admit pages | `Get_DataByApplicationNoCasteChange`, `Validate_CategoryChangeRequestApplicationSlNo_New`, `Update_CategoryChangeReqFinalSubmission_New` |
| 14 | Admit cards (written, PMT/PET, final written, interview) | `GetAdmit*_<drive>.aspx` → `GetAdmit*_<drive>Response.aspx` | see 2.8 |
| 15 | UB/AB branch option (WBP SI 2024) | `GetUBABSI.aspx` | `Get_ApplicationDetUBAB`, `Get_UBABOption`, `UpdateApplicationUBABOption` |
| 16 | Look-ups | `GetApplicationNoByMobile(_KP).aspx`, `GetCategoryInfoByApplicationNo.aspx`, `GetAdmit.aspx` (old) | `Get_ApplicationDetailsByApplicantMobileAndDOB`, `Get_CasteChangeInfoByApplicationSlNo` |
| 17 | Support ticket | `RaiseTicket.aspx` + `service/RaiseTicketHandler.ashx` | `Get_ExamDetailsForTicket`, `Get_TicketType`, `Insert_RaiseIssueTicket` |
| 18 | Offline challan (older drives) | `PNBChallanOnline.aspx`, `UBIChallanOnline.aspx`, `UBIChallan.aspx`, `MSCChallan.htm` | `Get_ApplicationInfoByIDOnline`, `Insert_BankCSV`, `Update_OfflinePaymentStatus` |
| 19 | Venue biometric app (not for candidates) | root `*.ashx` | `Get_BIOExamNameCode`, `Get_OTPToSend`, `Get_VerifyBIOOTP`, `Get_BioTemplateDataByApplSlNo`, `Get_BIOApplicationByWTVenueID`, `Update_FWTAttendanceBioPhoto` |

### 2.2 Registration and OTP (`Signup.aspx`)

1. Fields: Name, Email + Confirm Email, Mobile, User Name, Password + Confirm (≥ 8 chars). The server validation is in `Signup.aspx.cs:184-256`. It checks the email regex, a mobile of 10 digits that does not start with 0, and passwords that match.
2. `Validate_ApplicantUserNew` checks that the **Email**, the **Mobile** and the **UserName** are unique (`SQL/Validate_ApplicantUserNew.sql:37-197`). `NewApplicationInfo.cs:125` calls this SP.
3. The application sends the OTP to the **mobile and the email** (`Signup.aspx.cs:307-349`). The email OTP uses the same value as the mobile OTP (`Signup.aspx.cs:317`).
4. `Send_OTP` makes a 5-digit OTP. The OTP is **valid for 7,200 s (2 h)**, and a **resend is allowed after 180 s** (`SQL/Send_OTP.sql:37-42`). The SP stores the OTP in `DAT_OTPToVerify`. It queues the SMS and email text with DLT template IDs (`Send_OTP.sql:76-125`). `Check_NextOTPSendTime` enforces the gap between resends (`Signup.aspx.cs:444`).
5. `VerifyOTP` **accepts the OTP if the mobile OTP OR the email OTP is correct** (`Signup.aspx.cs:667`). Then it creates the user with `Insert_ApplicantUserNew` (`NewApplicationInfo.cs:68`). It also queues a welcome email and SMS (`Signup.aspx.cs:712-757`).
6. There is no CAPTCHA. There is no rate limit other than the 180 s gap between resends.

### 2.3 Login (`Login.aspx`)

- `Get_ApplicantLoginNew(UserName, Password, IP, browser data…)` (`Login.aspx.cs:84`) compares the password in plaintext. The status values are 1 = OK, 2 = bad credentials, 3 = mobile not verified, 4 = account created by e-Sahaj with login blocked (`SQL/Get_ApplicantLoginNew.sql:32-76`). The SP writes each login to `DAT_ApplicationUserLog`.
- After login, if `Get_ShortPayInfoByUserId` returns code 1, the application forces the user to `welcomeapplicant.aspx`, because a payment is due (`Login.aspx.cs:94-102`). If not, it redirects the user to `Session["FormPageName"]` (set by `PostDetail.aspx`) or to `default.aspx`.
- Forgot password (`CheckSendPassword`, `Login.aspx.cs:129-197`): the code makes an 8-char password with `RNGCryptoServiceProvider` and stores it. Then it **sends the plaintext password by email or SMS**. There is no OTP. So a person who knows a registered email or mobile can reset the password of that account.
- `Change_PasswordOnline.aspx.cs:39-45` compares the old password in plaintext.

### 2.4 Application form (`ApplicationFormCons24.aspx`)

Entry to the form requires `Session["ExamID"]`, `Session[UserID]` and `ApplicationMode == "O"` (AF:36). `Get_CheckUserPreviousApplication` blocks a second application for the same (ExamID, user) (AF:56, 310-334). `Get_ApplicationExpiryByIDOnline` checks that the window is open (AF:185-243). The window is `OpeningDate..SubmissionLastDate`, plus the edit and challan windows. The full form moves as one JSON object (`ApplicationMaster`) in a hidden field. Each tab sends the full JSON to a page method.

| Tab | Content | Page method → SP | Ref |
|---|---|---|---|
| 1 Personal + education | Name, parents/husband, DOB, gender, category/sub-category/EWS, domicile state, ex-serviceman/home guard/civic volunteer, departmental employee, MSP sports, post option/preference (exam 33), Class X/HS/UG/PG | `SavePersonalInfo` → `Insert_ApplicationPersonalInfoOnline` (about 70 params). Later, `UpdatePersonalInfo` → `Update_ApplicationPersonalInfoOnline`. Profanity check: `Get_CheckSlang` (`MST_SlangWords`). | AF:1696-2139, 3056-3254 |
| 2 Communication + other | Mailing/permanent address, PS, PO, PIN, rail station, speak/read/write language, exempted category + NCO reg. no., paper language, previous attempts (3), religion, govt employee, criminal cases (3), moral turpitude | `SaveQualificationInfo` → `Update_ApplicationQualificationInfoOnline`. PIN/state check: `Get_CheckStatePin` (`MST_StateStartPin`). | AF:4287-4715 |
| 3 Upload | Photo, signature (original + cropped), Aadhaar card file, declarations, place | `SaveUploadInfo` → `employment.Update_ApplicationUploadInfoOnlineGDrive` | AF:5013-5388 |
| 4 Preview | Checklist of fields from `MST_PreviewCheckList` (FieldName, FieldIDHTML, Marks, IsMandatory) | `SavePreviewInfo` → `Update_ApplicationPreviewInfoOnline` | AF:5392-5517, GD:564-599 |
| 5 Payment | Gateway, amount | `SavePaymentInfo` → `Update_ApplicationPaymentOthersOnline` → 301 redirect to `PaymentRedirectURL` | AF:3370-3622, 3788-3804 |

After tabs 1, 3 and 4, the code saves the HMAC checksum (`Update_CheckSumValueOnline`, AF:1945-1964). It also writes a JSON snapshot to `~/XMLDoc/EID_{ExamID}/{ddMMyyyy}/` (AF:1966-1987). `SubmitFinalForm` and `CreatePDFAndMailSMS` exist (AF:5551-5695), but no code calls them. The final submission occurs in SQL after payment.

### 2.5 Photo / signature upload and crop rules

| Item | Type | Size (client) | Crop / dimensions | Ref |
|---|---|---|---|---|
| Photo | `.jpg` only | 10–50 KB (original and cropped) | Aspect 0.7797 (138:177), min box 138×177 px. The page text says 3.5×4.5 cm. | JS:1699, 1756-1795, 7519-7579; `.aspx:1578` |
| Signature | `.jpg` only | 10–30 KB | Aspect 5.556 (min 350×63) or 3.90 (min 350×90). The page text says 350×90 px. | JS:1781, 7619-7664; `.aspx:1620` |
| Aadhaar card / residential cert. ("R") | `.pdf/.doc/.docx` (Aadhaar) | 100–300 KB | — | JS:1735, 7370 |

- **Active path:**
  1. The browser gets a Google OAuth access token from the page method `GetAcc` (AF:1023-1045).
  2. The browser uploads the original files directly to **Google Drive v2** (`JS:6993-7046`).
  3. The browser crops the image with **Cropper.js** (`getCroppedCanvas`, white fill → JPEG blob, size check again, JS:6257-6300, 1813-1850).
  4. The browser uploads the cropped image. Then it makes the files **public** through `SetGDriveFilePermission` (AF:1066-1079).
  5. The server downloads the cropped files to the local folders `CroppedPhoto/` and `CroppedSign/` (AF:4870-4915, `Utility.cs:517-620`).

  The file names are `{OP|OS|CP|CS}_A{appId}_E{exam}_U{user}_{uuid}.jpg` (JS:7000). `Get_GoogleAccIDByUID` selects the Drive account for each applicant (GD:27, 486).
- **Legacy path (still deployed):** `service/AjaxFileUpload.ashx`. The server checks photo 10–50 KB, **signature 5–20 KB** and RP 200–250 KB. The signature limit does not agree with the client limit. The handler resizes to 138×177, 350×63 and 800×1145 (`AjaxFileUpload.ashx:36-100`). The server crop with rotation is in `ReSizeImage.ResizeImageWithRotation` (`ReSizeImage.cs:193`, AF:4720-4866). The handler has no session check and no allow-list of content types.
- PMT/PET and interview document upload: the DB supplies the document list, the size range (KB), the MIME type and the mandatory flag (`Get_ApplicantUploadAllowedInfo`, table T1). Only the client checks these rules (`js/GetAdmitPMTPET_Cons24.js:171, 864-901, 1043`).

### 2.6 Payment gateway

- **Current design (2022+):** the DB builds the payment link. A **separate payment portal** does the PayU / BillDesk work. That portal is not in this repo.
  1. `Get_PaymentGateway(ExamID, ApplicationMode, PayMode)` lists the allowed gateways from `MST_PaymentGateway` + `Mst_PgTypes`. The codes are `BDSK` for BillDesk and `HCPU` for PayU hosted checkout (`NEW_SQL_CHANGES/Get_PaymentGateway.sql:24-37`, GD:534-562).
  2. `SavePaymentInfo` does the fee validation (2.6.1) and calls `Update_ApplicationPaymentOthersOnline`. This SP creates a transaction number from `NEWID()` and inserts a row into `DAT_PaymentTrasaction`. It returns `PaymentRedirectURL + func_Encrypt(txn|expiry)`. The callback URL is `PaymentCallBackURL + func_Encrypt(txn)`. The base URLs and the link expiry come from `MST_Exam` (`NEW_SQL_CHANGES/Update_ApplicationPaymentOthersOnline.sql:34-49, 212-327`).
  3. The code sends the browser with `Response.RedirectPermanent` (301) (AF:3788-3804).
  4. The external portal updates `DAT_PaymentTrasaction` (status, PG code, bank txn id, `PaymentSuccessful`). The trigger `TRG_OnPaymentTransactionUpdate` runs `Update_OfflineOnlinePaymentStatusPaymentTransaction`. If the payment is successful, the trigger also runs `Update_ApplicationFinalSubmissionOnline` (`NEW_SQL_CHANGES/TRG_OnPaymentTransactionUpdate.sql:13-73`). Ad-hoc scripts refer to the external tables `Pg_RequestsPayu`, `Pg_ResponsesPayu` and `Pg_ResponsesPayuStatusApi` (`NEW_SQL_CHANGES/payment_id_Updated.sql:30-43`). This suggests that the external portal does a second check through a status API.
  5. Return: `OnlinePGREsponse.aspx?payment-id=<enc>` → `Validate_PaymentResponse` (decrypt, join to the form, check that the owner is the session user) → `OnlinePaymentCompletePG.aspx` → `ApplicationCompeteNewPG.aspx` (`OnlinePGREsponse.aspx.cs:53-108`).
  6. **This application does no checksum verification and no amount verification.** It trusts the DB row that the external portal writes.
- **Legacy direct BillDesk (still deployed):** `OnlinePaymentResponse.aspx` (browser) and `OnlinePaymentResponseSS.ashx` (server to server) verify HMAC-SHA256 over the fields 0–24. They treat `0300` as success. Then they call `Insert_OnlineTransactionResponse`, and the trigger `TRG_OnlinePaymentResponse` runs (`OnlinePaymentResponse.aspx.cs:54-300`, `SQL/TRG_OnlinePaymentResponse.sql:13-90`). The config keys `MerchantID`, `SecurityID`, `CheckSumKey`, `PaymentURL` and `ResponseURL` are in `web.config:125-139`. The old copies `OnlinePaymentResponse_05022015.aspx` and `OnlinePaymentResponse_old_11022015.aspx` are also deployed.

#### 2.6.1 Fee rules

- The amounts come from `MST_Exam` (`ApplicationAmount`, `ProcessingCharge`, `BankCharge`, `ESahajCharge`). There is **one fee for each exam, and no table of fees by category**.
- The category logic is **hard-coded in C#** (AF:3498-3574):

| Category (`CasteID`) | Online (`O`) | Challan (`F`) |
|---|---|---|
| G (UR), A (OBC-A), B (OBC-B) | ApplicationAmount + ProcessingCharge (BankCharge must be 0) | + BankCharge |
| C (SC), T (ST) | ProcessingCharge only | ProcessingCharge + BankCharge |

- The selected PG must belong to the exam, and its PayMode must match (AF:3510-3519). The client calculates the same amounts (JS:10125-10170). After the server check, the SP stores the amounts that the client sent.
- The fee *text* on the page is hard-coded for each ExamID (AF:117-126). This text can become different from the DB values.

#### 2.6.2 Short payment and reconciliation

- Warder / Lady Warder 2023 (ExamID 30): a script copied the G/A/B applicants who paid only 170 into `DAT_ApplicationForm_ShortPayment` (payable, paid, `DueAmount`, `RepayAllowed`) (`SQL/ShortPayment_SQL/Data_Preparation.sql:2-25`). The columns `PaymentCallBackURLOtherPay`, `OtherPayStartDate`, `OtherPayEndDate` and `OtherPayLinkActive` were added to `MST_Exam`. The column `PayType` (`N` normal / `S` short) was added to `DAT_PaymentTrasaction`.
- Window and eligibility: `Func_GetOtherPayWindowExpiry`, `Func_Get_ApplicantOtherPayAllowedStatus`, `Get_RepayAllowed`. The repay amount comes from `DueAmount` in the DB (`Update_ApplicationPaymentOthersOnline_OtherPay.sql:34-56`).
- Duplicate or late payments go to `MST_BankCSVError` with ErrorMode `U` (`Update_OfflineOnlinePaymentStatusPaymentTransaction.sql:143-180, 307-341, 689-763`). Examples are a second online payment, or an online payment after a successful challan. This table is the refund list. **No refund code exists** ("Fees once paid will not be refunded", `RefundPolicy.aspx`).
- **No SP compares the amount received with the amount payable.**
- Offline challan: the PNB/UBI challan pages. The bank file goes out through `DAT_WBPRBToBank`. The bank CSV comes in through `Insert_BankCSV` → `MST_BankCSV` (+ `MST_BankCSVError` ErrorMode `I`) → `Update_OfflinePaymentStatus`. Constable 2024 uses online payment only, because the challan redirect is commented out (AF:3663-3682). But `MST_PaymentGateway` can enable `F` again.

### 2.7 Final submit, confirmation, print

- `Update_ApplicationFinalSubmissionOnline` sets `SubmittedFlag`, `Step5` and status type 7. It also queues the confirmation email (with PDF) and the SMS in `DAT_EmailOutbox` / `DAT_SMSOutBox` (`SQL/Update_ApplicationFinalSubmissionOnline.sql:26-115`).
- Print: `ApplicationCompeteNewPG.aspx` shows the Form Serial No and a Google Drive PDF link (`ApplicationCompeteNewPG.aspx.cs:174-228`, `Utility.ApplicationPDFLinkGdrive`). The older `ApplicationCompete.aspx` makes a local PDF through `CreateApplicationFormPDF.ApplicationPDFWBPOnline` (`ApplicationCompete.aspx.cs:73`). `ApplicationStatus.aspx` always shows "view payment status" (`ApplicationStatus.aspx.cs:294-299`). It shows the challan reprint when `RePrintChallan='Y'`, and it shows the repay link (`:206-291`).
- Application PDF: iTextSharp + BarcodeLib + Hiren.Converter. The image paths come from `MST_Exam.OnlineSourcePath`. The code has many branches for each ExamID (`CreateApplicationFormPDF.cs:108, 2336`; `CreateApplicationFormPDFBinary.cs` ExamID 12/13/14/20/21/30/31 branches).

### 2.8 Edit / correction window

1. `GetApplicantInfo.aspx?P=Enc(ExamID)` → `ValidateApplicantDetails(AppNo|Mobile, DOB, ExamID)` (`GetApplicantInfo.aspx.cs:479-563`). `Default.aspx` shows the links from `Get_ExamDetailsForEdit`.
2. `Get_SearchApplicantForEdit` calculates `EditLinkAllowed` (`SQL/EditPage_Proc/Get_SearchApplicantForEdit.sql`). All of these conditions must be true:
   - The current time is in `MST_Exam.EditWindowStartDate..EditWindowEndDate` (`Func_GetEditWindowExpiry`).
   - `EditAllowed = 1`.
   - `EditAllowedMultiple` is set, or the application has no edit yet, or the history count is less than `MaxEditAllowedTimes`.
3. The application sends an OTP to the mobile and the email. Then `Update_ApplicantEditVerifyOTP` runs (`GetApplicantInfo.aspx.cs:609-770`).
4. `Get_EditInitiateProcess` copies the row to `DAT_ApplicationForm_Edit_Hist` and creates the `_Edit` working copy. Then the code sets `SSN_EditApplicationData` (`GetApplicantInfo.aspx.cs:883`).
5. `ApplicationFormCons24Edit.aspx` uses the `_Edit` SP variants. Insert, upload and crop, payment and profile copy are disabled. The methods have new names with `_NotAllowed` / `_NotRequired`, and the payment tab is removed. See section 7 about `Edit_Window_PaymentInfo_Not_required`.
6. Category change inside the edit flow: `Get_ValidateCasteBeforeUpdate` allows only the (From→To) pairs in `MST_CategoryAllowedEdit`. For example, SC/ST → UR/OBC is not allowed (AFE:684-740).
7. Final edit: `Update_ApplicationFormOriOnFinalEditSubmission` deletes the `DAT_ApplicationForm` row and inserts it again from `_Edit`. The trigger `TRG_DeleteOnlineApplicationFormOnEditFinalUpdate` moves the old row to the archive table `DAT_ApplicationForm_ApplicantRecord`.

A separate module handles the category change after submission: `GetCategoryChangeCons24.aspx` / `GetCategoryChangeSILSI24.aspx` (`GetCategoryChangeCons24.aspx.cs:217-500`). The flow is AppNo + DOB → new category list → mobile + email OTP → certificate upload to Drive → `Update_CategoryChangeReqFinalSubmission_New`.

### 2.9 Admit cards

All admit pages use `MainMast.master`, so they have no session. They have no CAPTCHA and no rate limit. Each page validates the input against an SP. The link is `XResponse.aspx?A=Enc(appno)&D=Enc(dob)`. The Response page validates the input again and makes the PDF with iTextSharp. Then it **writes the PDF into the web root** at `~/<FolderName>/<RRBID|VenueID>/<appno>.pdf`. It logs a view (`DAT_InsertAdmitViewer*`) and streams the PDF.

| Stage / drive | Entry page | Lookup SP | Generator (`GenAdmit.cs`) | Login pattern |
|---|---|---|---|---|
| WBP Constable 2024 written | `GetAdmitWT_Cons24` | `Get_AdmitDataByApplicationNoONLWT` | `GenerateAdmit_Cons24` (:3838) | B |
| WBP Constable 2024 PMT/PET + docs | `GetAdmitPMTPET_Cons24` | `Get_AdmitDataByApplicationNoONL_PMTPET`, `Get_ApplicantUploadAllowedInfo` | `GenerateAdmitPMTPET_Cons24` (:11796) | C |
| WBP Constable 2024 interview | `GetAdmitIntv_Cons24` | `Get_AdmitDataByApplicationNoONLIntv` | `GenerateIntvAdmit_Cons24` (:5332) | A |
| KP Constable 2024 prelim written | `GetAdmitWT_KPCons24` | `...ONLWT` | `GenerateAdmit_KPCons24` (:7090) | B |
| KP Constable 2024 PMT/PET | `GetAdmitPMTPET_KPCons24` | `...ONLPMTPET` | `GenerateAdmitPMTPET_KPCons24` (:18058) | A |
| KP Constable 2024 final written | `GetAdmitFWE_KPCons24` | `...ONLWTFinal` | `GenerateAdmitFWE_KPCons24` (:19720) | A |
| WBP SI/LSI 2024 prelim | `GetAdmitWT_SILSI24` | `...ONLWT` | `GenerateAdmit_SILSI` (:2367) + Crystal `PrlimAdmit.rpt` | B |
| WBP SI/LSI 2024 PMT/PET | `GetAdmitPMTPET_SILSI24` | `...ONLPMTPET` | `GenerateAdmitPMTPET_SILSI24` (:10154) | A |
| WBP SI/LSI 2024 final combined | `GetAdmitFWE_SILSI24` | `...ONLWTFinal` | `GenerateAdmitFWE_SILSI24` (:16488) | B |
| WBP SI 2024 interview + docs | `GetAdmitINTV_WBPSI24` | `Get_AdmitDataByApplicationNoONL_INTV` | `GenerateAdmitINTV_WBPSI24` (:21311) | C |
| KP SI/Sergeant 2023 (legacy) | `GetAdmitWT_KPSILSISER` | `...ONLWT`, `...OFF` | Crystal `PrlimAdmit_SILSISERKP23.rpt` | A |
| Very old | `GetAdmit` | `Get_AdmitDataByApplicationNoONL` | static `AdmitONL/<district>/<appno>.pdf` | appno only |

Login patterns:

- **A**: the application Sl No (8 digits) + DOB. `Allwd` 1 = link, 2 = rejected with reasons (`Get_RejectionReason 'PR'`), 0/3 = message (`GetAdmitPMTPET_KPCons24.aspx.cs:70-192`).
- **B**: pattern A + a mandatory category/sub-category acknowledgement (`GetAdmitWT_Cons24.aspx.cs:189-880`). The candidate selects a category. The candidate enters the Aadhaar number and the mobile that is linked to Aadhaar (regex `^[2-9]\d{11}`, `^[6-9]\d{9}$`). Then the candidate enters an OTP, and `Update_CategoryChangeReqFinalSubmission` runs. The page shows the link only when `IsValid && IsUpdated`.
- **C**: pattern A + OTP + photo acceptance + more fields that the DB defines + document upload to Drive + `Validate_ApplicantAdmitDownload`. The DB returns `IsAllowed`, `CurrentStage`, the document rules and the photos (`GetAdmitPMTPET_Cons24.aspx.cs:260-797, 1199-1216`).

PDF content:

- the logo and the image of the board signature
- the candidate photo, signature and QR from the DB paths. If a path is HTTP, the code downloads the file with `WebClient` (`GenAdmit.cs:23222`).
- a Code-39 barcode of the roll no or the application no
- a **hard-coded "IMPORTANT INSTRUCTIONS" block in each generator**. An example is the Gorkha/Garhwali/Rajbanshi/ST certificate rule for PMT (`GenAdmit.cs:9740, 12972`).

---

## 3. How each drive is made configurable

### 3.1 Settings that come from the database (for each `ExamID`)

| Table / SP | What it holds | Used by |
|---|---|---|
| **`MST_Exam`** (through `Get_ExamByID`, `Get_ExamDetailByID`, `Get_ExpiryDate`) | Names, advertisement no., short description, eligibility/board/FAQ/how-to-apply links, disclaimer. **Dates**: `OpeningDate`, `SubmissionLastDate`, `EditStart/EndDate`, `UBIStart/EndDate` (challan), `RePrintStart/EndDate`, `EditWindowStart/EndDate`, `EditReprint*`, `OtherPayStart/EndDate`, `OtherPayLinkActive`. **`DOBAsOn`** (age cut-off date). **Fees**: `ApplicationAmount`, `ProcessingCharge`, `BankCharge`, `ESahajCharge`, `AccountNo`, `Branch`. Flags: `ShowEWS`, `ShowAadhar`, `ShowGenderText`, `MinPercentOfMarks`, `Active`. **`ValidateDOB` (name of the age SP)**. `EditAllowedMultiple`, `MaxEditAllowedTimes`, `EditFormPageName`, `EditValidatePageName`. `FormPageName`, `FormPageOffline`, `PageName`. `PaymentRedirectURL`, `PaymentCallBackURL`, `PaymentCallBackURLOtherPay`, `PaymentLinkExpiryInSec`. `OnlineSourcePath`. `BoardID`. | `SQL/Get_ExamByID.sql:31`, `SQL/Get_ExamDetailByID.sql:29-41`, `PostDetail.aspx.cs:54-90`, GD:518, 960-968 |
| **`MST_Category`** | Age bands for each (ExamID, CasteID, StateID, Gender, AllowedFlag): `BornNotBefore/After` (normal), `BornNotBeforeOA/AfterOA` + `MinAgeOA` (departmental / civic volunteer), `BornNotBeforeEx/AfterEx` + `MaxAgeEx` + `MinAgeEx` (ex-serviceman / home guard / NVF). Also the category list for each state, exam and gender. | `SQL/Get_ValidateDOB*.sql`, `Get_StateWiseCaste` |
| `MST_ExServiceHomeGuard` | Options for each exam and state (ExHomeID, labels) + `MinYrExp` | `Get_ExServiceHomeGuard`, `Get_ExservicemenMinExpYr` |
| `MST_Gender` | Allowed genders for each exam and post type, order, **declaration text** | `Get_GenderByPost(ExamID,'D')`, AF:5699-5723 |
| `MST_PostOption` | Allowed post options and preferences, by gender | `Get_PostOption` (AF:648-689) |
| `MST_EWSFLag`, `MST_ExemptedCategory` | EWS options. Exempted categories (NCO). | `Get_StateCasteWiseEWS`, `Get_ExemptedCategory` |
| Sub-category tables | Sub-caste for each state and caste | `Get_StateCasteWiseSubCaste`, `Get_SubCategoryList` |
| `MST_SportsQuotaFlag`, sports tournaments | MSP flag and the **min/max date range** for a sports achievement | `Get_MSPSportsFlag`, `Get_SportsTournament`, `Get_SportsQuota` |
| `MST_PaperLanguage`, SRW language | Exam paper language. Speak/read/write language for each district, state and exam. | `Get_PaperLanguage`, `Get_SRWLanguage` |
| Board / UG board / institutes | Lists of qualification boards | `Get_QualificationBoard`, `Get_UGBoard`, `Get_ComputerInstitute` |
| Geography | State, district, PS, PO, rail station, `MST_StateStartPin` | `Get_State`, `Get_District`, `Get_PS`, `Get_PO`, `Get_RS`, `Get_CheckStatePin` |
| `MST_SlangWords` | Profanity list for names and addresses | `Get_CheckSlang` |
| `MST_PreviewCheckList` | Preview fields, marks, mandatory flag | `Get_AllMSTPreviewCheckList` |
| `MST_PaymentGateway`, `Mst_PgTypes` | Allowed gateways and pay modes for each exam | `Get_PaymentGateway` |
| `MST_CategoryAllowedEdit` | Allowed category changes in the edit flow | `Get_ValidateCasteBeforeUpdate` |
| `MST_UBABOption` | UB/AB branch options for each exam and sex | `Get_UBABOption` |
| Admit / upload masters (SPs not in `SQL/`) | `Allwd`, rejection reasons, venue/date/roll, output folder name, **document list with size/MIME rules**, more fields (type, format, range, required, skip text), acceptance text, `CurrentStage`, `IsAllowed` | `Get_AdmitDataByApplicationNoONL*`, `Get_ApplicantUploadAllowedInfo`, `Get_RejectionReason` |
| Notices, boards | Landing content | `Get_NoticeDetails`, `Get_DistinctBoardName`, `Get_BoardDetails` |
| `mst_googleApps`, `DAT_googleApp_AccessTokens`, Drive folders | Google OAuth client, refresh token, cached tokens, folder IDs | `GoogleDal.cs:26-63` |
| `MST_EmailSMSSettings` | SMS user/sender/host, email sender settings | `Utility.SendSMSNewAPISMSResponse` (`Utility.cs:716-722`) |

### 3.2 Behaviour for each drive that data selects but separate SQL implements

- `MST_Exam.ValidateDOB` selects the age SP: `Get_ValidateDOB` (base), `Get_ValidateDOB_WBPCons24`, `Get_ValidateDOB_SI24` (same as WBPCons24), and the dated backups (`_01102016`, `_26042018`, `_29022024`). The base variant and the WBP variant **have a different Home Guard rule** (see 4.1).
- SQL script sets for each drive: `SQL/KP_SILSI/` (KP SI/LSI versions of the form SPs, with e-Sahaj variants), `SQL/ShortPayment_SQL/` (Warder 2023), `SQL/EditPage_Proc*` (edit window).

### 3.3 Hard-coded for each drive in code

C# (AF):

| Rule | ExamID condition | Ref |
|---|---|---|
| Fee text on the page | for each ExamID | AF:117-126 |
| Declaration text | for each ExamID | AF:147-171 |
| Departmental employee not allowed | 32, 34 | AF:923-926, 2483-2489 |
| Post option + preference required. For other exams, they must be empty. | 33 only | AF:2191-2269 |
| ExSrv rules and messages ("Home Guard in KP / CV in KP" vs "Home Guard in WBP / CV/VPV in WBP / NVF in WBP"). ExSrv must be N for 33. | 32 vs 34 vs 33 | AF:2421-2471 |
| Class X tick required | 32, 34 | AF:2659-2665 |
| Class X + HS + UG all mandatory | 33 | AF:2725-2848 |
| MSP (sports) allowed / required Y/N | 32, 34 allowed. 33 not allowed. | AF:2932-2992 |
| Paper-III language required | 33 | AF:4003-4005 |
| Previous attempts (max 3) as a departmental candidate | 33 | AF:4121-4189 |
| Category fee rule G/A/B vs C/T | all | AF:3525-3568 |
| Domicile other than WB → UR only | StateID 36 = WB | AF:2375-2378 |
| The edit page checks a KP-2022 page name (copy-paste error) | — | AF:3647 |

JavaScript: `js/applicantCons24.js` has about **200 `ExamID == 32/33/34` branches**. These branches control show/hide, labels, defaults, organisation auto-fill ("KP"/"WBP") and the preview HTML. For example, exam 33 forces ExSrv/MSP/Exempted to N. References: JS:1940, 2233-2240, 3053, 3188-3192, 3486, 3620-3638, 3784-3899, 4059-4099, 5074, 5451, 5524-5541, 5692-5707, 8530-8640, 10419-10743, 11067-11074.

Full pages and classes for each drive or stage:

- Admit: each (drive, stage) has one `.aspx` + `.cs` + `Response` page + JS + generator. `GenAdmit.cs` has 16 generators. Each generator has about 1,450–1,800 lines, and any two generators are 88–97 % identical. The page pairs are 94–99 % identical. `admitWECons24.js` and `admitKPPWTCons24.js` are byte-identical.
- Form: `ApplicationFormCons24`, `ApplicationFormCons24Edit`, `ApplicationFormWA23RePay` (5.6–6.0k lines each). JS: `applicantCons24.js`, `applicantCons24Edit.js` (about 4.4k lines differ), `../js/applicantCons24.js` (older), `../js/applicantCons24Sahaj.js` (e-Sahaj kiosk variant).
- Category change: `GetCategoryChangeCons24` vs `GetCategoryChangeSILSI24`. They use different SP suffixes.
- Look-ups: `GetApplicationNoByMobile` vs `_KP`. They differ only in the class name.
- Hard-coded values:
  - admit page titles and dates (for example the certificate deadline "31/12/2025", `GetAdmitWT_Cons24.aspx:477`)
  - old "Forest Guard, 2017" text
  - Google account `GaccId = 2` (admit) / `1` (tickets)
  - the biometric host
  - a redirect to `GetAdmitWT_SILSI20.aspx`, which does not exist
  - the output folder in `GetAdmitWT_KPSILSISER`.

Conclusion for the rewrite: dates, fees, age bands, options and lists are already data-driven. But these items are code: **the variants of the eligibility logic, the rules for education, ExSrv, MSP and post options, the fee rules by category, the instruction text, the PDF layouts and the page flow of each stage**. The rewrite must use a rule configuration for each drive, not `ExamID` branches. This configuration must hold the eligibility rules, the required sections and fields, a fee matrix by category, the document list and the admit templates.

---

## 4. Validation rules

### 4.1 Age and relaxations (server, DB-driven)

- The server calculates the age again with `Get_AgeFromDOB(DOB, MST_Exam.DOBAsOn)`. The result must be equal to the "Y-M-D" age from the client (AF:2630-2646).
- Parameters of the age SP: DOB, ExamID, CasteID, StateID, ExSrv, ExpYY/MM/DD, PTAppl (departmental), Gender (AF:927-930).
- Logic of `Get_ValidateDOB_WBPCons24` (`SQL/Get_ValidateDOB_WBPCons24.sql`):
  - Departmental (`PTAppl='Y'`): the DOB must be in the OA band (:40-70).
  - Civic Volunteer (`ExSrv='C'`): service years ≥ `MinYrExp`, (age − service) ≥ `MinAgeEx`, and the DOB must be in the OA band (:76-130).
  - None (`N`): the DOB must be in the normal band (:133-159).
  - Ex-serviceman (`Y`/`E`), Home Guard (`H`), VPV/NVF (`V`): for H and V, the minimum experience and the minimum age after service apply. Y and E are exempt. The DOB must be in the Ex band (:161-260). The arithmetic relaxation by service length (`MaxAgeEx + ExpYY`) is commented out (:205-233).
  - Base `Get_ValidateDOB`: Home Guard uses the **normal** band plus the minimum experience (`SQL/Get_ValidateDOB.sql:74,131-185`).
- The category relaxations (SC/ST/OBC) are only different date bands in the `CasteID` rows of `MST_Category`. The code has no relaxation arithmetic.
- Code values: Category G=UR, A=OBC-A, B=OBC-B, C=SC, T=ST; ExSrv N/Y/E/H/C/V; State 36 = West Bengal.

### 4.2 Height / chest / physical standards

**The online application does not capture or validate these standards.** The form, the JS and the SPs have no height or chest fields. These standards appear only as instruction text on the PMT/PET admit cards (Gorkha/Garhwali/Rajbanshi/ST relaxation certificates, `GenAdmit.cs:9740, 12972`). The PMT/PET results come through the admit SPs (`Allwd`, rejection reasons).

### 4.3 Domicile, category, gender

- If the permanent state is not WB, the category must be UR (AF:2375-2378). The category list is filtered by state, exam and gender (`MST_Category`).
- The form asks for EWS only if `ShowEWS='Y'`, and only for UR (AF:2381-2402).
- Exempted category: only for WB. If the value is Y, the NCO reg. no. is required (AF:4052-4069).
- The gender options come from `MST_Gender`. The transgender declaration is required if `ShowGenderText='Y'` and the gender is T (AF:2178-2189, JS:1553-1580).
- The husband's name applies only to a married female (JS:1481-1528).

### 4.4 Names and text

- Names: letters and spaces only. The father's name is mandatory (AF:2303-2352). Maximum lengths: first name 20, full name 62, parents/husband 45 (JS:2386-2397). A name cannot have 3 identical letters in sequence (`norepeat`, JS:1033).
- Profanity check on names, boards, addresses, PS and PO (`Get_CheckSlang`).
- Address/PS/PO: regex `^[a-zA-Z0-9-.,_+=/()&\s]+$`. The PIN must be > 100000, and its first digit must match the state (`Get_CheckStatePin`) (AF:3849-4255).

### 4.5 Contact and identity

- **Mobile:** 10 digits, and the first digit cannot be 0 (`Convert.ToInt64(...).Length == 10`) (AF:2655-2658, `Signup.aspx.cs:229-235`, JS:1166-1180). The form has no rule that the first digit must be 6–9. The admit pages use `^[6-9]\d{9}$`.
- **Email:** required. It must start with a letter or a digit. Regex: `^([a-zA-Z0-9_\-\.]+)@[a-zA-Z0-9-]+(\.[a-zA-Z0-9-]+)*(\.[a-zA-Z]{2,4})$`. The client allows a maximum of 35 chars (AF:3029-3043, `Signup.aspx.cs:189-222`, JS:1017, 2633).
- **Aadhaar:** optional. The form shows it if `ShowAadhar='Y'`. Client mask/regex: `^[2-9]{1}[0-9]{3}\s[0-9]{4}\s[0-9]{4}$` (JS:227, 1201-1219). The server allows only digits and spaces (AF:2353-2362). Only some admit pages use Verhoeff (`AadhaarValidator.cs:34`), for example `GetAdmitWT_Cons24.aspx.cs:671`. The form does not use Verhoeff.
- Password: ≥ 8 chars, with no complexity rule (`Signup.aspx.cs:243-256`).

### 4.6 Education

- Exams 32/34: Class X is required. HS and UG are optional, but if the candidate starts one, it must be complete. Exam 33: X, HS and UG are all required (AF:2659-2848).
- Class X year: 4 digits, ≥ DOB year, < current year (AF:2682-2698, JS:683-713). The earlier +13 rule was relaxed on 31/08/2023. HS year ≥ X + 2. UG year ≥ HS + 2 (JS:513-560).
- Each level: grade or %. The % must be ≥ `MST_Exam.MinPercentOfMarks` and ≤ 100 (AF:2850-2865, JS:575-606).

### 4.7 Ex-serviceman / Home Guard / Civic Volunteer / departmental / sports

- 32/34: the ExSrv choice is required. If the choice is not N, the service length must not be zero. For a choice other than N or E, `ServiceYear ≥ MST_ExServiceHomeGuard.MinYrExp` (AF:2421-2463). Client: ≥ 3 years for a choice other than N/E, ≤ 40 years, months ≤ 11, days ≤ 29 (JS:1110-1164).
- 33: ExSrv must be N. Departmental Y/N is required (AF:2465-2497). Previous attempts: the year must be ≥ the UG year and < the current year, with a maximum of 3. If all 3 are filled, the form rejects the input (AF:4121-4189).
- MSP: Y needs the area, the discipline and the from/to dates. The from-year must be ≥ DOB + 7. The dates must be in `MST_SportsQuotaFlag.MinDate..MaxDate`, and from < to (AF:2932-3026, JS:783-826).

### 4.8 Language

- The speak/read/write language is required. The options come for each district, state and exam (`Get_SRWLanguage`). The paper language is required for exam 33 (AF:4003).

### 4.9 Files

See 2.5. Summary: photo JPG 10–50 KB, signature JPG 10–30 KB (legacy handler 5–20 KB), Aadhaar PDF/DOC 100–300 KB, and fixed crop ratios. The PMT/PET documents follow the DB rule, but **only the client checks them**. Nothing checks the ticket attachments.

### 4.10 Duplicate checks

- Signup: unique email, mobile and username (`Validate_ApplicantUserNew`).
- Application: one for each (ExamID, user) (`Get_CheckUserPreviousApplication`, `Get_ApplicationInfoOnline`).
- The duplicate check at person level (Name + parents + DOB, `Get_DuplicateChecking`) is **commented out** (AF:1880-1894).
- Edit: the maximum number of edits is `MaxEditAllowedTimes`. UB/AB: `CheckUBABSubmitted`. Payment: the code writes a second payment to `MST_BankCSVError`.

### 4.11 Preview

All checklist items must be ticked, and the sum of the marks must be equal to the master sum (AF:5474-5508). The count check compares a list with the same list, so it is always false (AF:5484).

---

## 5. Integrations

| Integration | How | Credentials location | Reference |
|---|---|---|---|
| **SMS** | Queue table `DAT_SMSOutBox` (`Insert_SMSOutbox`, DLT template IDs). An external service sends the queued SMS. Some admit and category OTPs use a direct send through `SendSMS.SendSMSByID`. This method sends a POST with JSON to an Azure-hosted notification API (`eiipl-notification.azurewebsites.net/.../send-smsserv-php`), with a 1 s delay for each SMS. | Sender/user/host in the DB table `MST_EmailSMSSettings`. API URL in `SiteConstants.cs:31`. | `SendSMS.cs:23-101`, `Utility.cs:707-790` |
| **Email** | Queue table `DAT_EmailOutbox` (`Insert_EmailOutbox`), and direct send through the **Zoho ZeptoMail** REST API (`api.zeptomail.com/v1.1/email`, template batch) with retry and back-off | **API keys hard-coded** in `App_Code/SendEmail.cs:299` and `:383`. Sender settings come from the DB. | `SendEmail.cs:20-470` |
| **Payment** | External payment portal (PayU hosted checkout `HCPU`, BillDesk `BDSK`) through redirect URLs that the DB builds. Also the legacy direct BillDesk pages. | `web.config:125-139` (`MerchantID`, `SecurityID`, `CheckSumKey`, `AppCheckSumKey`, `PaymentURL`, `ResponseURL`). URLs in `MST_Exam`. | section 2.6 |
| **Banks (offline)** | PNB / UBI challans, bank CSV import | — | `PNBChallanOnline.aspx`, `UBIChallan*.aspx`, `SQL/Insert_BankCSV.sql` |
| **Google Drive** | All photos, signatures, Aadhaar files, certificates, application PDFs, UB/AB PDFs and ticket attachments. The browser uploads directly with an access token from the server (Drive v2 upload, v3 read). The server refreshes the tokens at `oauth2.googleapis.com/token`. | OAuth client ID/secret/refresh token in the DB table `[employment].[mst_googleApps]`. Tokens in `DAT_googleApp_AccessTokens`. **The client secret and the tokens are also in a comment block** at AF:5725-5774, and probably in AFE. | `GoogleAuthService.cs:64-155`, `GoogleDal.cs:26-63` |
| **Azure** | Azure SQL databases and the Azure-hosted SMS API. The application uses **no Azure Blob Storage**. | `web.config:21, 108-112` | — |
| **Crystal Reports** | `Report/PrlimAdmit.rpt` and `PrlimAdmit_SILSISERKP23.rpt` for legacy admit cards. `ConsAdmit.rpt` is not used. | — | `GetAdmitWT_KPSILSISER.aspx.cs:122,243`, `GetAdmitWT_SILSI24.aspx.cs:321,474` |
| **PDF / barcode / QR** | iTextSharp, BarcodeLib (Code 39), MessagingToolkit.QRCode, Hiren.Converter | owner password hard-coded | `GenAdmit.cs`, `CreateApplicationFormPDF*.cs` |
| **reCAPTCHA v1** | `Recaptcha.RecaptchaValidator` in the form pages (old API) | **private key hard-coded** at AF:5601 (also AFE:5812, WA23RePay:5482 region) | |
| **Venue biometric app** | Root `*.ashx` JSON endpoints (exam code, coordinator OTP, fingerprint templates, attendance photo update) | none (no auth) | section 6 |
| **e-Sahaj** | Kiosk channel. Accounts that e-Sahaj creates cannot log in online. Sahaj SP variants and `ESahajCharge`. | — | `SQL/Get_ApplicantLoginNew.sql:64`, `../js/applicantCons24Sahaj.js`, `SQL/migrate_sahaj_to_appl_form/` |
| **Image proxy** | `service/GetImageOri.ashx?URL=` → `WebClient.DownloadData(URL)` | — | `Utility.cs:291` |

---

## 6. Code quality and security issues (for the rewrite)

### 6.1 Critical

1. **Forgeable payment success.** The legacy `OnlinePaymentResponse.aspx` and `OnlinePaymentResponseSS.ashx` are deployed. They verify against `CheckSumKey`, which is in `web.config`. A person with the key can post a signed `0300`. The trigger then marks the application as paid and submitted. `ApplicationFormCons24Edit.aspx.cs:3828-3958` contains test code that builds such a fake success.
2. **No amount reconciliation.** No SP compares the gateway amount with the payable amount. The SP stores the amount that the client sends.
3. **OTP returned to the browser** on the PMT/PET and interview admit pages. `ApplicantDataForAdmit_PMTPET.cs:35-40` has the public fields `MobileOTP`/`EmailOTP`. `GetAdmitPMTPET_Cons24.aspx.cs:466,471` fills them, and line :400 returns them.
4. **The OTP logic is weak everywhere.** The code uses one OTP value for mobile and email, and it accepts either one (`Signup.aspx.cs:317, 667`; `GetAdmitWT_Cons24.aspx.cs:769`). In the category-change flows, the target mobile comes from the client JSON (`GetAdmitWT_Cons24.aspx.cs:603-640`). The OTP comes from `RAND()` and is valid for 2 hours.
5. **Google Drive token exposure.** `GetAcc` (AF:1023-1045) and `GetGoogleToken` (`GetAdmitPMTPET_Cons24.aspx.cs:801-821`, no session check) give a live Drive token to the browser. The code makes the uploaded photos and Aadhaar files public (AF:1066-1079).
6. **Biometric endpoints with no authentication.** `GetApplicationBioByVenueID.ashx:52` returns the names, DOB, roll, photos and fingerprint templates and images of a full venue from a venue ID. `Updt_AttnBioPhoto.ashx:49` writes attendance for any application.
7. **SSRF / local file read.** `service/GetImageOri.ashx:22` fetches any URL.
8. **IDOR on page methods.** The form, payment, upload, category and admit methods trust `ApplicationID`/`ApplicationUserID`/`ApplicationSLNo` from the client JSON (AF:1712-1714, 2122, 3585, 4687, 5352; `GetAdmitPMTPET_Cons24.aspx.cs:824-1197`; `GetCategoryChangeCons24.aspx.cs:436-500`). `UBIChallan.aspx` shows personal data from a plain query string without login.
9. **Plaintext passwords.** The application stores and compares passwords in plaintext. The password reset sends the new password in clear text without an OTP (`Login.aspx.cs:129-197`).
10. **Secrets in source and config.** This document gives the locations only:
    - DB connection string and DB credentials (`web.config:18-21, 81-112`), and a credential that is commented out at `web.config:55`
    - `machineKey` (`web.config:38`)
    - payment keys (`web.config:127-136`)
    - ZeptoMail API keys (`SendEmail.cs:299, 383`)
    - reCAPTCHA private key (AF:5601)
    - Google OAuth client secret and tokens in comments (AF:5725-5774)
    - AES key/IV/salt (`Utility.cs:157,179`, `CryptoAlgo.cs:15-19`)
    - PDF owner password (15 places in `GenAdmit.cs`)
    - DB password literals in active admit code and in admit code that is commented out (`GetAdmitWT_KPSILSISER.aspx.cs:103,232`, `GetAdmitWT_SILSI24.aspx.cs:109,310,463`, `GetAdmitPMTPET_Cons24.aspx.cs:109,114` and others)
    - a SQL login password in each `azure_scripts/*.sql`.

    All of these secrets must be rotated.

### 6.2 High

- The code writes the admit PDFs to the web root at predictable paths (`<folder>/<venue>/<appno>.pdf`). The `A`/`D` tokens are deterministic, do not expire, and use a hard-coded key.
- Pages with personal data have weak proof or no proof: `GetCategoryInfoByApplicationNo` (Aadhaar no. + Aadhaar mobile from the app no. only), `GetApplicationNoByMobile*`, `GetApplicationPDF`, `GetAdmit`. There is no CAPTCHA and no rate limit. So a brute-force attack on the DOB for a known application number is possible.
- PII on disk in the web root: `XMLDoc/*.json`, `OrgPicOnline/`, `CroppedPhoto/`, `CroppedSign/`, admit PDFs. The error-log tables contain PII and OTPs.
- Path traversal: `UploadCropImageData` maps paths from the client (AF:4766, 4806). `AjaxFileUpload.ashx` builds folders from the query string, with no auth.
- XSS: the code puts DB messages and exception text into `<script>alert('...')</script>`. `OnlinePaymentComplete.aspx.cs:19` writes the query string without encoding. Request validation is disabled (`web.config:57,77`).
- `customErrors Off`, `debug=true`, `Access-Control-Allow-Origin: *`, `viewStateEncryptionMode=Never`, `enableEventValidation=false`.
- The SQL logins have `db_owner` (`azure_scripts/*`).
- The server does not validate the size and type of uploaded documents for Drive uploads and ticket attachments.

### 6.3 Correctness bugs

- The preview count check is always false (AF:5484).
- The category-change guard dereferences null (`if (obj == null) { if (obj.Code != 1 ...`, AFE:2342-2349).
- `Get_ApplicationEditWindowExpiryByID` swaps the start and the end in the output.
- The signature size limits on the client and on the server are different.
- `Get_PostOption.sql` defines 3 parameters, but the code sends 5. So the `SQL/` folder is older than production. Also, `ShowGenderText` is not in `Get_ExamByID.sql`.
- The payment triggers read `inserted` into scalar variables, so they process a multi-row update only one time. `OFTransactionID` and `StatusOrder` use `max+1`.
- The old BillDesk page sends a plain-text error code to an error page that expects encrypted values.
- `Signup.VerifyOTP` dereferences null if one OTP response is missing (`Signup.aspx.cs:665-667`).
- Some SPs still use `GETDATE()` (UTC on Azure) and not `UDF_GlobalCurrentDate`.

### 6.4 Maintainability

- The code has much duplication:
  - three form code-behinds of about 6k lines each
  - four JS copies of about 13k lines each
  - 16 admit generators with about 20k lines in total. One template engine can replace them.
  - admit pages that are almost identical
  - `_old` and dated copies of pages and SPs, deployed in the web root (`Signup_old`, `OnlinePaymentResponse_05022015`, `AjaxFileUpload_old.ashx`, `Get_ValidateDOB_26042018.sql` ...)
  - about 3,000 lines of validation that are commented out (AF:1103-1690).
- The business rules are split across C#, JS, T-SQL and master data. There is no single primary record for the rules.
- The SP parameters are positional (up to about 70), with no types.
- There are no tests and no CI. The binaries are in `.rar` files, and source archives are in the web root.
- Old libraries: .NET Framework Web Forms, jQuery 1.9 + migrate, jQuery UI 1.10, reCAPTCHA v1, iTextSharp 5 (AGPL/EOL), Crystal Reports, Google Drive v2 API, RestSharp 106, code paths for IE only (`msToBlob`, ActiveX).
- The session mode `InProc` prevents scale-out. The code uses one session key for different models.
- The stray file `App_Code/GoogleAuthService.cs1` is in the code. An unused exceptions namespace from another project is also in the code.

---

## 7. Top-level repository folders and files

| Item | Summary |
|---|---|
| `AGENTS.md` | A short agent guide: Web Forms .NET 4.8.1, SQL Server through `DBHandler` SPs, no npm/tests. It maps the Constable 2024 PMT/PET admit (+ document upload) and the written-exam admit to their pages, JS, Response pages, SPs and `GenAdmit` methods. It gives the session key `SSN_ADMIT_LOGIN`. Conventions: eligibility and stage come from SQL, PMT/PET docs go to Google Drive, and the Response page makes the admit PDFs with encrypted `A` + `D`. Verification is through IIS/F5. The guide tells the reader not to commit secrets. |
| `.github/copilot-instructions.md` | Three generic "@azure" rules for Copilot (use Azure tools / best practices). Nothing in it is specific to the project. |
| `SQL/` | About 133 T-SQL scripts (UTF-16 LE) for the `employment` schema: login/signup/OTP (`Get_ApplicantLoginNew`, `Validate_ApplicantUserNew`, `Insert_ApplicantUserNew`, `Send_OTP`, `verifyOtp`, `Generate_OTP`, `Check_NextOTPSendTime`), form CRUD (`Insert/Update_Application*Online`, `Get_ApplicationFormByIDOnline*`), look-ups, age validators (`Get_ValidateDOB*`), payment (`Insert_OnlineTransactionResponse`, `TRG_OnlinePaymentResponse`, `Update_OfflineOnlinePaymentStatus`, `Insert_BankCSV`), messaging (`Insert_EmailOutbox`, `Insert_SMSOutbox`, `Get_SMSTextToSend*`), Google Drive tables, UB/AB, sequences, one-off data fixes. Subfolders: `EditPage_Proc/` and `EditPage_Proc_Multiple_Edit/` (edit-window functions, SPs, trigger), `KP_SILSI/` (KP SI/LSI + e-Sahaj SP variants, `TicketIssue/`), `SMS_Changes/` (DLT SMS changes), `ShortPayment_SQL/` (Warder 2023 repay), `migrate_sahaj_to_appl_form/`. The folder has several dated copies. The folder is **not in sync with production** (see 6.3). The admit-card SPs are **missing** from this folder. |
| `NEW_SQL_CHANGES/` | 7 payment scripts for the external-portal design: `Get_PaymentGateway`, `TRG_OnPaymentTransactionUpdate` (links the external portal to the final submission), `Update_ApplicationPaymentOthersOnline` (txn no., encrypted URLs, payment row), `Update_OfflineOnlinePaymentStatusPaymentTransaction` (main reconciliation, 2023-04-08) and its 2022-10-17 predecessor, `Validate_PaymentResponse`, and `payment_id_Updated.sql` (ad-hoc back-fill on the PayU tables, not for deployment). |
| `azure_scripts/` | 6 scripts that create one SQL login + user for each drive database (WBP Cons 24, KP Cons 24, KP SI 2023, SI/LSI 24, Warder 2023, Warder 2023 stage) with the schema `employment` and `db_owner`. Each script contains a password literal. The folder also has `sp_to_change_all_Proc_with_Text.sql`. This script changes each procedure that contains `getdate` to use `[employment].[UDF_GlobalCurrentDate]` (IST on Azure SQL UTC). |
| `js/` (top level) | The site does not serve these files: an older `applicantCons24.js` (no gender declaration, about 845 lines differ), `applicantCons24Sahaj.js` (e-Sahaj kiosk variant with registration OTP in the form and `ESahajCharge`), and a `style.css`. |
| `Edit_Window_PaymentInfo_Not_required` | A 203-line HTML fragment. It is a saved copy of the "Payment Details" tab (item "33. Payment Mode", `ddlPayMode`, amount boxes, `chkPayAccept`, `button_payment_details`). This tab was removed from `ApplicationFormCons24Edit.aspx` (step 5 commented out at :165, handler renamed `_NotRequired`). The fragment shows that applicants do not pay again in the edit window. The build does not use it. |
| `OnlineApplicationConstable_24.sln` | VS 2026 (v18) solution with one Web Site project, port 61213, precompile settings. |
| `.gitignore`, `.gitattributes` | Standard VS ignore and attributes files. |

---

## 8. Gaps and open questions

- `DataAccessHandler.dll`, `Common.dll`, `WebUtility.dll` and `Esskay.Web.Controls.dll` have no source in the repo. This analysis infers their behaviour (parameter derivation, retries, logging).
- **Resolved.** The admit-card, biometric, UB/AB-window, category-change and many look-up SPs are not in `SQL/`. On 2026-12-05, all database code objects were exported to `legacy/db_objects/`. `03-stored-procedure-analysis.md` analyses them. 8 names that the C# code calls still do not exist in any database (see `03-stored-procedure-analysis.md`, section 4).
- The external payment portal (PayU/BillDesk request signing, status API, callback) is a separate system. The team must get its code and its contract.
- The dispatcher service for the email/SMS outbox (it reads `DAT_EmailOutbox` and `DAT_SMSOutBox`) is not in this repo.
- The venue biometric client app that calls the root `*.ashx` endpoints is not in this repo.
- This analysis infers the ExamID → drive mapping (32/33/34) from the code text. The team must confirm it in the `MST_Exam` table of each database.
