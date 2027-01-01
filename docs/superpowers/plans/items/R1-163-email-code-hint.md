# R1-163: where to look for a code from an e-mail, and the sender name

This file is written in ASD-STE100 Simplified Technical English.

**Problem (test of 2027-01-01).** The real e-mails of the portal came to a Gmail inbox, but Gmail put
the 5 OTP e-mails in the tab "Updates", not in "Primary". A candidate who looks only at "Primary" can
think that the code did not come.

**Change (owner request, 2027-01-01).** After each field for a code from an e-mail, the page shows:
`Did the code not come? Look in the "Updates" tab and the spam folder of your e-mail.` The places are:

- the sign-up, step e-mail
- the change of the e-mail address, both codes
- the contact change request of a member of the staff, the code from the e-mail
- the edit of an application, the code from the e-mail

A field for a code from an SMS does not have the line. The password reset sends its code only by SMS.
No route, rule or message changes.

**Sender name (owner request, 2027-01-01).** Each e-mail shows the sender name "West Bengal Police
Recruitment Board", as in the legacy system. Before, an inbox showed only the address. The name is a
constant (`EMAIL_FROM_NAME`), so there is no new setting. The address still comes from `EMAIL_FROM`.

**Test cases.**

- TC-R1-163-01 (`packages/ui/test/i18n-r1-163.test.ts`): the text in English and Bengali.
- TC-R1-163-02 (`apps/portal/test/account-sign-up.test.ts`): the sign-up.
- TC-R1-163-03 (`apps/portal/test/account-contact.test.ts`): the change of the e-mail address and of
  the mobile number.
- TC-R1-163-04 (`apps/portal/test/contact-request-flow.test.ts`): the contact change request.
- TC-R1-163-05 (`apps/portal/test/edit-form.test.ts`): the edit of an application.
- TC-R1-163-06 (`packages/notify/test/zeptomail.unit.test.ts`) and TC-R1-163-07
  (`packages/notify/test/smtp.test.ts`): the sender name with ZeptoMail and with SMTP.
