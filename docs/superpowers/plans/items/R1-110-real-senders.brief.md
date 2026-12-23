# Lead brief: R1-110 Real SMS and e-mail senders with the registered texts

Date: 2026-12-23. Work on the branch `item/R1-110-real-senders` (cut from `main` at `f29167c7`). Package 1 is pull
request 1. Packages 2 and 3 wait for the inputs below.
Needed before the EFR go-live: today the only SMS adapter is `fake`.

## Owner decisions of 2026-12-23

1. Use the same providers as the legacy system: **ZeptoMail** (Zoho) for e-mail, and the present SMS provider.
2. **The new portal calls the SMS provider directly.** It does not use the relay of the owner's company
   (`eiipl-notification.azurewebsites.net`).

3. **English only** for SMS and e-mail now. No Bengali message is sent or registered. The Bengali pages of the portal stay.

The lead recommends new keys, only for this portal: the keys of the legacy system are in its repository.

## Facts of the legacy system (read on 2026-12-23)

- E-mail: `POST https://api.zeptomail.com/v1.1/email`, header `Authorization: Zoho-enczapikey <key>`, JSON with
  `from`, `to`, `subject`, `htmlbody`. The stored answer of a good call has the code `EM_104`, "Email request received".
  This means accepted, not delivered. Senders: `wbprb0` to `wbprb9@applythrunet.co.in`.
- SMS: JSON to the relay with `senderId` = `WBPRBR#<vendor template ID>`, the number with `91` in front, and the text.
  The provider behind the relay is not confirmed. A column name (`Sarv_templateId`) points to Sarv.
- The logins in `employment.MST_EmailSMSSettings` are not used by the portal code. Do not use them.
- Registered DLT texts: 29 rows in `employment.MST_SMSTemplates`, header `WBPRBR`. The DLT entity ID was not found.

| Vendor ID | DLT template ID     | Registered text                                                                                                                                               |
| --------- | ------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 10128     | 1207166005457296983 | Dear User, Your OTP for mobile verification in West Bengal Police Recruitment Board is {#var#} valid upto {#var#}. Please do not share it with anyone. WBPRBR |
| 10125     | 1207166005441553170 | Your Application form Sl.No - {#var#} is successfully submitted for West Bengal Police Recruitment Board. Refer this no for any further communication. WBPRB  |
| 10126     | 1207166005388339004 | Get Your {#var#} for the Post of {#var#} from {#var#}. Appl SL No: {#var#} ; DOB: {#var#}. WB Police Recruitment Board                                        |

Do not use 10124 and 10129: these texts send a password.

## What to build

### Package 1: ZeptoMail adapter (can start now)

- `EMAIL_ADAPTER=zeptomail`, with the key and the base address in settings. A missing key stops the start of the worker.
  The base address must be `https:`. `smtp` and `memory` stay.
- Read the present ZeptoMail API document first. Use the plain text body. Set click and open tracking off for each
  message, if the API permits it.
- A timeout, a connection error, 429 and 5xx: `TransientSendError`. Another 4xx: `PermanentSendError`. A 2xx answer
  that has no success code is an error, not a success.
- No log line, job error or audit row has the key, the address, the text, a code or the answer body.

### Package 2: registered SMS texts (after R1-105 merges)

R1-105 also changes `packages/notify/src/templates.ts`, so it merges first.

- Header `WBPRBR`. Add the vendor template ID to `SmsTemplate` and `SmsMessage`.
- All OTP purposes use the 1 registered OTP text. The present check `duplicate_dlt_template_id` refuses this: permit the
  same DLT ID only when the header and the text are also the same.
- The OTP text has 2 variables: the code, and the end time of the code. Take the end time from `expiresAt` of the job, in
  Indian time, `dd/MM/yyyy HH:mm:ss`. Do not calculate it from the time of the send.
- "Application submitted" uses 10125.
- English only (decision 3): a candidate who uses the Bengali pages also gets the English SMS and e-mail. Remove the `_bn`
  messages of `application_complete` and `application_edited`, and the Bengali part of the messages of R1-105 if it is
  still there. Jobs that are in the queue at the deploy can still have a `_bn` code: they must not fail.
- The new texts are drafts for the registration (the owner gives them to the Board):

| Name                  | Text                                                                                                                                                                 |
| --------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| WBPRB_REG_NO          | Your registration with West Bengal Police Recruitment Board is successful. Your registration number is {#var#}. Use it to log in. WBPRB                              |
| WBPRB_ACC_CHANGED     | Your password or contact details for West Bengal Police Recruitment Board were changed. If you did not do this, contact the WBPRB helpdesk. WBPRB                    |
| WBPRB_APPL_CHANGED    | Your application {#var#} for West Bengal Police Recruitment Board was changed. Log in to the portal to download the new application form. WBPRB                      |
| WBPRB_CONTACT_REQ     | A change of your contact details for West Bengal Police Recruitment Board was requested. If it was not you, contact the WBPRB helpdesk at once. WBPRB                |
| WBPRB_CONTACT_CONFIRM | To confirm the change of your contact details, open the West Bengal Police Recruitment Board portal and select "I have a contact change request". WBPRB              |
| WBPRB_CONTACT_WAIT    | To confirm the change of your contact details, open the West Bengal Police Recruitment Board portal from {#var#} and select "I have a contact change request". WBPRB |
| WBPRB_OTP_PURPOSE     | Dear User, Your OTP for {#var#} in West Bengal Police Recruitment Board is {#var#} valid upto {#var#}. Please do not share it with anyone. WBPRB                     |

- WBPRB_ACC_CHANGED is also the message after a completed staff change (R1-105, "done").
- Until a text has its real DLT ID, mark it as not registered. With a real SMS adapter the portal does not send them by
  SMS. It must not fail the action of the candidate, and it writes 1 clear state in `notification_log`. The e-mail goes out.
- R1-105 relies on a warning to the old mobile number. Without a registered text, only the e-mail warning goes out. Put this
  in the pull request as a risk: **the warning text needs registration before R1-105 is used in production.**

### Package 3: SMS adapter (after the API document of the provider)

- `SMS_ADAPTER=<provider>`, with key, address and entity ID in settings; the same error and log rules as package 1.
- `https:` only. If the provider accepts the key only in a URL, stop and ask the owner: a URL goes into logs.
- Do not guess the request format from the legacy relay.

### All packages

- Tests use a local stub server. No test, CI job or cloud session calls a real provider or has a real key.
- A command for 1 test message to 1 address that the operator enters. It writes an audit row. It is not a public route.
- A document for the operator: settings, change of a key, and what to do when the provider does not answer.

## Security review: check these points

- The key is in no log, error, image or repository file.
- A retry after a timeout can send a message 2 times. Show the effect, and use an ID of the request if the provider has one.
- The provider answer is untrusted text.
- `NOTIFY_ALLOW_FAKE_SENDERS` stays off in production.

## Questions for the owner

1. The OTP text says "mobile verification" for each purpose, also for a password reset. Accept this for the EFR drive?
   Recommended: yes, and register separate texts later.
2. Which sender address: `applythrunet.co.in` now, or a domain of the Board? Recommended: `applythrunet.co.in` for the EFR
   drive, because the legacy system already sends from it.

## Inputs that are still missing

From the owner's company: the name of the SMS provider and its API document, the DLT entity ID, 1 new SMS key and 1 new
ZeptoMail key. The keys go only into the settings of the server, never into a chat, a brief or the repository.

From the Board: registration of the 7 new texts of package 2, with the DLT template ID and the vendor template ID of each.

## Done

The item gate passes, all CI checks are green, and the operator sent 1 real SMS and 1 real e-mail from the staging
server. Before that, the item is "built", not "live".
