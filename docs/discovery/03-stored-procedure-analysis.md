# 03 — Stored procedure analysis (legacy WBPRB online application)

Status: discovery, read-only. Date: 2026-12-05.
Input: the exported code objects in `legacy/db_objects/` (2,632 objects, 698 distinct names).
Related documents: [00-summary.md](00-summary.md), [01-code-analysis.md](01-code-analysis.md),
[02-database-analysis.md](02-database-analysis.md). The admin panel and the warder portal are in
04-admin-panel-and-warder-portal.md. This document does not repeat those documents.

## 0. Scope and method

### 0.1 Database aliases

All references use the form `DB/schema/type/name.sql:line`. The path is relative to
`legacy/db_objects/`. `DB` is one of these aliases:

| Alias | Folder in `legacy/db_objects/` | Drive |
|---|---|---|
| WC | `db_wbprb_constable_wbp_2024` | WBP Constable 2024 |
| KC | `db_wbprb_constable_kp_2024_live` | KP Constable 2024 |
| WS | `db_wbprb_silsi_wbp_2024` | WBP SI / LSI 2024 |
| KS | `db_wbprb_kp_silsi_sergent_2023` | KP SI / Sergeant 2023 |
| WA | `db_wbprb_warder_2023` | Warder 2023 |
| GL | `db_wbprb_global` | Global registry (admin users, verification) |

### 0.2 Method

1. I grouped the objects by name and by a hash of the text without comments and blank lines.
2. I sorted each name into one functional area with a name pattern. Then I corrected the
   misplaced names by hand. The area counts are therefore approximate.
3. I compared each version of a name with the other versions of the same name.
4. I read the active code (comments removed) of each procedure that the C# code calls, and of
   each procedure that holds a business rule.
5. I did not connect to a database. I did not run any object.

### 0.3 Conventions

- "Inferred" marks a statement that the code does not show directly. Examples are behaviour
  that depends on table data, or on a column value that the export masks.
- The export masks secrets. Where a secret value is relevant, this document gives only the file
  and the line.
- The SQL contains no active hard-coded `ExamID`. All procedures read the active exam from
  `employment.UDF_ConfigDataStr('EID')`. Commented values `ExamID=20`, `21` and `30` exist only in
  comments.
- "Now" in the SQL is `employment.UDF_GlobalCurrentDate()`. This function returns
  `GETUTCDATE()` plus the config value `MIND` in minutes. The default is 330 minutes, which gives
  IST. 12 files use `GETDATE()` instead (see 5.3).

## 1. Inventory

### 1.1 Objects by functional area

"Names" is the count of distinct names. "Objects" counts every copy in every database.
"Called" is the count of names that the active C# code calls (from the list of 170 names in 02).

| # | Area | Names | Objects | Called | Key objects |
|---|---|---|---|---|---|
| 1 | Sign-up, login, OTP | 24 | 105 | 14 | `Send_OTP`, `Generate_OTP`, `verifyOtp`, `Check_NextOTPSendTime`, `Get_ApplicantLoginNew`, `Insert_ApplicantUserNew`, `Get_ResetEmailMobilePassword` |
| 2 | Eligibility and age | 18 | 77 | 8 | `Get_ValidateDOB`, `Get_ValidateDOB_WBPCons24`, `Get_ValidateDOB_SI24`, `Get_AgeFromDOB`, `fn_ValidateAgeRestriction` |
| 3 | Form CRUD and masters | 81 | 400 | 57 | `Insert_ApplicationPersonalInfoOnline`, `Update_ApplicationPersonalInfoOnline`, `Get_ApplicationInfoOnline`, `Get_ApplicationFormByIDOnline`, `Get_ExamByID`, `Get_StateWiseCaste` |
| 4 | Fees and payment | 60 | 300 | 15 | `Update_ApplicationPaymentOthersOnline`, `Proc_pg_logPayuResponse_IUD`, `Proc_pg_postOperationPayuResponse_RUID`, `Update_OfflineOnlinePaymentStatusPaymentTransaction`, `TRG_OnPaymentTransactionUpdate` |
| 5 | Edit window | 20 | 100 | 13 | `Func_GetEditWindowExpiry`, `Func_Get_ApplicantEditAllowedStatus`, `Update_ApplicationPersonalInfoOnline_Edit` |
| 6 | Category change rounds | 42 | 87 | 24 | `Validate_CategoryChangeRequestApplicationSlNo(_New/_FWE)`, `Update_CategoryChangeReqFinalSubmission`, `Proc_CheckCandidateCasteUpdatePermission` |
| 7 | Admit card and windows | 24 | 78 | 13 | `Get_AdmitDataByApplicationNoONLWT`, `..._PMTPET`, `..._ONLWTFinal`, `..._ONLIntv`, `GetWindowActiveStatus*` |
| 8 | Roll number, venue, OMR | 30 | 104 | 0 | `UPDT_GenerateRollNoNew`, `Get_ProcessAnswer`, `Get_AnswerProcessByWTRoll_SetBased` |
| 9 | Interview | 65 | 114 | 6 | `Save_ApplicantIntvIndividualMarksDetails`, `Lock_CaptureData`, `Proca_IntvApplicantData_R` |
| 10 | Document upload and rules | 10 | 26 | 4 | `Get_ApplicantUploadAllowedInfo`, `Insert_ApplicantDocUpload`, `Validate_ApplicantAdmitDownload`, `ValidateCertDate` |
| 11 | Messaging (SMS, email) | 21 | 97 | 3 | `Insert_SMSOutbox`, `Insert_EmailOutbox` |
| 12 | Google Drive storage | 16 | 75 | 5 | `Get_GoogleAccount`, `Get_GoogleAccountByAccID` |
| 13 | Tickets | 8 | 40 | 2 | ticket insert and list procedures |
| 14 | Admin API (`dbo`) | 129 | 492 | 0 | `Proc_APILander_R`, `Proc_APIGlobalLander_R`, `Proc_GlobalUsrLogin_IUD` |
| 15 | Reports | 28 | 110 | 0 | `Get_*Report`, `UDF_Reports` |
| 16 | Utilities | 23 | 89 | 0 | `UDF_GlobalCurrentDate`, `UDF_ConfigDataStr`, `func_Encrypt`, `func_Decrypt` |
| 17 | Field verification, biometric, attendance | 34 | 71 | 0 | `Proca_Verification*`, `Get_FWEAttendancePhotoReConvert` |
| 18 | e-Sahaj and offline channel | 37 | 181 | 1 | Sahaj payment triggers and procedures |
| 19 | Dead, dated, backup, test | 28 | 86 | 0 | `*_29022024`, `*_14082026`, `*_old`, `Send_OTP_Test`, `*_Bappa`, `*_Subodh` |

The full name list per area is not in this document. It is in the analysis scratch output and
can be generated again from `index.csv`.

### 1.2 Spread of versions across databases

- 562 names exist in more than one database. 387 of these names have one identical text in all
  copies.
- The other 175 names have more than one version: 120 names have 2 versions, 34 have 3, 14 have 4
  and 7 have 5.
- The most changed names (5 versions) include `Get_ValidateDOB`, `Get_WTAdmitData` and
  `Send_OTP`.

### 1.3 Names in one database only

| DB | Count | Names or groups |
|---|---|---|
| WC | 65 | Interview document verification (`Get_ApplicantDetailsForDocVerification*`, `SP_save*Verification*`), the `TR_`/`TRG_` interview history triggers, photo conversion procedures, `ValidateExServicemenCVForUpdate`, the `_New` category-change set, the `_14082026` backups, `Send_OTP_Test` |
| KC | 2 | `Get_AdmitDataByApplicationNoONLWTFinal_old`, `Get_ValidateDOB_KP_APPPL` |
| WS | 8 | `Get_CategoryList`, `Get_DataForImageChecking`, `Get_IntvDate_ByBoard`, `Update_CategoryChangeReqFinalSubmission_new`, `Update_OTPValueCatChangeCapture_new`, `Update_SubcategoryCategoryFinalSubmission`, `Validate_CategoryChangeRequestApplicationSlNo_new`, `Validate_SubcategoryCategoryApplicationSlNo` |
| KS | 4 | `Get_FWEAttendancePhotoReConvert`, `Get_ValidateApplicantSubCatCapture`, `Update_SubCategoryFinalSubmission`, `Validate_SubcategoryApplicationSlNo` |
| GL | 57 | Global admin users, global API, verification venue and OTP procedures |

## 2. Business rules by area

### 2.1 Age and eligibility

The database decides age eligibility. The C# code only shows the result. The rule data is in
`MST_Category` (see 02 section 3).

**The validator.** `WC/employment/procedures/Get_ValidateDOB.sql` takes `@DOB`, `@ExamID`,
`@CasteID`, `@StateID`, `@ExSrv`, `@ExpYY`, `@ExpMM`, `@ExpDD`, `@PTAppl` and `@Gender`. It returns
`Status` 0 (valid) or 1 (not valid) and a message. The branches are:

| Condition | Age band used | More checks | Lines |
|---|---|---|---|
| `@PTAppl='Y'` (departmental) | OA band (`*OA`) | None. This branch does not filter on `AllowedFlag`. | 35-65 |
| `@ExSrv='C'` (civic volunteer) | OA band | `ExpYY >= MinYrExp` and `(AgeYr - ExpYY) >= MinAgeEx` | 71-128 |
| `@ExSrv='H'` (home guard) | Normal band | The same experience and minimum-age checks as C | 129-186 |
| `@ExSrv='N'` | Normal band | None | 187-214 |
| `@ExSrv` in `Y`, `E`, `V` | Ex-servicemen band (`*Ex`) | Experience checks only for `V` | 217-320 |

- The arithmetic relaxation for ex-servicemen is commented out in this version.
- If `@PTAppl` or `@ExSrv` has a value outside this list, the procedure returns no result set.
- Lines 293-304 cannot run. `@NewBeforeMax` is NULL at that point.

**Validator families.** Three families exist. The difference is mainly the band for home guards.

| Family | Objects | Home guard (`H`) uses | Notes |
|---|---|---|---|
| A | `Get_ValidateDOB` in WC, KC, WS. `KC/.../Get_ValidateDOB_KP_APPPL.sql` is the same as KC `Get_ValidateDOB`. | Normal band | KC and WS differ from WC only in message text and in a call to `exec Get_AgeFromDOB` in place of the table function. |
| B | `Get_ValidateDOB_WBPCons24` (WC, KC, WS), `Get_ValidateDOB_SI24` | Ex band | The versions differ only in message text. |
| C | `Get_ValidateDOB` in KS and WA (2023) | Ex band | No `@Gender` parameter. The category lookup has no gender. The ex-servicemen arithmetic relaxation is active (see below). WA also filters `CasteID` on G/C/A/B/T. |

Family C relaxation (`WA/employment/procedures/Get_ValidateDOB.sql:199-227`):
`NewBeforeMax = AgeAsOn - (MaxAgeEx + ExpYY) years - ExpMM months - ExpDD days`.
The limit becomes `MaxAgeEx - 3` for E/Y when `ExpYY=0` and `ExpMM<=5`, and for H/V when
`ExpYY<3`. The result cannot go below `BornBeforeEx`.

`Get_ValidateDOB_29022024` (WC, KC, WS) is the version before 29 February 2024. It has the
arithmetic relaxation active. No caller uses it.

**Which validator runs.** Two methods select the validator:

1. The C# code gets the name from data. `WC/employment/procedures/Get_ExamByID.sql:26` returns
   `isnull(ValidateDOB,'Get_ValidateDOB')`. The value comes from `MST_Exam.ValidateDOB`.
2. Other procedures hard-code the name:
   - WC: `ValidateCertDate.sql:97`, `ValidateDOBForUpdate.sql:72`, `ValidateCasteForUpdate.sql:78`,
     `ValidateExServicemenCVForUpdate.sql:119` and
     `Validate_CategoryChangeRequestApplicationSlNo_New.sql:320` call `Get_ValidateDOB_WBPCons24`.
   - WS: `ValidateCertDate.sql:94` and `:126` and `ValidateDOBForUpdate.sql:78` call
     `Get_ValidateDOB_SI24`. But `ValidateCasteForUpdate.sql:81` and
     `Validate_CategoryChangeRequestApplicationSlNo.sql:225` and `:236` call `Get_ValidateDOB`.
     The two families give different results for home guards.
   - KS: `ValidateCertDate.sql:126` and `ValidateDEPTForUpdate.sql:123` send 10 arguments,
     including `@Gender`. The KS `Get_ValidateDOB` has 9 parameters. These calls fail with
     "too many arguments" (inferred from the parameter lists. I did not run them).

**Other eligibility functions (WC, KC).** `sp_ProcessChangesFromPRB` uses these functions to apply
the Board memo changes:

| Function | Rule | Line |
|---|---|---|
| `fn_ValidateAgeRestriction` | M/F need DOB on or after 1994-01-01. T needs DOB on or after 1991-01-01. This is the UR limit for every category. The check does not apply to an Exempted change from N to Y. | 55, 64 |
| `fn_ValidateCasteChange` | A change from C/T (no fee) to G/A/B (fee) is rejected. | 38 |
| `fn_ValidateEWSChange` | EWS N to Y needs `CasteId='G'`. | 36 |

`sp_ProcessChangesFromPRB` reads `DAT_ChangesFromPRBViaMail` in `MemoDate` order. It writes
`DAT_ChangesAuditLog`. It updates the column of `DAT_DataForAdmit` that
`DAT_TypeColumnMapping` names, with `sp_executesql` (lines 202-208). The column name comes from
data, inside brackets. The procedure uses `GETDATE()`.

### 2.2 OTP, login and passwords

| Rule | Object and line |
|---|---|
| The OTP has 5 digits. It comes from `RAND()`, which is not a cryptographic source. | `WC/employment/procedures/Send_OTP.sql:22`, `Generate_OTP.sql:19` |
| The OTP is valid for 7,200 s. A new OTP is allowed after 180 s. | `Send_OTP.sql:34-35` |
| Older OTPs that are not verified get a soft delete. | `Send_OTP.sql:40-42` |
| SMS DLT template `1207166005457296983`. | `Send_OTP.sql:75` |
| The procedure returns the OTP value to the caller, then the SMS and email outbox rows. These rows include the SMS password and SMTP password columns (values masked in the export). | `Send_OTP.sql:206-212` (about) |
| `SendDual='Y'` sends the SMS and the email to the same identifier. | `Send_OTP.sql` |
| Verification checks equality and expiry. No attempt limit exists. | `verifyOtp.sql:18` |
| Login compares the `Password` column with the input. The export masks the right side. Plain-text storage is inferred. | `Get_ApplicantLoginNew.sql:28` |
| Sign-up stores `@Password`. | `Insert_ApplicantUserNew.sql:64`, `:78` |
| A procedure returns the stored password. | `Get_PasswordByApplicationUserID.sql:15` |
| Reset sets a new password and returns `UserName` and `Password`. | `Get_ResetEmailMobilePassword.sql:31-34`, `:47-50` |

`Send_OTP` versions: WA has no `SendOutput`. A WS comment shows a test OTP `66666`. WC, WS and KS
have a `Mode='T'` test branch, but the branch is commented out.

**Global admin login** (`GL/dbo/procedures/Proc_GlobalUsrLogin_IUD.sql`):

- Line 139 decrypts the stored password with `UDF_GlobalDencrypt`. This uses `EncryptByPassPhrase`
  with a fixed key. Line 149 compares the result with the input. The password is reversible.
- Lines 93-95: if 2FA is off, the OTP is `'000000'`.
- Line 193: the OTP is `RIGHT(REPLACE(RAND(),'.',''),6)`. It is valid for 4 minutes.
- Lines 196-199: if the config value `DOF` is set, the OTP is `'666666'`.

**Verification venue OTP (GL).** `Proca_VerificationSendOTP_R` does not make or send an OTP. It
only returns "OTP Sent". `Proca_VerificationValidateOTP_R.sql:77` compares the input with
`VerificationVenueUserMap.OTP`. A static OTP per venue user is inferred.

`func_Encrypt` and `func_Decrypt` (employment) use `EncryptByPassPhrase` with a default
passphrase. The export masks the passphrase.

### 2.3 Application number and form data

- `Insert_ApplicationPersonalInfoOnline.sql:210` takes
  `ApplicationID = next value for employment.OnlApplDistinctID`. The sequence is per season
  database. All exams in that database share it.
- Line 311 builds `ApplicationSLNo = PostAbbv + LPAD(ApplicationID, 8 - len(PostAbbv), '0')`.
- Line 333 sets `StatusOrder` to the maximum plus 1.
- The 2024 versions add `AadharNo` and `GenderDeclarationYN`. The same change applies to
  `Update_ApplicationPersonalInfoOnline(_Edit)`, `Get_ApplicationInfoOnline(_Edit)` and
  `Get_ApplicantProfile`. The 2024 `Get_ApplicantProfile` also adds the MSP and post-option
  columns.
- `Get_ApplicationFormByIDOnline` (2024) joins `MST_Gender` and `MST_ExServiceHomeGuard`. It shows
  Aadhaar as `XXXX XXXX nnnn`. It hard-codes the gender declaration text. The 2023 version
  hard-codes the labels 'NVF in WBP', 'HG in WBP' and 'CV in WBP'. A commented 2024 text says
  "in KP".
- `Get_StateWiseCaste(_Edit)` (2024) adds `@Gender`. `Get_MSPSportsFlag` (2024) returns `MinDate`
  and `MaxDate`.
- `Get_ExamByID` (2024, WC line 25) has an explicit column list. It hard-codes the image proxy
  prefix `https://repserver.applythrunet.co.in/PrintReport/HostImagePreview?URL=`. The 2023
  version uses `select *`.

### 2.4 Fees and the payment state machine

The SQL does not calculate the fee. It stores the amount that the caller sends. The fee values
are in `MST_Exam` (see 02 section 3).

**Payment link.** `Update_ApplicationPaymentOthersOnline.sql`:

- Lines 37-44: `OFTransactionSLNo = REPLACE(NEWID(),'-','')`. The link expiry comes from
  `MST_Exam`. The redirect URL is `PaymentRedirectURL + func_Encrypt(txn|expiry)`.
- Line 75: `OFTransactionID` is the maximum plus 1. Two parallel calls can get the same value
  (inferred).

**Gateway log.** `Proc_pg_logPayuRequest_IUD` logs the request with the amount and the hash.
`Proc_pg_logPayuResponse_IUD.sql:218-227` sets:

- `IsSuccessResponse = 1` when `status='success'`.
- `IsHashMatched = 1` only when the response hash equals `LocalHash` and the request hash equals
  the stored request hash. The external payment portal calculates `LocalHash`.
- The procedure does not compare the paid amount with the expected amount.

**Post-operation state machine.** `Proc_pg_postOperationPayuResponse_RUID` (and the BillDesk twin)
takes a "question" and answers it. The external payment portal decides the order of the
questions. The C# code of this portal does not call any `Proc_pg_*` procedure.

| Question | Effect | Lines |
|---|---|---|
| `check-aready-paid` | Returns whether the application is already paid. | |
| `check-mhpayid-already-in-used` | Returns whether the gateway payment ID is already used. | |
| `complete-as-success-txn` | Sets `StatusConsidered='S'` and `DataLocked=1`. It does not check `IsHashMatched` or the amount. | 39-75 |
| `ensure-aready-paid-by-current-txn-id` | Confirms that this transaction paid. | |
| `mark-as-refundable-txn` | Sets status `F`. | |
| `complete-as-failed-txn` | Sets status `R`. A hash mismatch returns `statusCode='Invalid Operation'`. | 118-125 |
| `mark-as-duplicate-txn` | Sets status `D`. | |

**Status update.** `Proc_pg_paymentStatusUpdation_UID`:

- Line 20: the procedure stops if the payment is already successful.
- Lines 22-32: status `S` sets `PaymentSuccessful='Y'`. Status `R` sets `'N'`. Other statuses do
  not change the flag.

**Gateway keys.** `Proc_selectPgKit_R` returns the BillDesk `CheckSumKey` and `SecurityID` and the
PayU salt from `Dat_pgKits_*`. The database stores these secrets.
`Proc_getPayableInfo_R` returns `TotalAmount` and `IsPaid` for a payment ID.

**Trigger chain to final submission.** `TRG_OnPaymentTransactionUpdate` is identical in all 5
drive databases.

1. The trigger fires on every update of the payment transaction table.
2. Lines 16-20 read `inserted` into scalar variables. A multi-row update processes only one row.
3. For `PayMode='O'` and `PayType='N'`, it calls
   `Update_OfflineOnlinePaymentStatusPaymentTransaction`.
4. If the status is `Y`, it calls `Update_ApplicationFinalSubmissionOnline`.
5. For `PayType='S'` (short payment), it calls the `_OtherPay` variants.

`Update_OfflineOnlinePaymentStatusPaymentTransaction` has 1,148 lines. It branches on `PayFlag`
and `PyMd`. A duplicate or late payment goes to `MST_BankCSVError` (see 01).

`TRG_OnlinePaymentResponse` (old BillDesk flow, code `'0300'`) and the Sahaj triggers also read
`inserted` as scalars.

### 2.5 Final submission

`Update_ApplicationFinalSubmissionOnline.sql:25` submits only when all of these are true:
`SubmittedFlag='N'`, `PaymentSuccessful='Y'`, `Step4='Y'` and `NextStepAllowed='Y'`. It sets
`SubmittedFlag='Y'` and `Step5`. Then it queues the email and the SMS. The payment trigger calls
it (2.4). The application number exists before payment (2.3).

### 2.6 Edit window

- `Func_GetEditWindowExpiry` returns "open" when now is between `EditWindowStartDate` and
  `EditWindowEndDate` of `MST_Exam`.
- `Func_Get_ApplicantEditAllowedStatus` returns `E` or `S` from
  `DAT_ApplicationForm_Edit.EditAllowed`.
- `Func_GetOtherPayWindowExpiry` and `Func_Get_ApplicantOtherPayAllowedStatus` do the same for the
  short-payment table.
- `TRG_DeleteOnlineApplicationFormOnEditFinalUpdate` copies the old row to
  `DAT_ApplicationForm_ApplicantRecord`. This trigger is set-based.
- For the rest of the edit flow, see 01 section 2.8.

### 2.7 Stage windows (hard-coded dates)

The stage window functions do not read `MST_Exam`. Each copy has the dates in the code at
lines 16-17. A new drive needs a code change.

| Function | WC | KC | WS | KS |
|---|---|---|---|---|
| `GetWindowActiveStatus` (written test admit) | 2025-11-09 15:00 to 2025-11-30 10:29:59 | 2025-12-06 to 2025-12-21 10:29:59 | 2025-09-28 to 2025-10-12 12:59:59 | 2025-08-02 to 2025-08-09 23:59:59 |
| `...PMTPET` | 2026-01-02 20:00 to 2026-01-21 23:59:59 | 2026-10-14 18:00 to 2026-11-07 16:59:59 | 2025-11-10 18:00 to 2025-11-27 16:59:59 | 2025-11-03 to 2025-11-14 |
| `...FWE` (final written exam) | none | 2026-11-20 00:00:01 to 2026-11-29 12:00 | 2026-02-10 20:00 to 2026-02-22 10:29:59 | 2025-12-22 12:00 to 2025-12-30 10:29:59 |
| `...INTV` | 2026-01-24 17:00 to 2026-02-12 23:59:59 | none | 2026-11-20 20:00:01 to 2026-12-03 16:00 | 2026-09-22 to 2026-10-01 |
| `...CasteChange` | 2025-12-12 to 2026-12-21 23:59:59 | none | 2025-10-30 to 2025-11-01 | none |

KC `Get_DataByApplicationNoCasteChange.sql:31` sets `@WindowActive = 0`. The KC caste-change
lookup is therefore always closed. WC line 23 calls `GetWindowActiveStatusCasteChange()`.

### 2.8 Admit card eligibility

All admit procedures take the application number and the DOB. They return a row with `Allwd`:

| `Allwd` | Meaning |
|---|---|
| 1 | Admit allowed. The row has the admit data. |
| 2 | `Rejected='Y'`. The row has `RejectedRemarks`. |
| 3 | "Rejected - " plus remarks. The candidate made a change (`IsUpdated=1`), but the change is not valid or not acknowledged. |
| 0 | Not found, or the window is closed. |

| Procedure | DB | Extra rules | Admit folder | Lines |
|---|---|---|---|---|
| `Get_AdmitDataByApplicationNoONLWT` | WC | A closed window raises an error and logs a row in `DAT_AdmitDownloadOpted_PE`. `G` with `EWS='Y'` shows as `E`. Special message for Sadgope. | `AdmitWECONS_24` | 32-45, 69-70, 78, 84 |
| same | KC | Same as WC except the message. | `AdmitKPPWTCONS_24` | |
| same | WS | `A` and `B` show as `O` (one OBC for SI). No log of the request. | `PESILSIAdmit_24` | |
| same | KS | Older 61-line version. | | |
| `Get_AdmitDataByApplicationNoONL_PMTPET` | WC | `PrelimSelectYN='Y'`, `Rejected='N'`, join to `DAT_DataForSubCatCapture`. | `AdmitPMTPET_Cons24` | |
| `Get_AdmitDataByApplicationNoONLPMTPET` | KC | As WC. | `AdmitPMTPET_KPCons24` | |
| `Get_AdmitDataByApplicationNoONLWTFinal` | KC | `CandidateFinalStatus='F'`, `FWERejected='N'`. Returns only 0 or 1. The C# `Get_RejectionReason` branch never runs for it. | | |
| `Get_AdmitDataByApplicationNoONLIntv` | WC | `FinalStatus='F'`, `PMTPETFit='Y'`, `Rejected='N'`, `FWERejected='N'`, `IntvRejected='N'`, `IntvSelcted='Y'`. A failure returns 0 with `IntvRejectedReason`. | | |
| `Get_AdmitDataByApplicationNoONL_INTV` | WS, KS | Uses `MST_CasteAllowedCasteAdmit_INTV` and `PMTCasteID`. Needs `IntvSelcted='Y'`. | | |

**Bulk admit data.** `Get_WTAdmitData`, `Get_WTAdmitData2nd`, `Get_PMTPETAdmitData` and
`Get_INTVAdmitData` return admit rows with a file path. The base path is hard-coded per copy:

| Object | WC | KC | WS | KS | WA |
|---|---|---|---|---|---|
| `Get_WTAdmitData` (line 22) | `G:\websites\wbprb.applythrunet.co.in_WBP_Cons_2024\` | `..._KP_Cons_2024\` | `..._WBP_SI_LSI_2024\` | `E:\websites\wbprb.applythrunet.co.in_KPSILSISER_2023\` | `K:\SILSI_2020\Online\` |
| `Get_PMTPETAdmitData` (line 20) | `..._WBP_Cons_2024\` | `..._KP_Cons_2024\` | `..._WBP_SI_LSI_2024\` | `E:\...KPSILSISER_2023\` | none |
| `Get_INTVAdmitData` | line 23, `..._WBP_Cons_2024\` | none | line 17, `..._WBP_SI_LSI_2024\` | line 23, `E:\...KPSILSISER_2023\` | none |
| `Get_WTAdmitData2nd` (line 18) | none | `..._KP_Cons_2024\` | `..._WBP_SI_LSI_2024\` | `E:\...KPSILSISER_2023\` | none |

`Get_WTAdmitData2nd` also hard-codes the exam date at line 44-45: KC `'29.11.2026'`, WS
`'22.02.2026'`, KS `'30.12.2025'`.

KS `Get_WTAdmitData` joins `ApplicationApprovalStatus` with `rejremarkid is null` and
`Rejected is null`. WA `Get_WTAdmitData` excludes `DAT_ApplicationPreRejection`.

### 2.9 Post-exam documents: the rules engine

The documents that a candidate uploads after the written test are controlled by data. Part of
that data is SQL text. The tables are `MST_DocToUpload` and `MST_AdditionFieldValue` (see 02).

**Entry.** `WC/employment/procedures/Get_ApplicantUploadAllowedInfo.sql` takes
`@ApplicationSlNo`, `@DOB` and `@IPAddress`.

1. It gets the start stage from `MST_PMTPETCasteInitStage` by `MainCasteID`.
2. If upload is not allowed, it resets the upload: it deletes the documents and field values and
   writes history.
3. Line 88 calls `Insert_ApplicantDocUpload` with `@IPAddress`.

The C# code sends `Utility.GetIPAddress()`. That method reads the `HTTP_X_FORWARDED_FOR` header
(`App_Code/Utility.cs:211-213`, see 01).

**Dynamic SQL.** `WC/employment/procedures/Insert_ApplicantDocUpload.sql`:

- Lines 68-73 build an `INSERT ... SELECT` string. The string contains
  `'''+cast(@IPAddress as nvarchar)+'''`, the `DocDescription` with `@var1` replaced by the
  tournament name, and `and '+@ApplicableFor`.
- Line 76 runs `EXECUTE(@SQLSMT)`.
- Lines 98-104 do the same for `MST_AdditionFieldValue.ApplicableFor`.

The stage source differs. WS and KS read `DAT_DataForAdmit` with `PMTPETFit` and `IntvSelcted`
(interview stage). WC reads `DAT_DataForAdmit_PMTPET` with `PrelimSelectYN` (PMT stage).

**Validation.** `Validate_ApplicantAdmitDownload` (WC. WS is the same as KS):

1. It opens a cursor on the documents and the extra fields of the current stage.
2. The column `ValueRule` holds a procedure name. The code runs `EXEC(@ValueRule + ' ' + ID)`
   (lines 56-58 and 141-142).
3. The stage moves forward. Stage 4 means "blocked" or "complete".
4. It writes `IsAllowed` and `Remarks` to `DAT_ApplicantUploadMaster`.

**Rule procedures that `ValueRule` names:**

- `ValidateCertDate` (WC) checks the date field against `ValueFrom` to `ValueTo`, or against today.
  If the date is not valid at stage 1 and a next stage exists, it checks the age again as UR (`G`)
  with `Get_ValidateDOB_WBPCons24`. If the candidate is eligible as UR, the new stage is 2. If not,
  `IsAllowed = OverRuleFlag`, the stage is 4, and the remark says the candidate took an age
  relaxation and must give an OBC-A/OBC-B certificate dated on or after `ValueFrom`.
- `ValidateFieldsToUpdate` lines 48-50 run `EXEC(@ValidationRule + ' ' + id)` from
  `MST_INTVFieldToUpdate`. `IsDirectRejection` applies. The result goes to
  `DAT_PMTPETFit.IsINTVFieldUpdtRejected`.
- `ValidateDOBForUpdate` and `ValidateCasteForUpdate`: line 41 hard-codes `FieldMSTID=5`
  (sub-caste). Lines 60-74 block a change away from ST when the candidate took the PMT relaxation
  and the sub-caste is Gorkha, Rajbansi or Garwali.
- `SP_INTVCISFieldToShow.sql:70` runs `EXEC(@SqlSMT)`. The string contains field names from
  `MST_INTVCISField` and `cast(@ApplicationSlNo as VARCHAR)`. The number is a `bigint`, so the
  input risk is low. The field names come from data.

### 2.10 Category change rounds

The candidate can change the category after the written test in some drives. The rules are in
the procedures. Many values are hard-coded.

**WC (`Validate_CategoryChangeRequestApplicationSlNo_New.sql`):**

| Rule | Lines |
|---|---|
| OBC (`O`) certificate on or after 2023-01-01 and before `IntvRescheduleDate`. | 58-79 |
| EWS (`E`) certificate on or after 2022-04-01 and before the interview. | 89-108 |
| Needs `NewCasteChangeAllowed=1`, `IntvSelcted='Y'`, `PMTCasteID` in A/B/G and `IsPresent=1`. | 164-181 |
| Age check again with `Get_ValidateDOB_WBPCons24` (E to G). | 320 |
| An OBC certificate before 2023 returns `IsAllowed=2` "Re-Validate". | 397-413 |

It writes the `*Final` columns and history to `DAT_DataForSubCatCapture_Hist_New`.

**KS (`Validate_CategoryChangeRequestApplicationSlNo.sql`):**

- Lines 115-126 and 253: the new category needs `PrelimScore >= DAT_PrelimCutOff.PrelimCutOff`
  for the same `CasteID` and `Sex`.
- Line 271: a PMT relaxation blocks a change away from ST.
- It checks the age again.

**Permission check.** `Proc_CheckCandidateCasteUpdatePermission` (WC) uses
`GetWindowActiveStatusCasteChange`. It blocks a candidate who already submitted and a candidate
who is not on the interview list. Only UR and OBC candidates can use it. WS line 26 hard-codes
`'2026-11-07'`.

**Version differences (code-called):**

| Object | Difference | Reference |
|---|---|---|
| `Get_NewCategoryChangeList` | KC reads `MST_CasteAllowedCasteAdmit_new`. KC blocks C/T candidates who applied as G/E/A/B (line 45). WC reads `MST_CasteAllowedCasteAdmit` and allows a second change from `NewOriCasteID` (comment dated 17/12/2025). | `KC/employment/procedures/Get_NewCategoryChangeList.sql:45`, `:56` |
| `Update_CategoryChangeReqFinalSubmission` | WC writes `IsAcknowledged`/`IsUpdated` and history to `_Hist`. KC writes both the `New*` and the `*Final` columns, with no history. WS writes `New*` and history to `_Hist_New`, and needs `NewCasteChangeAllowed=1`. | lines 53-70 in each copy |
| `Update_OTPValueCatChangeCapture` | WC needs `@AadhaarNo` (12 digits) and `@AadhaarMobile` (10 digits). KC has these checks commented out. WS has a 53-line version. | `WC/employment/procedures/Update_OTPValueCatChangeCapture.sql:5-6`, `:30` |
| `Get_DataByApplicationNoCasteChange` | KC: window forced closed, and a `Rejected='Y'` check. WC: window from the function. | KC line 31, WC line 23 |

### 2.11 Roll number and OMR

**Roll number.** `UPDT_GenerateRollNoNew` (WC = KC = WS, lines 33-34) works per `CenterCode`:
`OMRRollNo = OMRCenterRollCode + LPAD(ROW_NUMBER() over (order by RollGenerateOrder,
OMRRollDistrictID, RandCode), 5, '0')` for rows with `Rejected <> 'Y'`. An operator prepares
`RandCode` and the order by hand (inferred, no procedure fills them). `UPDT_GenerateRollNoNew2nd`
(WS, KS) does the same for the second exam.

`get_candcnt_assubdiv_logic_omr` (all databases) is the old 2020 centre allocation logic. It
builds dynamic `UPDATE` statements from `tmp_subdivlogic_omr`. It reads
`[db_wbprb_constable_2020].[employment].[DAT_DataForAdmit]` with a hard-coded `top (1283)`. This
is the only active cross-database reference. The procedure is dead. Some column names contain
personal names (`_Avijit`).

**OMR answer key.** `Get_ProcessAnswer.sql:117-128`:

- Key `X`: every answer is correct.
- Key `Y`: the question is dropped. Every answer counts as blank.
- Candidate answer `x` or `X`: blank.

**Marking scheme (drive-specific):**

| Object | DB | Questions | Score |
|---|---|---|---|
| `Get_AnswerProcessByWTRoll_SetBased` | WC, KC | `TOP(85)` (line 22) | `CORR - 0.25 * INCORR` (line 98) |
| `Get_AnswerProcessByWTRoll_ParallelSafe` | WC, KC | | `CORR - 0.25 * INCORR` (line 88) |
| `Get_AnswerProcessByWTRoll_SetBased` | KS | `TOP(100)` | `2 * CORR - 0.5 * INCORR` |
| `Get_AnswerProcessByWTRoll_ParallelSafe` | KS | | `2 * CORR - 0.5 * INCORR` (line 83) |

The old cursor versions have the score line commented out.

### 2.12 Marks, merit and selection

- The SQL does not calculate a merit list, a final selection or a cut-off. Inferred: an operator
  does this outside the database code, or with ad-hoc scripts.
- Only KS reads a cut-off (`DAT_PrelimCutOff`, see 2.10).
- `Save_ApplicantIntvIndividualMarksDetails` stores `TotalMarks` and `AverageMarks` as the caller
  sends them. History goes to `DAT_PmtPetFIT_Hist`.
- `Lock_CaptureData` (WC) lines 26-45 check the rule of 3 board members. But the check uses
  `IntvBoardID=1`, `'2026-01-29'`, `'09:00 AM'` and venue 1. It does not use the procedure
  parameters. The lock is therefore wrong for every other board, date and venue.

### 2.13 Admin API

`Proc_APILander_R` (`dbo`, in all drive databases, 562 lines) is a JSON dispatcher with about 60
operation keys. The keys cover admin roles and users, milestones, locks, verification allocation,
change requests, venue and centre allocation, reports and master data.

- Lines 64-74: it trusts `UsrId` from the JSON header.
- `Source` must be `'ADMIN'`.
- Lines 61-62: `AdminSetting` and `ErrorLogInsert` need no user.
- The config flags `AMAINT` and `AUDIT` switch maintenance and audit.

`GL/dbo/procedures/Proc_APIGlobalLander_R.sql` has the `Global*` operations. Document 04 covers
the admin panel that calls these procedures.

### 2.14 Other triggers and messaging

| Object | Behaviour |
|---|---|
| `trgAfterUpdate_DAT_ApplicantUser` | Reads `(select UserID from inserted)` as a scalar. |
| `TR_*`/`TRG_*` interview history (WC) | Set-based. |
| `T_MilestoneTaskRecordLock_U` | Locks milestone task records. |
| `Insert_EmailOutbox` | WC and KC set `LastDigit = right(sequence, 1)`. WS uses `right(@SendID, 1)`. KS has no `LastDigit`. WA has no `@SendOutput` and no `SendID` result. |
| `Insert_SMSOutbox` | Only WA has no `SendOutput`. |
| `Get_GoogleAccount` | KS line 37 hard-codes `a.[Id] = 4`. |

## 3. Drive differences

### 3.1 Code-called procedures with more than one version

Document 02 gives 20 code-called procedures that differ. The count depends on the base of the
comparison. My counts, with the text normalised (comments and blank lines removed):

| Base | Count |
|---|---|
| All 5 drive databases | 49 |
| The three 2024 databases (WC, KC, WS) | 28 |
| WC against KC | 12 |

The table lists the 28 names that differ in the 2024 databases. "Kind" is one of:

- **Logic**: the rule is different.
- **Config**: only a hard-coded path, folder, date or message is different.
- **Schema**: the column set is different.
- **Cosmetic**: only the header, the case of `CREATE` or the brackets are different.

| Object | Kind | Difference |
|---|---|---|
| `DAT_InsertAdmitViewer` | Logic | WS uses `GETDATE()` (line 18). KS has `@Path varchar(500)`. |
| `DAT_InsertAdmitViewerFinal`, `...INTV`, `...PMTPET` | Config / logic | Clock source and path length, as above. |
| `Get_AdmitDataByApplicationNoONLPMTPET` | Config | Folder name. |
| `Get_AdmitDataByApplicationNoONLWT` | Logic | OBC mapping, folder, message, log of the request (2.8). |
| `Get_AdmitDataByApplicationNoONLWTFinal` | Logic | KC returns only 0 or 1 (2.8). |
| `Get_ApplicantUploadAllowedInfo` | Logic | Stage source: PMT in WC, interview in WS and KS (2.9). |
| `Get_DataByApplicationNoCasteChange` | Logic | KC window forced closed (2.7). |
| `Get_GoogleAccount`, `Get_GoogleAccountByAccID` | Cosmetic / config | Brackets on the UDF name. KS fixed account `Id = 4`. |
| `Get_INTVAdmitData` | Logic | Base path. WC joins `DAT_DataForAdmit_PMTPET` and needs `PMTPETFit='Y'`. WS uses `IntvRollNo`. |
| `Get_NewCategoryChangeList`, `Get_NewCategoryList` | Logic / cosmetic | 2.10. |
| `Get_PMTPETAdmitData` | Config | Base path. KC and WS add `O` = OBC. WC adds a prelim photo path. Gender label "Third Gender" or "Transgender". |
| `Get_ValidateDOB` | Logic | Families A and C (2.1). |
| `Get_WTAdmitData`, `Get_WTAdmitData2nd` | Config | Base path and exam date (2.8). |
| `Insert_EmailOutbox` | Logic | `LastDigit` source (2.14). |
| `Send_OTP` | Logic | Output and test code (2.2). |
| `Update_ApplicantPhotoAcceptance`, `Update_FinalSaveValidate`, `Update_UploadDocData` | Cosmetic | Header comments and `CREATE` case only. |
| `Update_CategoryChangeReqFinalSubmission` | Logic | Target columns and history table (2.10). |
| `Update_OTPValueCatChangeCapture` | Logic | Aadhaar checks (2.10). |
| `Validate_ApplicantAdmitDownload` | Logic | WC against WS/KS stage logic (2.9). |
| `Validate_CategoryChangeRequestApplicationSlNo(_New)` | Logic | Certificate dates, cut-off, validator name (2.1, 2.10). |

The 2023 databases (KS, WA) also differ in the schema generation. They have no `Gender`,
`AadharNo` or `GenderDeclarationYN`. This affects `Get_ApplicantProfile`,
`Get_ApplicationFormByIDOnline`, `Get_ApplicationInfoOnline(_Edit/_Repay)`,
`Insert_/Update_ApplicationPersonalInfoOnline(_Edit)`, `Get_StateWiseCaste(_Edit)`,
`Get_MSPSportsFlag` and `Get_ExamByID`.

### 3.2 Hard-coded values

The drive identity comes from code copies, not from `ExamID` values. These values are in the code:

| Kind | Values | Where |
|---|---|---|
| ExamID | None active. `20`, `21`, `30` in comments only. | many |
| Stage window dates | See 2.7. | `GetWindowActiveStatus*` lines 16-17 |
| Exam dates | `'29.11.2026'`, `'22.02.2026'`, `'30.12.2025'` | `Get_WTAdmitData2nd` line 44-45 |
| Interview lock | `IntvBoardID=1`, `'2026-01-29'`, `'09:00 AM'`, venue 1 | `WC/employment/procedures/Lock_CaptureData.sql:26-45` |
| Caste-change date | `'2026-11-07'` | `WS/employment/procedures/Proc_CheckCandidateCasteUpdatePermission.sql:26` |
| Certificate dates | OBC 2023-01-01, EWS 2022-04-01 | `WC/.../Validate_CategoryChangeRequestApplicationSlNo_New.sql:58-108` |
| Age limits | DOB 1994-01-01 (M/F), 1991-01-01 (T) | `fn_ValidateAgeRestriction.sql:55`, `:64` |
| Server paths | `G:\websites\...`, `E:\websites\...`, `K:\SILSI_2020\Online\` | admit data procedures (2.8) |
| Admit folders | `AdmitWECONS_24`, `AdmitKPPWTCONS_24`, `PESILSIAdmit_24`, `AdmitPMTPET_Cons24`, `AdmitPMTPET_KPCons24` | admit procedures (2.8) |
| Field and record IDs | `FieldMSTID=5`, Google account `Id = 4`, `top (1283)` | 2.9, 2.14, 2.11 |
| OTP values | admin `'000000'`, `'666666'`. Test `66666` in a WS comment. | `GL/dbo/procedures/Proc_GlobalUsrLogin_IUD.sql:93-95`, `:196-199` |
| OTP timing | 7,200 s validity, 180 s resend, 4 minutes for admin | 2.2 |
| Marking | `TOP(85)`, `-0.25`. KS `TOP(100)`, `2`, `-0.5`. | 2.11 |
| URLs | `repserver.applythrunet.co.in`, `prbdemo.applythrunet.co.in`, `prbdemooffline.applythrunet.co.in`, `conswbprb.applythrunet.co.in`, `wbprbsi.applythrunet.co.in`, `applytowbprb.azurewebsites.net` | `Get_ExamByID`, `Get_*Report`, `Get_PMTPETAdmitData`, `Get_INTVAdmitData`, `Get_ApplicantDetailsForNewDocVerificationByPRB`, `Proca_ApplicationVerificationSearch_R`, `UDF_Reports` |
| SMS template | DLT `1207166005457296983`, vendor template `10128` | `Send_OTP.sql:75` |
| Fee amounts | None in the SQL. The amounts are in `MST_Exam` (see 02). | |

## 4. Missing admit procedures

The C# code calls 8 names that no database has. The table gives the nearest existing object.

| Missing name | C# caller | Nearest object | Note |
|---|---|---|---|
| `Get_AdmitDataByApplicationNoOFF` | `GetAdmit`, `GetAdmitWT_KPSILSISER`, `GetUBABSI` | None | Offline channel. No offline admit procedure exists. |
| `Get_AdmitDataByApplicationNoONL` | `GetAdmit.aspx.cs:39` | The family `..._ONLWT`, `..._PMTPET`, `...ONLPMTPET`, `...ONLWTFinal`, `...ONLIntv`, `..._INTV` (2.8) | The page is very old. |
| `GET_AdmitDATAOthers` | `GenAdmit.cs:1467` | `Get_WTAdmitData`, `Get_PMTPETAdmitData`, `Get_INTVAdmitData` | Bulk admit data with a base path. |
| `Get_ApplicantLogin_New` | `NewApplicationInfo.cs:163` | `Get_ApplicantLoginNew`, `Get_ApplicantLogin` | Name difference only (inferred). |
| `Get_ApplicationPDFName` | `GetApplicationPDF.aspx.cs:37` | `Get_FileInfoApplicationPDF` | |
| `get_Declarations` | `GetUBABSI.aspx.cs:1050` | None | COVID declaration. Not needed now. |
| `Get_RejectionReason` (`'PR'`) | `GetAdmitFWE_KPCons24:192`, `FWE_SILSI24:82`, `Intv_Cons24:190`, `PMTPET_KPCons24:192` | `DSH_GetRejRemarks` and the `DSH_RejRemarks` table (inferred) | The admit procedures already return `RejectedRemarks` (`Allwd` 2 and 3). |
| `Update_ApplicationPaymentOthersOnline_Edit` | `ApplicationFormCons24Edit.aspx.cs:3759` | `Update_ApplicationPaymentOthersOnline` | The payment tab is off in the edit flow (see 01). |

For the rewrite, use one admit service with a stage parameter (WT, FWE, PMT/PET, INTV). The stage
rules are in 2.8.

## 5. Risks

The order is from the highest risk to the lowest.

### 5.1 Security

| # | Risk | Evidence | Effect |
|---|---|---|---|
| S1 | **SQL injection through the `X-Forwarded-For` header.** A public page (application number and DOB) sends the header value into dynamic SQL. `nvarchar` without a length limits the payload to 30 characters. | `WC/employment/procedures/Insert_ApplicantDocUpload.sql:68-76`, `Get_ApplicantUploadAllowedInfo.sql:88`, `App_Code/Utility.cs:211-213` | An attacker can run short SQL statements as the application user. |
| S2 | **SQL and procedure names stored as data.** `ApplicableFor`, `ValueRule`, `ValidationRule` and `TargetColumn` run through `EXEC` or `sp_executesql`. | 2.9, 2.1 (`sp_ProcessChangesFromPRB.sql:202-208`) | Any user with write access to a master table can run any SQL. Rules cannot be tested apart from the database. |
| S3 | **Passwords in plain text or reversible.** Candidate passwords are compared directly (inferred plain text). Admin passwords use `EncryptByPassPhrase` with a fixed key. Procedures return passwords. | 2.2 | A database leak gives all passwords. |
| S4 | **OTP weaknesses.** `Send_OTP` returns the OTP value to the caller. The OTP comes from `RAND()`. No attempt limit exists. The admin login has fixed OTPs `'000000'` and `'666666'` under config flags. The venue OTP is static (inferred). | 2.2 | An attacker can guess a 5-digit OTP in 7,200 s. A config change can turn off 2FA. |
| S5 | **Payment success without checks.** `complete-as-success-txn` does not need `IsHashMatched=1`. No procedure compares the paid amount with the fee. | `Proc_pg_postOperationPayuResponse_RUID.sql:39-75`, `Proc_pg_logPayuResponse_IUD.sql:218-227` | The external portal is the only control. A wrong call marks an unpaid or underpaid application as paid. |
| S6 | **Gateway keys in the database.** | `Proc_selectPgKit_R` | Any reader of `Dat_pgKits_*` can sign gateway messages. |
| S7 | **Admin API trusts the user ID in the request.** | `Proc_APILander_R.sql:64-74` | The caller decides the identity. See 04. |
| S8 | `Send_OTP` returns the SMS and SMTP password columns with the outbox rows. | `Send_OTP.sql:206-212` | The web tier receives mail and SMS secrets. |

I found no unmasked secret in the export. One comment holds a sample return URL with an encrypted
payment ID: `employment/procedures/Proc_pg_logPayuResponse_IUD.sql:387` in all 5 drive databases
(WC, KC, WS, KS, WA).

### 5.2 Correctness

| # | Risk | Evidence |
|---|---|---|
| C1 | Triggers read `inserted` as one row. A multi-row update processes one payment and skips the others. | `TRG_OnPaymentTransactionUpdate.sql:16-20`, `TRG_OnlinePaymentResponse`, Sahaj triggers, `trgAfterUpdate_DAT_ApplicantUser` |
| C2 | KS calls `Get_ValidateDOB` with 10 arguments. The procedure has 9 parameters. | `KS/employment/procedures/ValidateCertDate.sql:126`, `KS/employment/procedures/ValidateDEPTForUpdate.sql:123` |
| C3 | `Lock_CaptureData` checks a fixed board, date and venue. | `WC/employment/procedures/Lock_CaptureData.sql:26-45` |
| C4 | WS uses two validator families in one flow. Home guards get different results on different pages. | 2.1 |
| C5 | `Get_ValidateDOB` returns no result for unknown `@PTAppl`/`@ExSrv` values. It has unreachable code. | `WC/employment/procedures/Get_ValidateDOB.sql:293-304` |
| C6 | `max + 1` keys (`OFTransactionID`, `StatusOrder`) can collide under load (inferred). | `Update_ApplicationPaymentOthersOnline.sql:75`, `Insert_ApplicationPersonalInfoOnline.sql:333` |
| C7 | KC caste-change lookup is always closed. | `KC/employment/procedures/Get_DataByApplicationNoCasteChange.sql:31` |
| C8 | `UDF_Reports` calls `UDF_SplitStringToTable`, which does not exist. The function is copied from another project. | `WC/dbo/functions/UDF_Reports.sql:45` (also KC, WS) |

### 5.3 Operations and maintenance

| # | Risk | Evidence |
|---|---|---|
| O1 | Stage windows, exam dates, paths and folders are in the code. Each new drive needs a code copy and manual edits. | 2.7, 2.8, 3.2 |
| O2 | 12 files use `GETDATE()`. Azure SQL returns UTC, so these times are 5 h 30 min behind IST. | `Proca_IntvApplicant*_R` (WC, KS, WS, for example `Proca_IntvApplicantData_R.sql:190`), `DAT_InsertAdmitViewer` (KS, WS line 18), `sp_ProcessChangesFromPRB`, GL `Proca_ValidateUserInfo_R`, `Proca_VerificationPushVenueData_R`, `Proca_VerificationValidateOTP_R`, `Proc_APIGlobalLander_R` |
| O3 | Object text does not match the object name after `sp_rename`. A script from the export creates the wrong object. | `Get_ApplicationExpiryByIDOnline_Repay.sql:6` (WC, KC, WS) reads `CREATE PROCEDURE [employment].[Get_ApplicationRepayByIDOnline_Edit]` |
| O4 | Dead, dated, test and personal copies (28 names, 86 objects) sit next to live objects. | `*_29022024`, `*_14082026`, `*_old`, `Send_OTP_Test`, `Proca_ApplicationVerificationSearch_R_Bappa`, `Get_WTVenueRoomDetails_Subodh` |
| O5 | Cross-database reference to `db_wbprb_constable_2020` in a dead procedure. Other cross-database names (`db_silsi20photo`, `db_cons19canphoto`, `db_excisecons19canphoto`, `db_wbprb_fg`) are in comments only. | `get_candcnt_assubdiv_logic_omr` |
| O6 | No merit or selection logic in the SQL. The rewrite has no reference for these rules (inferred: manual process). | 2.12 |

## 6. Carry-over checklist and drop list

### 6.1 Carry over (as rules in application code or configuration)

Each item must become a tested rule in the new system. "Source" gives the primary record.

| # | Rule | Source | Rewrite note |
|---|---|---|---|
| 1 | Age bands per category, state and gender, with OA, Ex and normal bands | `MST_Category`, `Get_ValidateDOB` families | Make one validator. Select the home guard band per drive by configuration. Decide on the ex-servicemen relaxation (Family C). |
| 2 | Civic volunteer and home guard experience rules | `Get_ValidateDOB.sql:71-186` | Keep `MinYrExp` and `MinAgeEx`. |
| 3 | Board memo change rules (age UR limit, no C/T to fee category, EWS needs G) | `fn_Validate*`, `sp_ProcessChangesFromPRB` | Move the dates to configuration. Use a fixed column list in place of `TargetColumn`. |
| 4 | Application number format `PostAbbv + zero-padded sequence` | `Insert_ApplicationPersonalInfoOnline.sql:210`, `:311` | Use a database sequence per season. |
| 5 | Final submission conditions | `Update_ApplicationFinalSubmissionOnline.sql:25` | Call it from the payment service, not from a trigger. |
| 6 | Payment states S, R, F, D and the "already paid" checks | `Proc_pg_postOperationPayuResponse_RUID`, `Proc_pg_paymentStatusUpdation_UID` | Add the hash check and the amount check. |
| 7 | Duplicate and late payment handling | `Update_OfflineOnlinePaymentStatusPaymentTransaction` | Keep the refund queue (`MST_BankCSVError`). |
| 8 | Edit window and short-payment window | `Func_GetEditWindowExpiry`, `Func_Get_ApplicantEditAllowedStatus`, `Func_GetOtherPayWindowExpiry` | Keep the dates in exam configuration. |
| 9 | Stage windows (WT, PMT/PET, FWE, INTV, caste change) | `GetWindowActiveStatus*` | Move every date to a stage table. |
| 10 | Admit eligibility per stage and the `Allwd` codes 0-3 | 2.8 | One admit service with a stage parameter. Keep the OBC display mapping per drive. |
| 11 | Post-exam document stages, certificate date checks and the UR age re-check | `MST_DocToUpload`, `MST_AdditionFieldValue`, `Validate_ApplicantAdmitDownload`, `ValidateCertDate` | Change `ApplicableFor` and `ValueRule` into typed rules (category, sub-caste, sports quota, date range). |
| 12 | ST sub-caste block after a PMT relaxation | `ValidateCasteForUpdate.sql:60-74`, KS `Validate_CategoryChangeRequestApplicationSlNo.sql:271` | Keep the sub-caste list in data. |
| 13 | Category change rules (certificate dates, interview list, prelim cut-off) | 2.10 | Make the dates and the cut-off configuration. |
| 14 | Roll number format and order | `UPDT_GenerateRollNoNew.sql:33-34` | Make the random order reproducible and logged. |
| 15 | OMR key codes `X` and `Y`, and the marking scheme per drive | `Get_ProcessAnswer.sql:117-128`, `Get_AnswerProcessByWTRoll_*` | Store the question count and the marks per answer per exam. |
| 16 | Interview marks history and the 3-member rule | `Save_ApplicantIntvIndividualMarksDetails`, `Lock_CaptureData` | Calculate the total and the average on the server. Use the parameters in the lock check. |
| 17 | OTP send interval and validity | `Send_OTP.sql:34-35` | Use a secure random source, hash the OTP and add an attempt limit. |
| 18 | Admin API operations | `Proc_APILander_R` | Use the inventory in 04. Take the user identity from the session. |

### 6.2 Drop

| Item | Reason |
|---|---|
| Dated and backup copies (`*_29022024`, `*_14082026`, `*_old`, `*_new` where a live version exists) | Not called. |
| Test and personal copies (`Send_OTP_Test`, `*_Bappa`, `*_Subodh`) | Not called. |
| `get_candcnt_assubdiv_logic_omr` and `tmp_subdivlogic_omr` | Dead 2020 logic with a cross-database reference. |
| `UDF_Reports` | Broken and copied from another project. |
| Cursor versions of the OMR scoring | The set-based versions replace them. |
| `TRG_OnlinePaymentResponse` (old BillDesk `'0300'` flow) | Replace with the payment service (inferred: not in use). |
| The 8 missing admit names | Replace with one admit service (section 4). |
| `get_Declarations` and other COVID objects | No longer needed. |
| Procedures that return passwords (`Get_PasswordByApplicationUserID`) | Do not carry over. Use password hashes and a reset token. |
| `Proca_VerificationSendOTP_R` (no OTP sent) | Replace with a real OTP flow. |
| Hard-coded server paths and image proxy URLs | Replace with storage configuration. |
