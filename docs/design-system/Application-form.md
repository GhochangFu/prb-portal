# Application form

How a candidate gets from "Apply now" to the acknowledgement slip, and the rules every step of the form follows.

## The journey

1. **Register once.** Mobile number with `OtpInput`, e-mail (optional), a password. The registration number (`rb-id`, e.g. WBPRB26R0412887) is shown on screen and sent by SMS.
2. **Profile.** Details that do not change between applications: name, father's and mother's names, date of birth, gender, category, address, Madhyamik details. Each new application copies them in as `readonly` fields with "From your profile. Edit profile".
3. **Choose an advertisement.** From a `VacancyCard`. Before the form opens, show the eligibility check: age on the cut-off date (from `DateOfBirth`), qualification, domicile, knowledge of Bengali or Nepali, gender where a post is gender-specific. A candidate who fails a hard rule is told which rule and is not taken into the form.
4. **Fill the form in six steps**, each a `FormSection` under the `ApplicationStepper`:
   1. Personal details — what the profile does not hold for this post: special categories (ex-serviceman, Home Guard, sportsperson), identification mark, height and chest as declared (cm).
   2. Address — permanent and for communication, district, police station, PIN.
   3. Qualification — board, year of passing, marks; higher qualifications optional.
   4. Photo and signature — `FileUpload`, plus certificates the answers above require (category, ex-serviceman discharge).
   5. Review and declare — `ReviewList` for every section, then `Declaration`.
   6. Pay fee — the amount for the candidate's category, the payment gateway, and the result.
5. **Acknowledgement.** `AcknowledgementSlip` with the application number, downloadable as PDF.
6. **Track.** `ApplicationCard` on the dashboard and `RecruitmentStages` on the application page through every stage.

## Rules for every step

- One column, at `form-max`. Questions in the order the candidate's documents list them.
- Ask only what this post needs. Fields that depend on an answer appear under that answer, not on a later page.
- Every "Save and continue" saves. A candidate who leaves and returns lands on the first incomplete step with their answers intact.
- Validate when the candidate presses "Save and continue", not while they type. Then show the `ErrorSummary` and the field errors together.
- The stepper allows going back to any done step; going forward needs the current step to pass.
- Uploads check type and size in the browser first; the server checks again.
- The application locks at submission. Before that, the candidate can change anything. After it, the only change is "Withdraw application" (`Modal`, danger), if the advertisement allows it.
- Payment failures say whether money was taken and what to do; a payment whose result is unknown shows "We are confirming your payment with the bank. Check again in 30 minutes" and never invites a second payment.
- Every step's `PageHeader` carries a tertiary "Get help with this form" link to the FAQs and the Board's phone numbers.
- Session time-outs warn 2 minutes before, with a button to stay signed in, and never lose saved steps.

## Field rules

- Names: capital letters as in the Madhyamik admit card; allow spaces, full stops and apostrophes; no titles (Mr, Sri, Smt).
- Mobile: 10 digits with a fixed "+91" prefix; accept spaces and strip them.
- PIN: 6 digits, `inputmode="numeric"`.
- Dates: `DateOfBirth` (three fields) for dates the candidate knows; a date picker only for choosing a future date.
- Height and chest: number fields with a "cm" suffix; one decimal place allowed.
- Category and gender: `ChoiceGroup` radios, never pre-selected.
- Long lists (district → police station → post office): `SelectField`, each filtered by the one before.
