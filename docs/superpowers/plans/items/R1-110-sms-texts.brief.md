# R1-110 package 2: the approved SMS texts

Date: 2026-12-23. It replaces the package 2 parts of the other 2 briefs of R1-110 where they are different. Branch
`item/R1-110-real-senders`, cut again from `main` at `84a953d9` (packages 1 and 3 and R1-105 are merged).

## The approved texts (header `WBPRBR`)

The text that we send is exactly the approved text. Never change a word, a space or a point. English only. Each value has at
most 30 characters. No message has a password.

<!-- prettier-ignore -->
| Name | DLT template ID | Text |
| --- | --- | --- |
| WBPRB_OTP_VALIDATE | 1207166005457296983 | `Dear User, Your OTP for mobile verification in West Bengal Police Recruitment Board is {#var#} valid upto {#var#}. Please do not share it with anyone. WBPRBR` |
| WBPRB_ACC_ | 1207166005430640863 | `Your account creation is successful. UID: {#var#}, PWD: {#var#} for West Bengal Police Recruitment Board. Thank you.` |
| WBPRB_APPLSUB | 1207166005441553170 | `Your Application form Sl.No - {#var#} is successfully submitted for West Bengal Police Recruitment Board. Refer this no for any further communication. WBPRB` |
| WBPRB_newpwd | 1207166005406234130 | `Your new password for the UID : {#var#} is {#var#} for West Bengal Police Recruitment Board. Thank you.` |
| WBPRB_ACC_ALERT | none: waits for approval | `A change of your {#var#} for West Bengal Police Recruitment Board was {#var#}. If it was not you, contact the WBPRB helpdesk at once. WBPRB` |

WBPRB_ADMIT_DWNLOAD (1207166005388339004) is approved too, but the portal has no admit card message. This package does not
build one.

## Lead decisions

- **T1 The map.** The SMS codes stay as they are, except T4.

<!-- prettier-ignore -->
| SMS template code | Text | Values, in order |
| --- | --- | --- |
| `otp_<purpose>_sms` (5 purposes) | WBPRB_OTP_VALIDATE | variable `code`; the end time (T2) |
| `account_registered_sms` | WBPRB_ACC_ | variable `registrationNumber`; fixed `as chosen by you` |
| `application_complete_sms_en`, `_bn`, `application_edited_sms_en`, `_bn` | WBPRB_APPLSUB | variable `applicationNo` |
| `account_password_changed_sms` (new) | WBPRB_newpwd | variable `registrationNumber`; fixed `now active` |
| `account_security_notice_sms`, `contact_request_done_sms_en` | WBPRB_ACC_ALERT | fixed `contact details`; fixed `completed` |
| `contact_request_warning_sms_en` | WBPRB_ACC_ALERT | fixed `contact details`; fixed `requested` |

- **T2 The end time of an OTP** comes from `expiresAt` of the job, in Indian time, `dd/MM/yyyy HH:mm:ss`. The processor gives it
  to the renderer. The callers and the job payload do not change, so an OTP job of the queue at the deploy works. An OTP SMS
  with no `expiresAt` is a permanent error, with no send.
- **T3 A place of a text** is a variable of the caller, a fixed value of the template, or the end time. The rule of 1 to 30
  characters applies to each value. `variables` stays the list of the caller.
- **T4 Password and contact notices are different texts.** A password reset and a password change of a candidate use
  `account_password_changed_sms` with the registration number of the account. A contact change keeps
  `account_security_notice_sms`. The e-mail texts do not change. The staff reset has only an e-mail.
- **T5 Not registered.** `SmsTemplate` and `SmsMessage` get `registered: boolean`. The 3 WBPRB_ACC_ALERT templates have
  `registered: false` and 1 placeholder ID (19 digits, prefix `1007`): the table `notification_log` requires 19 digits. The relay
  adapter refuses such a message before a request, with the present code `sms_template_not_registered`, also when the header is
  `WBPRBR`. The check of the header stays. `fake` sends it. The action of the candidate does not fail, the e-mail goes out,
  and `notification_log` has 1 row `failed` with that code.
  Correction after the item gate: a candidate's own change of the mobile number has no e-mail notice (R1-06), only 2 SMS. With the
  relay, that change gives no notice on any channel until the text is approved (owner question 1).
- **T6 The registry check** refuses a template with `registered: true` and an ID with the prefix `1007`, and a template with
  `registered: false` and another prefix. The same DLT ID is permitted for more than 1 code only when the header, the text and
  `registered` are the same.
- **T7 Visible before a deploy.** (a) A command `check-sms-templates` of the notify CLI: it needs no setting, no database and no
  network. It prints 1 JSON line for each SMS template (code, name of the approved text, DLT ID or null, registered) and
  gives exit code 1 when a template is not registered, else 0. (b) The worker writes 1 warning line at the start, with the codes,
  when `SMS_ADAPTER=relay` and a template is not registered. The worker starts. (c) The README has the table and the deploy step.
- **T8 English only.** The confirmation and the edit notice use the `_en` codes for each language, SMS and e-mail, and the
  English drive name. The `_bn` codes stay in the registry only for jobs of the queue, and give the English text. Rows that exist
  in `application_message` do not change. The Bengali pages do not change.
- **T9** `send-test-sms` takes the text, the ID and the header from the registry constants of WBPRB_OTP_VALIDATE. Its
  message does not change.
- **T10** No resend after an unclear answer, no speed limit, no mobile number, login or key in the repository, no real provider.
- **T11** README: correct each sentence that is now false (the guard "before package 2", the header `WBPRBT`, the DLT IDs, the
  minutes of the OTP SMS, the `_bn` codes). The ROADMAP row keeps the state `review`.

## Owner questions for the pull request

1. The ID of WBPRB_ACC_ALERT. Without it, no contact warning goes out by SMS, only by e-mail: risk for R1-105 in production.
   A candidate's own change of the mobile number sends only SMS, so it gives no notice at all. An e-mail notice for it is new scope.
2. WBPRB_APPLSUB says "successfully submitted", also after an edit of the application.
3. WBPRB_ACC_ and WBPRB_newpwd have the word for a password. We send `as chosen by you` and `now active`.
4. WBPRB_ADMIT_DWNLOAD has no message in the portal. It needs a post name of at most 30 characters and has the date of birth.
5. The company team compares the 4 texts with the DLT portal, letter by letter, before the go-live.
