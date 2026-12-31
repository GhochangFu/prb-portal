# R1-159: the password reset asks for the date of birth

This file is written in ASD-STE100 Simplified Technical English.

**Problem (owner question, 2026-12-31).** A telecom company can give an old mobile number to another
person. The password reset asked only for the number and its OTP, so the new holder of the number could
set a new password and open the account of the candidate.

**Change.**

- The bodies of `POST /candidate/v1/password-reset/verify` and `/complete` have `dateOfBirth`
  (`YYYY-MM-DD`, required).
- The verify compares the date after a right code. Another date, or a number with no account, gives
  `422 verification_invalid` and no token. The code is used up: 1 code permits 1 date, and the limits of
  the codes (R1-05, 15 a day) limit the tries.
- The complete compares the date again, because the OTP service also gives a token of the purpose
  `password_reset`. Another date uses up the token.
- Each refusal writes the log line `password_reset_refused`, with no date and no mobile number.
- The page has the field "Date of birth" before "Send OTP". After a refusal the details stay on the
  page and can be changed. The text does not tell if the account or the date is the cause.
- The registration (owner request, 2026-12-31): the hint of the mobile number asks for the
  Aadhaar-linked number. It is a request, not a check.
- The names (owner request, 2026-12-31): the Bengali pages are hidden, so the English pages ask for
  English letters only and refuse a new name in Bengali letters (candidate, father, mother, husband).
  A stored name that does not change stays accepted. The server and the hidden Bengali pages accept
  both scripts as before.
- The message box and the help line of the account pages have a space to the next element.

The staff password reset does not change. No migration. The portal and the API must be installed
together: the old page sends no date of birth.

**Tests.** The page tests failed before the change. The API and browser tests need the services and run
only in CI; they were written before the code and were not run on the old code.

| ID           | Case                                              | Expected result                                     |
| ------------ | ------------------------------------------------- | --------------------------------------------------- |
| TC-R1-159-01 | A right code with a wrong date of birth           | `422 verification_invalid`, no token, code used up  |
| TC-R1-159-02 | The complete with a token and a wrong date        | `422 verification_invalid`, token used up, no write |
| TC-R1-159-03 | No date, an empty date or a date of another form  | `400`                                               |
| TC-R1-159-04 | The page with no date of birth                    | An error at the field, no request                   |
| TC-R1-159-05 | The calls of the page                             | The verify and the complete send the date           |
| TC-R1-159-06 | The page after a refused date                     | The message shows, the details can be changed       |
| TC-R1-159-07 | The full flow in the browser with a wrong date    | No reset; the right date then resets                |
| TC-R1-159-08 | The hint of the mobile number in the registration | It asks for the Aadhaar-linked mobile number        |
| TC-R1-159-09 | A name in Bengali letters on an English page      | An error at the field; the Bengali page accepts it  |
| TC-R1-159-10 | The same in the profile, and a stored name        | An error, no request; the stored name is accepted   |
