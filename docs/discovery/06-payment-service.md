# 06 — Legacy payment-gateway service (`portal-pg-service`)

Source analysed: `legacy/portal-pg-service/`, branch `release-1.3.4.1`, last commit `cca1e2c` (2026-09-29). Solution `portal.pg.services.sln`.
Date of analysis: 2026-12-05. The analysis was read-only. It did not build, run or change the legacy tree.

Conventions in this document:

- Paths are relative to `legacy/portal-pg-service/`.
- A `file:line` reference points to the line in the original file. Some SQL files under `_docs/dbs_pg/` use UTF-16 LE. Their line numbers match the original files.
- **This document does not show secret values.** Merchant IDs, keys, salts, checksum keys, passwords and connection strings show as `***`. For each secret, the document gives only its location.
- The analysis did not open the PDF, DOCX and XLSX files of the vendors. Appendix A lists them.
- Gateway codes: `BDSK` BillDesk (classic), `HCPU` HDFC PayU, `CCAV` CCAvenue, `SBI` SBI ePay, `HCBD` HDFC BillDesk (v2, JOSE), `HCRP` HDFC Razorpay ("Collect Now").

---

## 0. Executive summary

- **What it is.** One ASP.NET Core 6 web application. It is the "external payment portal" that docs 01 and 03 name. It takes a payment from a portal, sends the candidate to a gateway, takes the gateway response and writes the result **directly into the portal database**.
- **Who uses it.** Three tenants, one deployment each: `wbprb` (WBPRB recruitment), `higher-edu` (WBCAP admission) and `wbjee`. The environment variable `CONFIG_SELECTOR` selects the tenant (`portal.pg.service/Program.cs:14-19`).
- **Contract.** The portal writes a payment row and gives the candidate a link `.../pg-handler/do-payment?data=<func_Encrypt(paymentId|expiry)>`. The service reads the row with `Proc_getPayableInfo_R`. At the end, the service updates the row and redirects the browser to the `CallbackUrl` of the row. The redirect carries **no status and no signature**. The portal must read its own database.
- **Six gateways.** All six use the same pipeline (`IRS001`…`IRS015`): convert → log → verify → decide → update → redirect. Each gateway has its own copy of the pipeline.
- **Verification is uneven.** `BDSK` and `HCRP` verify the gateway signature. `HCBD` **does not verify the JWS signature** on the callback or on the server-to-server push. `HCPU` has the C# hash check **commented out**. `CCAV` and `SBI` rely on decryption only.
- **No amount check.** No C# code compares the paid amount with the fee or with the request amount. The one stored procedure in the repo for `validate-response-data` checks only that the request exists.
- **Status APIs only log.** Five gateways call a status/query API. The call comes **after** the decision, or its result fills only empty fields. No status API result changes the paid flag.
- **Good ideas to keep.** The decision tree for "already paid" (mark the second success as refundable), the "never downgrade a paid row" rule, the per-transaction `DataLocked` flag, full request/response logging, and the `HCRP` code (constant-time HMAC, webhook HMAC, secrets removed from logs).
- **No e-Sahaj, no kiosk, no reconciliation** in this service. The portal database has e-Sahaj procedures and bank CSV tables (docs 02, 03), but this service does not use them.
- **Recommendation.** Do not call this service from the new system. Port the gateway field mappings, crypto and status-API calls into TypeScript adapters, and add the missing controls. Keep the legacy service only for legacy drives. Use its log tables as a source for history and reconciliation. Section 6 gives the details.

---

## 1. Purpose and deployment

### 1.1 Structure

| Project | Role |
|---|---|
| `portal.pg.service` | Host: `Program.cs`, `Startup.cs`, `Dependencies.cs`, Razor views, the six `appsettings.*.json` files |
| `portal.pg.handler` | Entry: `PgHandlerController` (gateway selection page), `FetchPayable`, `KitSelector`, `FindKit`, `RedirectToBank` (hand-off to a gateway controller) |
| `portal.pg.shared` | `AppSettings`, `Payable`, `AES_Algorithm`, `HashGenerator`, `UrlDataDecoder`, `IDGenerator` |
| `pg.<gateway>` + `pg.<gateway>.core` | One controller and one response pipeline for each gateway. The `.core` project holds the interfaces |
| `ConsoleApp1` | Scratch code. Not a product (`AGENTS.md:35, 52`) |

- Runtime: .NET 6 (`TargetFramework net6.0` in all 16 projects). Microsoft ended support for .NET 6 in November 2024.
- Data access: Dapper + SQL Server stored procedures (`AGENTS.md:5`).
- Hosting: Azure App Service. The publish profiles name `paymentgatewayservice`, `payments-wbprb` and `wbcap-prod-pg` (`portal.pg.service/Properties/ServiceDependencies/`, `portal.pg.handler/Properties/ServiceDependencies/`). IIS in-process hosting uses `web.config`.
- Tests: none (`AGENTS.md:21`).

### 1.2 Tenants

The host loads `appsettings.{CONFIG_SELECTOR}.{ASPNETCORE_ENVIRONMENT}.json` (`portal.pg.service/Program.cs:14-19`).

| `CONFIG_SELECTOR` | Name (Production file) | Catalog in the connection string (`***` for server, user, password) | Schema | `GlobalRedirectTo` |
|---|---|---|---|---|
| `wbprb` | Payment Gateway Service: WBPRB | `db_wbprb_warder_2023` | `employment` | `https://applytowbprb.azurewebsites.net/` |
| `higher-edu` | HIGHER-EDUCATION | `db_wbcap_prod_2025_dev` | `dbo` | `https://wbcap.in/` |
| `wbjee` | WBJEE | `WBJEE_2026_Dev_Run` | `dbo` | `https://dev-portal-wbjee.azurewebsites.net/` |

Evidence: `portal.pg.service/appsettings.wbprb.Production.json:9-24`, `appsettings.higher-edu.Production.json:12-28`, `appsettings.wbjee.Production.json:10-25`.

Observations:

- The service connects to the **database of one drive** (`db_wbprb_warder_2023`). A new drive needs a new deployment or a new connection string. This matches the "one database for each drive" finding of doc 02.
- The `higher-edu` and `wbjee` **Production** files point to databases with `dev` in the name.
- `web.config` hard-codes `CONFIG_SELECTOR=wbjee`, `ASPNETCORE_ENVIRONMENT=Production` and `processPath="bin\Debug\..."` (`portal.pg.service/web.config:8-13`).
- `DB.Schema` is a prefix for every procedure name (`portal.pg.shared/Models/AppSettings.cs:21-26`). WBPRB uses `employment.Proc_...`.

### 1.3 Hand-off from the portal to the service

1. The portal procedure `Update_ApplicationPaymentOthersOnline` inserts a row into `DAT_PaymentTrasaction`. It sets `OFTransactionSLNo = REPLACE(NEWID(),'-','')` and returns `PaymentRedirectURL + func_Encrypt(txn|expiry)` (doc 03, lines 230-231).
2. The candidate opens `GET /pg-handler/do-payment?data=...` (`portal.pg.handler/Controllers/PgHandlerController.cs:40-69`).
3. `UrlDataDecoder` runs `select func_Decrypt(@chipher, NULL)` in the database. It splits `paymentId|expiry` and rejects an expired link (`portal.pg.shared/Utilities/EncryptDecrypt.cs:89-103`).
4. `FetchPayable` calls `Proc_getPayableInfo_R @paymentId` (`portal.pg.handler/Services/Queries/FetchPayable.cs:24-48`). A second result set gives `VisibleInfos` for the page.
5. `FetchAvailablePGs` calls `Proc_PaymentGateways_R` for the active gateways (`portal.pg.handler/Services/Queries/FetchAvailablePGs.cs:19-32`). The candidate selects one gateway.
6. `POST /pg-handler/do-payment/process` decodes `data` again, compares the payment ID, reads the payable again, and rejects a paid row or a row without `CallbackUrl` (`PgHandlerController.cs:75-104`).
7. `RedirectToBank` encrypts `{payable, pgCode}`, adds an HMAC, and auto-posts `Payload` + `Hash` to `/pg-handler/do-payment/redirect/{pgCode}` (`portal.pg.handler/Services/RedirectToBank/RedirectToBank.cs:19-41`).
8. The gateway controller checks the HMAC, decrypts the payable, selects the kit with `Proc_selectPgKit_R` (gateway code + environment), and builds the gateway request (for example `pg.billdesk/Controllers/BillDeskController.cs:60-82`).

### 1.4 The `Payable` contract

`portal.pg.shared/Models/Payable.cs:26-53`. The database procedure fills it.

| Field | Use |
|---|---|
| `PaymentId` | Key of the portal payment row. Every gateway carries it in a pass-through field (see 3.4) |
| `Amount` (decimal) | The fee. The service sends it to the gateway as is. The portal calculates the fee |
| `IsPaid` | Checked only at step 6 |
| `CallbackUrl` | The browser goes here at the end |
| `UserId`, `UserName`, `UserPhone`, `UserEmail` | Prefill and pass-through fields |
| `AdditionalInfo1`…`7`, `StudentApplicationID`, `RunCycleId`, `PaymentTypeId`, `PaymentType`, `UniqueCode` | Free pass-through values |
| `VisibleInfos` | Key/value pairs for the selection page |

The procedure in the repo is the generic version. It reads `StudentPayment` and returns a fixed e-mail `defauld@gmail.com` (`_docs/dbs_pg/procs/Proc_getPayableInfo_R.sql:16-30`). The WBPRB version reads `employment.DAT_PaymentTrasaction` (`_docs/db help/billdesk sts.sql:11-14`). The WBPRB version is not in the repo.

### 1.5 Crypto of the hand-off

| Layer | Algorithm | Evidence |
|---|---|---|
| Link token `data` | SQL Server `EncryptByPassPhrase` with a default passphrase (`***`) hard-coded in the function. The algorithm depends on the SQL Server version | `_docs/dbs_pg/funcs/func_Encrypt.sql:14-18`, `func_Decrypt.sql:14-16` |
| Internal `Payload` | AES-CBC. Key and IV come from `Rfc2898DeriveBytes(secret, fixed 13-byte salt)` (PBKDF2-SHA1, 1,000 rounds). The IV is the same for every message | `portal.pg.shared/Utilities/EncryptDecrypt.cs:27-49` |
| Internal `Hash` | HMAC-SHA256 over the Base64 ciphertext, Base64 output | `portal.pg.shared/Utilities/HashGenerator.cs:21-31` |
| Secrets | `IEncryptDecrypt.Secrete` and `IHashGenerator.Secrete` in appsettings (`***`) | `appsettings.wbprb.Production.json:15-20` |

### 1.6 How the result returns to the portal

- Every gateway pipeline ends with `IRS010 FetchReturnUrl`. That step returns the response unchanged (for example `pg.billdesk/Services/Queries/BillDeskFetchReturnUrl.cs:13-16`). The controller then calls `Redirect(response.ReturnToAppUrl)`, which is the `CallbackUrl` of the payable (`pg.billdesk/Controllers/BillDeskController.cs:95`, `pg.billdesk/Services/Queries/BilldeskReponseConverter.cs:64-67`).
- The URL gets no query string, no status and no signature.
- The real result goes through the database. `Proc_pg_paymentStatusUpdation_UID` sets `PaymentStatusId` to 3 (success) or 4 (failure), and writes `RemoteTxnId`, `LocalTxnId`, `PGCode`, `PgResponseId` and a remark (`_docs/dbs_pg/procs/Proc_pg_paymentStatusUpdation_UID.sql:25-36`). In WBPRB, a trigger on `DAT_PaymentTrasaction` then submits the application (doc 01).
- The server-to-server (S2S) routes return plain text such as `Successfully Updated!` to the gateway (`pg.ccavenue/Controllers/CCAvenueController.cs:116`).

---

## 2. Gateways

### 2.1 Overview

| Code | Project | Start of payment | Browser return route | S2S route | Status / query API | Request crypto | Response verification |
|---|---|---|---|---|---|---|---|
| `BDSK` | `pg.billdesk` | Auto-post form `msg` | `POST .../BDSK/response` | `.../BDSK/response/sts` (GET or POST `msg`) | None | HMAC (SHA-1/256/384/512 or MD5, from the kit) over a pipe message, upper-case hex | **Yes.** HMAC over fields 0-24 |
| `HCPU` | `pg.hdfc.payu` | Auto-post form | `POST .../HCPU/response` | None | `verify_payment` (logged only) | SHA-512 of the hash sequence with salt | **C# check disabled.** Depends on a database output |
| `CCAV` | `pg.ccavenue` | Auto-post `encRequest` + `access_code` | `POST .../CCAV/response` | `POST .../CCAV/response_sts` | Order status (logged only) | Vendor DLL `CCA.Util.CCACrypto` with the working key | Decryption only |
| `SBI` | `pg.sbu.epay` (project `pg.sbi.epay`) | Auto-post `EncryptTrans` + `merchIdVal` | `POST .../SBI/response` | `POST .../SBI/response_sts` | Double verification (logged only) | AES-CBC, key = IV | Decryption only |
| `HCBD` | `pg.hdfc.billdesk` | S2S create order (JWS), then BillDesk web SDK | `POST .../HCBD/response` | `POST .../HCBD/response_sts` | Retrieve transaction (logged only) | JWS HS256 | **No.** The JWS signature is not checked |
| `HCRP` | `pg.hdfc.razorpay` | S2S create order (REST), then hosted checkout form | `POST .../HCRP/response`, `GET .../HCRP/cancel` | `POST .../HCRP/response_sts` (webhook) | `GET payments/{id}` (fills empty fields only) | HTTP Basic auth | **Yes.** HMAC-SHA256, constant time |

The base of every route is `/pg-handler/do-payment/redirect/`. The kit for the request comes from `Proc_selectPgKit_R` (gateway code + environment, `top 1` active row). The kit for a response comes from `Proc_getPgKitByMerchantID_R` (merchant ID from the response). For `CCAV`, the merchant ID comes from `Proc_getMerchantID_CCAvenue_R` with the order number. For `HCRP`, the kit comes from the active kit, not from the response.

### 2.2 `BDSK` — BillDesk classic (pipe message)

- Request message: `MerchantID|CustomerID|NA|TxnAmount|NA|NA|NA|CurrencyName|NA|TypeField1|SecurityID|NA|NA|TypeField2|AdditionalInfo1..7|ResponseURL|CheckSum` (`pg.billdesk/Services/RedirectToRemote/RedirectToBank.cs:69-76`).
- `CustomerID` is a new GUID for each attempt (`RedirectToBank.cs:38`). `AdditionalInfo5` is the `PaymentId` (`:64`). `AdditionalInfo6` is `UserId_Name_Phone_Email` (`:65`). The code removes all characters except `A-Za-z0-9@._` from the pass-through fields (`:51-66`).
- Checksum: HMAC with the kit `CheckSumKey` (`***`). The kit column `Algorithm` selects SHA-1, SHA-256, SHA-384, SHA-512 or MD5. Output is upper-case hex (`pg.billdesk/Services/Util/BilldeskCrypto.cs:12-16, 35-54`).
- Response: 26 pipe fields. The template is in `pg.billdesk/Controllers/BillDeskController.cs:111`. The converter maps them by index (`pg.billdesk/Services/Queries/BilldeskReponseConverter.cs:24-63`).
- Verification: HMAC over all fields except the last, compared with field 25 (`pg.billdesk/Services/Queries/BilldeskVerifyResponseData.cs:17-22`).
- Success: `AuthStatus = '0300'` (`_docs/dbs_pg/procs/Proc_pg_logBilldeskResponse_IUD.sql:49`). Other codes: `0399` invalid authentication, `NA` invalid input, `0002` pending at bank, `0001` error (`pg.billdesk/Constants.cs:11-15`). The code treats every code other than `0300` as a failure.
- WBPRB used this gateway in 2023. The help script reads `employment.Pg_ResponsesBilldesk` and `employment.Mst_Pg_Requests` (`_docs/db help/billdesk sts.sql:6-14`).

### 2.3 `HCPU` — HDFC PayU

- Form fields: `key, txnid, amount, productinfo, firstname, lastname, email, phone, surl, furl, udf1..udf5, pg=CC`. `surl` and `furl` are the same URL. `udf5` is the `PaymentId` (`pg.hdfc.payu/Services/RedirectToRemote/PayuRedirectToBank.cs:64-103`).
- Request hash: SHA-512 hex of `key|txnid|amount|productinfo|firstname|email|udf1|udf2|udf3|udf4|udf5||||||salt` (`pg.hdfc.payu/Services/Util/PayuCrypto.cs:17-21, 88-102`).
- Response hash: SHA-512 of `[additionalCharges|]salt|status|udf10|…|udf1|email|firstname|productinfo|amount|txnid|key` (`PayuCrypto.cs:28-48`).
- Verification: the call `_hasValidator.Execute` is commented out (`pg.hdfc.payu/Services/Queries/PayuResponseHandler.cs:51`). Success is `IsSuccessResponse && IsHashMatched` (`pg.hdfc.payu/Services/Queries/PayukSuccessDetermination.cs:15`). Both flags come from outputs of `Proc_pg_logPayuResponse_IUD` (`pg.hdfc.payu/Services/Queries/PayuResponseLogger.cs:53-58`). The proc version in the repo has no `IsHashMatched` output (`_docs/dbs_pg/procs/Proc_pg_logPayuResponse_IUD.sql:6-9`). The live version is not in the repo. Thus the analysis cannot confirm that a hash check occurs.
- Status API: `command=verify_payment`, `hash = SHA-512(key|verify_payment|txnid|salt)`, POST to the kit `VerifyURL` (`pg.hdfc.payu/Services/Queries/PayuStatusApiLogger.cs:79-133`). The result goes to `Proc_pg_logPayuStatusApi_IUD`. Errors are logged and ignored (`PayuResponseHandler.cs:42-50`).
- Duplicate guard: if the PayU `mihpayid` is already in use, the response is marked duplicate (`pg.hdfc.payu/Services/Queries/PayuPostOperations.cs:41-45`).

### 2.4 `CCAV` — CCAvenue

- Request: a URL-encoded `key=value&` string with `merchant_id, order_id, tid, amount, currency, redirect_url, cancel_url, billing_*, delivery_*, merchant_param1..5` (`pg.ccavenue/Services/RedirectToRemote/CCAvenueRedirectToBank.cs:111-174`). `merchant_param5` is the `PaymentId` (`:99-103`).
- Crypto: the vendor class `CCA.Util.CCACrypto` with the kit `WorkingKey` (`pg.ccavenue/Services/Util/CCAvenueCrypto.cs:17-24`). The project references `MCPG.CCA.Util.dll` from the documentation folder (`pg.ccavenue/pg.ccavenue.csproj`, `HintPath`).
- Response: decrypt `encResp`, split on `&` and `=` (`pg.ccavenue/Services/Queries/CCAvenueReponseConverter.cs:22-47`). No separate MAC exists. Success comes from the log proc output and from `validate-response-data` in `Proc_pg_postOperationCCAvenueResponse_RUID` (`pg.ccavenue/Services/Queries/CCAvenueSuccessDetermination.cs:22-62`). That proc is not in the repo.
- Status API: `enc_request` = encrypted `{order_no}`, plus `access_code`, POST to `VerifyURL`. The code decrypts `enc_response` and logs `Order_Status_Result` (`pg.ccavenue/Services/Queries/ICCAvenueStatusApiLogger.cs:46-75`). The call runs **after** `_postOperations` (`pg.ccavenue/Services/Queries/CCAvenueResponseHandler.cs:47-50`). The `catch` block is empty (`ICCAvenueStatusApiLogger.cs:71-74`).

### 2.5 `SBI` — SBI ePay

- `EncryptTrans` is a pipe string: `Merchant_ID|Operating_Mode|Merchant_Country|Merchant_Currency|Posting_Amount|Other_Details|Success_URL|Fail_URL|Aggregator_ID|Merchant_Order_Number|Merchant_Customer_ID|Pay_Mode|Access_Medium|Transaction_Source` (`pg.sbu.epay/Services/RedirectToRemote/SbiEpayRedirectToBank.cs:144-184`).
- `Other_Details` is a caret list: `^PaymentId^UserId^StudentApplicationID^AdditionalInfo4^RunCycleId^UserName^UserPhone^UserEmail^AdditionalInfo1^AdditionalInfo2^AdditionalInfo3^` (`SbiEpayRedirectToBank.cs:124-127`). `Fail_URL` gets the success URL (`:156`). Fixed values: `DOM`, `IN`, `SBIEPAY`, `NB`, `ONLINE` (`:122-133`).
- Crypto: AES-CBC, PKCS7. The key is the first 16 bytes of `WorkingKey`, so the cipher is AES-128. The IV is the key (`pg.sbu.epay/Services/Util/AES256.cs:8-21`).
- Response: 15 pipe fields `order_id|tracking_id|order_status|amount|currency|payment_mode|OtherDetails|ReasonMessage|BankCode|bank_ref_no|trans_date|MerchantCountry|CIN|merchant_id|TotalFeeGST`. `PaymentId` = `OtherDetails[1]` (`pg.sbu.epay/Services/Queries/SbiEpayReponseConverter.cs:41-79`).
- Status API: POST `queryRequest=|merchantId|orderId|amount&aggregatorId=SBIEPAY&merchantId=...` to `VerifyURL` (`pg.sbu.epay/Services/Queries/SbiEpayStatusApiLogger.cs:98-135`). It runs after the decision (`pg.sbu.epay/Services/Queries/SbiEpayResponseHandler.cs:49-50`). An error in it throws after the database update. The candidate then sees an error page, not the portal.

### 2.6 `HCBD` — HDFC BillDesk v2 (JOSE)

- Order payload: `orderid, mercid, amount, order_date, currency=356, ru, itemcode=DIRECT, additional_info1..10, device{...}` (`pg.hdfc.billdesk/Controllers/HDFCBilldeskController.cs:80-120`). `additional_info2`, `3` and `5` carry the `PaymentId` (`:89-92`).
- The `device` block sends the **server** IP and a fingerprint of the **server** (OS version, user name, browsers from the Windows registry), not the data of the candidate (`HDFCBilldeskController.cs:108-113, 396-468`).
- Create order: JWS compact `base64url(header).base64url(payload).base64url(HMAC-SHA256)`. Header is `{alg, clientid}`. The HMAC key is the kit `WorkingKey` (`***`). POST to the kit `PaymentURL` with `accept: application/jose`, `BD-Traceid`, `BD-Timestamp` (`pg.hdfc.billdesk/Services/RedirectToRemote/HDFCBilldeskRedirectToBank.cs:57-88`).
- The order response is a JWS. The code decodes the payload and does not check the signature (`HDFCBilldeskRedirectToBank.cs:91-103`). It takes `bdorderid`, `links[1].headers.authorization` and `rdata`, then redirects to a local page that starts the BillDesk web SDK (`:123-148`, `pg.hdfc.billdesk/Views/HDFCBilldesk/HDFCBilldeskSDKPayment.cshtml:17`).
- Return: `transaction_response` (JWS) in a form POST (`HDFCBilldeskController.cs:168-197`). S2S: the raw JWS body (`:353-388`). **Both paths decode the payload and ignore the signature** (`:189`, `:378`, comment "keep it raw unless you need verification").
- Success: `auth_status == "0300"` (`pg.hdfc.billdesk/Services/Queries/HDFCBilldeskReponseConverter.cs:60`), plus `validate-response-data` in `Proc_pg_postOperationHDFCBilldeskResponse_RUID` (`pg.hdfc.billdesk/Services/Queries/HDFCBilldeskSuccessDetermination.cs:33-61`). That proc is not in the repo.
- Status API: JWS POST `{mercid, orderid, refund_details:true}` to `VerifyURL` (`pg.hdfc.billdesk/Services/Queries/HDFCBilldeskStatusApiLogger.cs:101-157`). It runs after the decision (`pg.hdfc.billdesk/Services/Queries/HDFCBilldeskResponseHandler.cs:52-53`). The `catch` block is empty (`HDFCBilldeskStatusApiLogger.cs:159-162`).
- The project already references `Microsoft.IdentityModel.Tokens`, which can verify a JWS.

### 2.7 `HCRP` — HDFC Razorpay ("Collect Now")

- Kit mapping: `AccessCode` = key_id, `WorkingKey` = key_secret, `HashSequence` = webhook secret, `VerifyURL` = `https://api.razorpay.com/v1` (`AGENTS.md:31`).
- Create order: `POST {VerifyURL}/orders`, HTTP Basic auth, body `{amount (paise), currency, receipt = tid, notes {PaymentId, LocalTxnId}}` (`pg.hdfc.razorpay/Services/RedirectToRemote/HDFCRazorPayRedirectToBank.cs:65-96`). The Razorpay order ID becomes the local `TxnId`.
- Checkout: auto-post to the hosted checkout with `key_id, amount, currency, order_id, name, description, callback_url, cancel_url, prefill[...], notes[PaymentId]`. All values are HTML-encoded (`HDFCRazorPayRedirectToBank.cs:98-133`).
- Callback verification: `HMAC-SHA256(order_id|payment_id, key_secret)` hex, constant-time compare (`pg.hdfc.razorpay/Services/Util/HDFCRazorPayCrypto.cs:9-46`; `pg.hdfc.razorpay/Services/Queries/HDFCRazorPayResponseConverter.cs:59-79`).
- Webhook verification: `HMAC-SHA256(raw body, webhook secret)` against `X-Razorpay-Signature`. A bad signature throws. A missing secret gives `IsHashMatched = false` (`HDFCRazorPayResponseConverter.cs:89-104`). Success events: `payment.captured`, `order.paid` (`:118-127`).
- Cancel: `GET .../HCRP/cancel?order_id=&tid=` marks the attempt as failed (`pg.hdfc.razorpay/Controllers/HDFCRazorPayController.cs:73-86`).
- Status API: `GET payments/{id}`. It fills only empty fields such as method and e-mail (`pg.hdfc.razorpay/Services/Queries/HDFCRazorPayStatusApiLogger.cs:39-87`).
- The code removes secrets before it logs (`HDFCRazorPayRedirectToBank.cs:57-61`; `HDFCRazorPayResponseConverter.cs:83-85, 211-217`).
- The database scripts for this gateway are in the repo (`_docs/dbs_pg/hcrp/01..04`). `validate-response-data` checks only that the request row exists (`_docs/dbs_pg/hcrp/03_postOperation.sql:32-38`).

---

## 3. Data

### 3.1 Databases

- One SQL Server / Azure SQL database for each tenant: the **portal database itself**. The service has no database of its own. It reads and writes the payment tables of the portal.
- One connection for each request (`IDbConnection` scoped, `portal.pg.service/Dependencies.cs:15-22`).
- The service also calls `func_Decrypt` in the database (`EncryptDecrypt.cs:96`).

### 3.2 Tables (names only)

| Group | Tables | Evidence |
|---|---|---|
| Master | `Mst_PgTypes` (gateway list, `IsActive`, `Orderable`) | `Proc_PaymentGateways_R.sql:21-28` |
| Merchant kits | `Dat_pgKits_BillDesk`, `Dat_pgKits_Payu`, `Dat_pgKits_HDFCRazorPay`. Kit tables for `CCAV`, `SBI` and `HCBD` are not in the repo | `Proc_selectPgKit_R.sql:32, 50, 71`; `hcrp/01_tables_and_pgtype.sql:19-35` |
| Attempt register | `Mst_Pg_Requests` (`TxnId`, `PgCode`, `PgKitId`, `Amount`, `PaymentId`, `ReturnToAppUrl`, `ResponseId`, `RemoteTxnId`, `StatusConsidered`, `DataLocked`) | `Proc_pg_logBilldeskRequest_IUD.sql:37-54`; `Proc_pg_postOperationPayuResponse_RUID.sql:40-45` |
| Gateway request logs | `Pg_RequestsBilldesk`, `Pg_RequestsHDFCRazorPay`, and the tables behind `Proc_pg_log{Payu,CCAvenue,SBIePay,HDFCBilldesk}Request_IUD` | `Proc_pg_logBilldeskRequest_IUD.sql:56-95`; `hcrp/01_tables_and_pgtype.sql:40` |
| Gateway response logs | `Pg_ResponsesBilldesk`, `Pg_ResponsesPayu`, `Pg_ResponsesHDFCRazorPay`, and the tables of the other gateways | `Proc_pg_logBilldeskResponse_IUD.sql:50`; `tables/Pg_ResponsesPayu.sql:8`; `hcrp/01_tables_and_pgtype.sql:75` |
| Status API logs | `Pg_ResponsesHDFCRazorPayStatusApi`, and the tables behind `Proc_pg_log*StatusApi_IUD` | `hcrp/01_tables_and_pgtype.sql:116` |
| Portal payment row | `StudentPayment` (generic). In WBPRB: `employment.DAT_PaymentTrasaction` (key `OFTransactionSLNo`), then `DAT_ApplicationForm` through a trigger | `Proc_pg_paymentStatusUpdation_UID.sql:25-36`; `db help/billdesk sts.sql:11-40` |

### 3.3 Stored procedures (names only)

| Purpose | Procedures |
|---|---|
| Hand-off | `Proc_getPayableInfo_R`, `Proc_PaymentGateways_R`, `func_Encrypt`, `func_Decrypt` |
| Kits | `Proc_selectPgKit_R`, `Proc_getPgKitByMerchantID_R`, `Proc_getMerchantID_CCAvenue_R` |
| Request log | `Proc_pg_logBilldeskRequest_IUD`, `Proc_pg_logPayuRequest_IUD`, `Proc_pg_logCCAvenueRequest_IUD`, `Proc_pg_logSBIePayRequest_IUD`, `Proc_pg_logHDFCBilldeskRequest_IUD`, `Proc_pg_logHDFCBilldeskOrderCreateResponse_IUD`, `Proc_pg_logHDFCBilldeskOrderCreateErrorResponse_IUD`, `Proc_pg_logHDFCRazorPayRequest_IUD` |
| Response log | `Proc_pg_logBilldeskResponse_IUD`, `Proc_pg_logPayuResponse_IUD`, `Proc_pg_logCCAvenueResponse_IUD`, `Proc_pg_logSBIePayResponse_IUD`, `Proc_pg_logHDFCBilldeskPaymentResponse_IUD`, `Proc_pg_logHDFCRazorPayResponse_IUD` |
| Status API log | `Proc_pg_logPayuStatusApi_IUD`, `Proc_pg_logCCAvenueResponseStatusApi_IUD`, `Proc_pg_logSBIePayResponseStatusApi_IUD`, `Proc_pg_logHDFCBilldeskResponseStatusApi_IUD`, `Proc_pg_logHDFCRazorPayStatusApi_IUD` |
| Decision ("question" procs) | `Proc_pg_postOperation{Billdesk,Payu,CCAvenue,SBIePay,HDFCBilldesk,HDFCRazorPay}Response_RUID` |
| Final update | `Proc_pg_paymentStatusUpdation_UID` |

The repo has the source of only 15 of these objects (`_docs/dbs_pg/`). The WBPRB (`employment`) versions are not in the repo. Doc 03 covers the procedures of the WBPRB database.

The "question" procs take `@Question` with these values: `check-aready-paid`, `validate-response-data`, `complete-as-success-txn`, `ensure-aready-paid-by-current-txn-id`, `mark-as-refundable-txn`, `complete-as-failed-txn`, `mark-as-duplicate-txn`, `check-mhpayid-already-in-used` (`Proc_pg_postOperationPayuResponse_RUID.sql:19-147`; `pg.hdfc.payu/Services/Queries/PayuCheckMhpayidIsInUsed.cs:40`).

### 3.4 Transaction ID scheme

| Gateway | Local transaction ID | Where `PaymentId` travels | Evidence |
|---|---|---|---|
| `BDSK` | `CustomerID` = `Guid.NewGuid()` | `AdditionalInfo5` | `pg.billdesk/Services/RedirectToRemote/RedirectToBank.cs:38, 64` |
| `HCPU` | `txnid` = Base64 GUID, non-alphanumeric → `_` | `udf5` | `portal.pg.shared/Utilities/IIDGenerator.cs:16-22`; `PayuRedirectToBank.cs:43, 73` |
| `CCAV` | `order_id` = `yyMMddHHmmssfff` + `Random(10,99)`. `tid` = `abs(Guid.GetHashCode())` | `merchant_param5` | `CCAvenueRedirectToBank.cs:56-57, 99-103` |
| `SBI` | `order_id` = `tid` = `yyMMddHHmmssfff` + `Random(10,99)` | `Other_Details[1]` | `SbiEpayRedirectToBank.cs:52-53, 124` |
| `HCBD` | `orderid` = `yyMMddHHmmssfff` + `Random(10,99)` | `additional_info2/3/5` | `HDFCBilldeskController.cs:81, 89-92` |
| `HCRP` | Razorpay `order_id` (from the API). `receipt` = timestamp + random | `notes.PaymentId`, then the request table | `HDFCRazorPayRedirectToBank.cs:44, 79-92`; `HDFCRazorPayResponseConverter.cs:159-209` |

- The portal `PaymentId` is the key of one payment row. One payment row can have many attempts (local transaction IDs) in `Mst_Pg_Requests`.
- Four gateways use a timestamp with a 2-digit random suffix. Two attempts in the same millisecond have a 1 in 90 chance to collide. The repo shows no unique constraint on `Mst_Pg_Requests.TxnId`.

### 3.5 Logging of requests and responses

- Every attempt writes one row to `Mst_Pg_Requests` and one row to the gateway request table.
- Every response (browser or S2S) writes one row to the gateway response table, with the raw message and a `Response_via` value (`callback`, `sts`, `cancel`). Each response gets a new `ResponseId` GUID.
- The status APIs write to separate tables.
- `ILogger` goes to the IIS stdout log (`web.config:8`, `stdoutLogEnabled="true"`). A request-logging middleware exists but is off (`pg.ccavenue/Services/Util/RequestLoggingMiddleware.cs`; `portal.pg.service/Startup.cs:65`).
- The logs contain personal data (name, phone, e-mail) and, for some gateways, secret material (see 5, item S7).

---

## 4. Correctness controls

### 4.1 Decision tree (same in all six gateways)

`pg.billdesk/Services/Queries/BilldeskPostOperations.cs:35-61` (copies in every `*PostOperations.cs`):

1. If the response is not a success → `complete-as-failed-txn`.
2. Else, if the payment row is already paid (`check-aready-paid`):
   - if the row was paid by this same transaction and response (`ensure-aready-paid-by-current-txn-id`) → `mark-as-duplicate-txn`;
   - else → `mark-as-refundable-txn`.
3. Else → `complete-as-success-txn`.

`HCPU` adds a first step: if the `mihpayid` is already in use → `mark-as-duplicate-txn` (`PayuPostOperations.cs:41-45`).

States in `Mst_Pg_Requests.StatusConsidered`: `S` success, `R` failed, `F` refundable, `D` duplicate. `S` and `F` set `DataLocked = 1` (`Proc_pg_postOperationPayuResponse_RUID.sql:40-45, 84-89`).

### 4.2 Controls: what exists and what does not

| Control | Status in the legacy service | Evidence |
|---|---|---|
| Amount check against the fee | **None.** No C# code compares amounts. The response amount is only logged | Search for amount comparisons: no result. `hcrp/03_postOperation.sql:32-38` |
| Amount check against the request | **None** in the repo. `validate-response-data` for `CCAV` and `HCBD` is not in the repo. For `HCRP` it checks only that the request exists | `CCAvenueSuccessDetermination.cs:34-62`; `hcrp/03_postOperation.sql:32-38` |
| Signature check | `BDSK` yes, `HCRP` yes, `HCPU` unclear, `CCAV`/`SBI` decryption only, `HCBD` no | Section 2 |
| "Already paid" before payment | Yes, at the selection step only | `PgHandlerController.cs:98-99` |
| "Already paid" after payment | Yes. A second success for another transaction is marked refundable (`F`). No refund is started | `BilldeskPostOperations.cs:42-48` |
| Never downgrade a paid row | Yes. `Proc_pg_paymentStatusUpdation_UID` returns if `PaymentStatusId = 3` | `Proc_pg_paymentStatusUpdation_UID.sql:25-26` |
| Idempotency of a repeated response | Partly. `DataLocked` stops a repeat after `S` or `F`. A repeat of a success for the same transaction is marked `D` | `Proc_pg_postOperationPayuResponse_RUID.sql:33-34, 133-147` |
| Concurrency | **Not safe.** The check and the update are separate database calls in separate transactions, with no row lock | `BilldeskPostOperations.cs:42-58`; `BillDeskAlreadyPaidDetermination.cs:38`; `BillDeskTransactionSuccessOparation.cs:34-47` |
| Failed and pending | Every non-success code becomes `R` and `PaymentStatusId = 4`. `R` does not lock, so a later success for the same transaction can still complete the payment. Pending (`0002`) is treated as failed | `Proc_pg_postOperationPayuResponse_RUID.sql:98-132`; `pg.billdesk/Constants.cs:14` |
| Status re-query | Called on each response for 5 gateways. The result does not change the decision. No scheduled re-query exists | Section 2 |
| Reconciliation with settlement files | **None** in this service | Search for "reconcil", "settlement": no result |
| Link expiry / repay | The link token has an expiry. A failed attempt leaves the row unpaid, so the candidate can try again with a valid link | `EncryptDecrypt.cs:98-101` |
| e-Sahaj / kiosk / agent | **None** in this service. Doc 03 lists 37 e-Sahaj and offline objects in the portal database | Search for "sahaj", "kiosk": no result |

### 4.3 Race that loses a refund case

1. A candidate opens two attempts, T1 and T2, for one payment row P. Both succeed at the gateway.
2. The two responses arrive at the same time. Both run `check-aready-paid` and see "not paid".
3. Both run `complete-as-success-txn`. Both rows in `Mst_Pg_Requests` get `S` and `DataLocked = 1`.
4. `Proc_pg_paymentStatusUpdation_UID` updates P for the first one and returns for the second one.
5. Result: P is paid once. T2 is marked `S`, not `F`. Nobody sees T2 as a refund case.

The same window exists between the browser callback and the S2S push of one transaction. That case only overwrites `ResponseId`.

---

## 5. Security and quality issues

| ID | Severity | Issue | Evidence |
|---|---|---|---|
| S1 | Critical | `HCBD` accepts a payment result without a JWS signature check. A person who knows a merchant ID, an order ID and a payment ID can post a forged `auth_status=0300` to `response_sts`. The merchant ID is visible in the SDK page | `HDFCBilldeskController.cs:186-196, 370-386`; `HDFCBilldeskReponseConverter.cs:60` |
| S2 | High | `HCPU` response hash check in C# is commented out. The decision depends on an `IsHashMatched` output from a procedure that is not in the repo | `PayuResponseHandler.cs:51`; `PayukSuccessDetermination.cs:15` |
| S3 | High | No check of the paid amount against the fee or the request | Section 4.2 |
| S4 | High | Status APIs run after the decision, or fill only empty fields. Errors are ignored. The server never confirms a success with the gateway before it marks the row paid | `CCAvenueResponseHandler.cs:47-50`; `SbiEpayResponseHandler.cs:47-50`; `HDFCBilldeskResponseHandler.cs:50-53`; `PayuResponseHandler.cs:42-52`; `HDFCRazorPayResponseHandler.cs:55-64` |
| S5 | High | Check-then-act race. It can lose a refund case (4.3) | `BilldeskPostOperations.cs:42-58` |
| S6 | High | Secrets in source control: database user and password, `IEncryptDecrypt.Secrete`, `IHashGenerator.Secrete` in all six appsettings files. 19 commits touch these files, so the history also holds them. The default passphrase of `func_Encrypt`/`func_Decrypt` is in the SQL source | `appsettings.wbprb.Production.json:9, 16, 19` (and the other five files); `_docs/dbs_pg/funcs/func_Encrypt.sql:14`, `func_Decrypt.sql:14` |
| S7 | Medium | Secret material in logs and tables: the PayU salt goes to the request log, the request JSON of `CCAV` and `SBI` includes `WorkingKey`, the PayU status hash string with the salt goes to the debug log. Merchant keys are plaintext columns | `PayuRedirectToBank.cs:137`; `CCAvenueRedirectToBank.cs:41, 204-205`; `SbiEpayRedirectToBank.cs:38, 272-273`; `PayuStatusApiLogger.cs:86-87`; `hcrp/01_tables_and_pgtype.sql:25-27` |
| S8 | Medium | Weak crypto: `SBI` uses IV = key and a 16-byte key. The hand-off AES uses a fixed salt and the same IV for every message. `BDSK` allows MD5 and SHA-1. Several MAC compares are not constant-time and ignore case (Base64 is case-sensitive). `CCAV` and `SBI` responses have encryption but no MAC | `AES256.cs:10-20`; `EncryptDecrypt.cs:33-36`; `BilldeskCrypto.cs:20, 37-50`; `BillDeskController.cs:64` |
| S9 | Medium | Replay of the internal hand-off: `Payload` + `Hash` has no time stamp and no nonce. The gateway controllers do not check `IsPaid` again. An old form can start a new attempt with an old amount | `RedirectToBank.cs:19-41`; `BillDeskController.cs:60-82` |
| S10 | Medium | `HCBD` SDK page takes its full configuration, including `returnUrl`, from a Base64 query string that anybody can build | `HDFCBilldeskController.cs:139-151` |
| S11 | Medium | `HCBD` sends server data as the device data of the customer. It reads the Windows registry of the server | `HDFCBilldeskController.cs:108-113, 396-468` |
| S12 | Low | `HCRP` cancel is an anonymous GET. It can mark a pending attempt as failed. It cannot change a paid row | `HDFCRazorPayController.cs:73-86` |
| S13 | Low | Personal data in gateway pass-through fields (name, phone, e-mail) | `pg.billdesk/.../RedirectToBank.cs:65`; `SbiEpayRedirectToBank.cs:124-127` |
| S14 | Low | Weak transaction IDs (timestamp + 2-digit random, `GetHashCode`) | Section 3.4 |
| Q1 | Quality | No tests. .NET 6 is out of support. A vendor DLL comes from the documentation folder | `AGENTS.md:21`; `pg.ccavenue/pg.ccavenue.csproj` |
| Q2 | Quality | Six copies of the same 15-step pipeline with small differences. Names with typos (`Oparation`, `Secrete`, folder `pg.sbu.epay`) | `AGENTS.md:44` |
| Q3 | Quality | Fragile parsing: split by index with no length check (`BDSK`, `SBI`), `CCAV` breaks on `=` inside a value, `HCBD` uses `decimal.ToString()` for the amount (depends on culture) | `BilldeskReponseConverter.cs:24-59`; `CCAvenueReponseConverter.cs:29-35`; `HDFCBilldeskController.cs:84` |
| Q4 | Quality | Error handling: errors after the database update show an error page instead of the portal. Unreachable code after `return`. `UseExceptionHandler` comes after `UseEndpoints` | `SbiEpayStatusApiLogger.cs:131-134`; `HDFCBilldeskController.cs:197-223`; `Startup.cs:66-79` |
| Q5 | Quality | Configuration drift: Production files point to dev databases. `web.config` points to a Debug build | Section 1.2 |
| Q6 | Data | The vendor folder holds files named `HCRP_Order_Transaction_Details*.xlsx`. They can contain real transaction data. The analysis did not open them | `portal.pg.service/PaymentGatewayDocumentation/HDFCRazorPay/PaymentFlow/` |

---

## 6. Reuse value for the new TypeScript design

### 6.1 What to port

| Item | Port as | Source |
|---|---|---|
| `HCRP` adapter | The best model. Port the order-create call, the callback HMAC, the webhook HMAC, the constant-time compare and the removal of secrets from logs | Section 2.7 |
| `HCBD` request side | JWS HS256 build (`{alg, clientid}` header), headers `BD-Traceid`/`BD-Timestamp`, order fields, SDK launch config, status API body `{mercid, orderid, refund_details}`. **Add** JWS signature verification on every response | Section 2.6 |
| `BDSK` message | Field order of request and response, HMAC rules, auth status codes | Section 2.2 |
| `HCPU` hashes | Request and reverse hash sequences, `verify_payment` call | Section 2.3 |
| `CCAV` | Field list, `encResp` handling, status API. Port the crypto from the vendor Node.js kit in `PaymentGatewayDocumentation/CCAvenue/` | Section 2.4 |
| `SBI` | `EncryptTrans` layout, `Other_Details` format, 15 response fields, double-verification request | Section 2.5 |
| Decision tree | Fail / duplicate / refundable / success, and the rule "never downgrade a paid row". Implement it as one state machine in one database transaction with a row lock on the payment | Section 4.1 |
| Attempt register | One row for each attempt, separate from the payment. Raw request and raw response stored for audit | Section 3.5 |
| Edge cases | Two attempts for one fee, browser and S2S for one attempt, late success after a failure, reuse of a gateway payment ID, customer cancel, pending code `0002`, link expiry | Sections 4.2, 4.3 |

### 6.2 What to avoid

- A payment service that writes into the database of the portal, and a result that returns only as a bare browser redirect.
- Business rules in stored procedures with a `@Question` switch.
- Link tokens made by a database function with a hard-coded passphrase.
- Any success decision without three checks on the server: signature, amount, and a status query to the gateway.
- Status APIs that only log, and empty `catch` blocks.
- One active kit for each gateway and environment (`top 1`). The new design needs a kit for each drive or merchant.
- Secrets in appsettings, in logs and in plaintext columns.
- Transaction IDs from a timestamp and a small random number.
- One copy of the pipeline for each gateway. The new design needs one core and thin adapters.

### 6.3 Can the new system call this service as-is during a transition?

Not as-is. The reasons are:

1. The service reads the fee and writes the result through SQL Server procedures in the **portal database** (`Proc_getPayableInfo_R`, `Proc_pg_paymentStatusUpdation_UID`). The new system uses PostgreSQL.
2. The link token needs SQL Server `EncryptByPassPhrase` (`func_Encrypt`).
3. The result returns as a redirect with no status and no signature. The caller must read a SQL Server table.
4. The service has the verification gaps S1-S5. The new design forbids a "paid" mark without signature, amount and status checks.

A bridge is possible but expensive. It needs a SQL Server shim database with the legacy tables and procedures, a worker that copies the status into PostgreSQL, and a new status query by the new system before it marks a row paid. That is most of the work of a new adapter.

### 6.4 Recommendation

1. Build the payment module of the new system with one interface and one adapter for each gateway and for e-Sahaj. Use this repo as a specification for field mappings, crypto and status APIs. Do not use it as a runtime dependency.
2. Start with `HCRP` and `HCBD`, because the legacy code is the newest for these two. Add JWS verification to `HCBD`.
3. Keep the legacy service only for the legacy drives until their windows close. Fix S1 (JWS verification) in the legacy service now if `HCBD` is active for any live drive.
4. Use `Mst_Pg_Requests` and the `Pg_Responses*` tables as a source to migrate paid status and to reconcile old drives.
5. Rotate every secret in S6 and S7. The secrets are in the git history, so a change of the files is not enough.

---

## 7. Open questions

1. Which gateways are active for WBPRB now? The answer is in `Mst_PgTypes` of each drive database, not in the repo.
2. The WBPRB (`employment`) versions of `Proc_getPayableInfo_R`, `Proc_pg_paymentStatusUpdation_UID` and the `*PostOperation*` procs are not in the repo. Do they check the amount or the hash?
3. Does the live `Proc_pg_logPayuResponse_IUD` compare `LocalHash` with `HASH`?
4. Do the `*StatusApi_IUD` procs change the payment row, or do they only log?
5. Who owns the merchant accounts and the keys for each gateway: the board or the vendor?
6. Is the BillDesk classic (`BDSK`) merchant account still active?

---

## Appendix A — Vendor documents in the repo (not opened)

| Location | Documents |
|---|---|
| `_docs/` | `CCAvenue_Integration _Ver_3_1.pdf`, `_Billdesk- Sample Reco Based Biller - Billdesk PG Interface Specs (1).pdf`, `_Payu- Integration Document Version 2.14.pdf`, `_Payu- Server to Server Doc1.0.pdf` |
| `_docs/diagrams/` | `pg.drawio`, `response model.drawio` (+ PNG, PDF) |
| `portal.pg.service/PaymentGatewayDocumentation/CCAvenue/` | `CCAvenue_Integration_Document_V4.15.pdf`, `PaymentFlow/CCAvenue_PaymentFlow.docx`, integration kits (ASP, ASP.NET, JSP, Node JS, PHP, Perl, Python, Ruby on Rails, Android) |
| `portal.pg.service/PaymentGatewayDocumentation/HDFCRazorPay/PaymentFlow/` | `HDFCRazorPay_PaymentFlow.docx`, `RazorPay_PaymentFlow.docx`, `RazorPay_UserManual.docx`, `HDFC_CollectNow_Security_Audit_Checklist.docx` (and `_v2`), `Sample Security Audit Checklist.docx`, `HCRP_Order_Transaction_Details*.xlsx` (3 files), `HCRP_SHA256_Code_Hashes.xlsx`, `HCRP_URL_SHA256_Code_Hashes.xlsx`, Python build scripts, 4 screenshots |

The repo has no vendor document for SBI ePay or for HDFC BillDesk v2 (JOSE).
