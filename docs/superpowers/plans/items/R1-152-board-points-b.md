# R1-152 Board points B Implementation Plan

This file is written in ASD-STE100 Simplified Technical English. Code, commands and names stay as
they are. Test cases:
[R1-152-board-points-b.test-cases.md](R1-152-board-points-b.test-cases.md).

**Goal:** 4 points of the demonstration of 2026-12-29. (1) A candidate can change the name and the
date of birth until the first submitted application. (2) The profile has a preview. (3) The
application form takes the year of pass from the profile. (4) The button "Verify" of the OTP step has
space around it.

**Design:** `docs/superpowers/specs/2026-12-05-prb-portal-design.md` §6.1, §6.2, §6.4, §7, §8.4, §8.6,
§14, §16.

## The present system

- The account (`candidate_account`: name, date of birth, mobile number, e-mail, password hash) and the
  profile (`candidate_profile`: the other details, with a `version`) are in the central database
  `prb_central`. `GET /candidate/v1/profile` puts them together. `PUT /candidate/v1/profile/personal`
  saves the personal section: the body has the `version` that the page showed, and a different stored
  version gives `409 profile_changed`.
- The profile has 5 sections: personal, contact, address, education, languages. A section is complete
  when its necessary values are stored. A "pending" section is complete for the start of an application
  but misses a value that the submit needs.
- Each drive (recruitment) has its own database. A draft (`application_draft`) is 1 row for each
  account. The submit writes 1 row of `application`, with `submitted_at` and with a copy of the profile
  (the snapshot), and marks the draft. The worker copies a summary to `prb_central` some seconds later.
- The preview of an application makes a digest of the values that it shows. The submit makes the digest
  again from the data of that moment. Another digest gives `409 profile_changed`.
- A form value that comes from the profile is in `fromProfile` of the draft view. It is read only, and
  the server refuses it in a body (`from_profile`).

## Decisions

### Name and date of birth ("the identity")

| ID  | Decision                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| --- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| P1  | **Source of truth: the drive databases.** The account is locked when a drive has a row of `application` for it with `submitted_at`. The state (held, cancelled) does not matter. The summary is a late copy, so the server does not use it. A marker in `prb_central` is refused: the submit commits in the drive database, so the marker and the application can differ after a failure.                                                                                                           |
| P2  | **1 lock for each account in each drive database:** `pg_advisory_xact_lock(7273, hashtext(account id))`. 7273 is the next free key. The submit takes it as the first statement of its transaction and only then reads the account and the profile from `prb_central`. The change takes it in each ready drive and only then looks for a submitted application.                                                                                                                                      |
| P3  | **Order of a change:** open 1 transaction in each ready drive, in the order of the drive code, and take the lock; look for a submitted application; then the central transaction (P5) commits; then the drive transactions end. No code waits for a drive while it holds a central row, so there is no deadlock. Change first: the submit waits, reads the new identity, and the digest gives `409 profile_changed`. Submit first: the change sees the application and gives `409 identity_locked`. |
| P4  | **Fail closed.** A ready drive that does not answer gives `503 drive_unavailable` with `Retry-After`. A registry row that is `creating` or `failed` is not read: a row never leaves the state `ready`, so such a drive had no application. The drives are read only when the identity changes, so another change of the profile does not depend on them.                                                                                                                                            |
| P5  | **1 central transaction.** It writes the profile section with its version check and then the identity (`updateIdentity`: only where the old values are the values that were read, and with no staff lock). The version always goes up. So of 2 changes with the same version, 1 gives `409`. `updated_at` moves too, so the text of R1-147 shows in each draft.                                                                                                                                     |
| P6  | **API.** The body of `PUT profile/personal` gets the optional keys `name` and `dateOfBirth`. No key, or the stored value: no change, also when the account is locked. An older page still works. The rules are `normalizeName` and `checkDateOfBirth` of `@prb/accounts`. Errors: `422 profile_invalid`, paths `name` and `dateOfBirth`, codes `required`, `name_invalid`, `date_of_birth_invalid`.                                                                                                 |
| P7  | **Audit.** 1 save is 1 audit event. With a change of the identity its action is `account.identity_change` on `candidate_account`, with the old and the new values of all changed fields of the save. Else it is `profile.personal_update`, as today. The triggers write the rows of `audit_change`. A log line has only the account ID, the section, the result and the request ID.                                                                                                                 |
| P8  | **Migration `central/0042`:** `grant update (name, date_of_birth)` to `prb_app`, and a trigger on `candidate_account` that adds 1 row of `duplicate_check_work` when 1 of the 2 values changes. The check runs again for the account.                                                                                                                                                                                                                                                               |
| P9  | **Entries of the duplicate check.** `duplicate_entry` has 1 row for each pair. A new match with another account gives a new open entry. An open entry stays open. A decided entry and a link stay as they are: staff decided about the persons, and a change of the candidate must not undo it. Question Q4.                                                                                                                                                                                        |
| P10 | **Portal.** The personal form shows the 2 fields as inputs. The list of the applications of R1-147 (the summary) decides only what the page shows: 1 submitted application makes the fields read only with the reason. A list that did not load, or that is late, shows inputs, and the server decides. After `409 identity_locked` the fields become read only with the stored values, the other answers stay, and the candidate saves again.                                                      |

The readers of the 2 values:

| Reader                                                    | Result of a change                                                                                                            |
| --------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| Password rule (no name or birth date in the password)     | The next change of the password uses the new values. The present password is only a hash: it is not checked again (a limit).  |
| Contact request (`/contact-request`)                      | The candidate gives the registration number and the present date of birth. The old date gives the same answer as a wrong one. |
| Help desk, finder of contact requests, staff lock         | They read the account, so they show and find the new values.                                                                  |
| Drafts, eligibility, age rule, list of the advertisements | They read the account at each request. A step with the old date becomes `incomplete`.                                         |
| Submit, snapshot, column `name` of the application        | The read after the lock (P2).                                                                                                 |
| Submitted application, edit window, PDF                   | They use the snapshot. It never changes.                                                                                      |
| Summary                                                   | It has no name and no date of birth.                                                                                          |
| Duplicate check and its queue                             | P8 and P9.                                                                                                                    |

### Profile preview

| ID  | Decision                                                                                                                                                                                                                                                                                                                                                 |
| --- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| P11 | **Page `/profile/preview`** (and `/bn/profile/preview`). It uses the same row builder as the profile page (a new file `profileRows.tsx`), so the 2 pages cannot differ. The Aadhaar number has only its last 4 digits. "Change" opens the form of the section on the profile page; for the contact section it opens the section with its 2 change links. |
| P12 | **The way to it.** The profile page always has a link to it. A save that makes the profile complete (5 sections, none pending) opens it, with the saved text. A save of a profile that was complete before goes to the profile page, as today.                                                                                                           |
| P13 | **The confirmation is not stored.** The button changes only the page: a text says that the details are ready and links to the advertisements. A stored confirmation needs a column, a route, an audit event and a rule for each later change, and nothing reads it. It stops nobody. Question Q1.                                                        |
| P14 | **A profile that is not complete** has a list of the sections to complete, and no button.                                                                                                                                                                                                                                                                |

### Exam year

| ID  | Decision                                                                                                                                                                                                                                                                                                                                                                                   |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| P15 | **A fixed map** `EXAM_YEAR_FIELDS` in `packages/eligibility/src/mapping.ts`: `class_x_year` from `madhyamik`, `hs_year` from `higher_secondary`, `graduation_year` from `graduation`. It applies to a field of the type `number` that the drive has. **No new drive version** is necessary, and it applies to each published version.                                                      |
| P16 | **`ProfileFacts` gets the optional key `examYears`** (a year or `null` for each of the 3 levels). The draft service sets it from the profile. Only `profileFormValues` reads it: a year goes to `values` and `fromProfile`; `null` goes to the new list `missing`. `driveValuesOf` does not change, so the check before the start stays the same (education is not necessary for a start). |
| P17 | **`missing` works as an area field of R1-87:** a stored value is not used, a value in a body is refused with `from_profile`, and the section is `incomplete` when a value is stored. A required field then gives `required`, so the step cannot be saved. An optional field can stay empty.                                                                                                |
| P18 | **The view** gets the optional key `profileMissing` (the visible and hidden fields of `missing`), only for a draft and only when it is not empty. An older portal ignores it. The form shows the label, "Not in your profile" and a link to `/profile?edit=education#education`. An error of a year that the drive refuses shows at the value with the same link.                          |
| P19 | **Drafts with a typed year.** The same year: no change. Another year: the profile year applies and the step is `incomplete`, so the candidate sees it and saves it.                                                                                                                                                                                                                        |
| P20 | **Submitted applications.** The facts of a snapshot have no `examYears`. So the read, the edit window and the PDF use the stored column, as before. `EDIT_PROFILE_FIELDS` does not change, and a version that lists a year field in `editWindow.fields` still loads. No drive file in the repository lists one. Question Q5.                                                               |

### OTP panel, guide, texts

| ID  | Decision                                                                                                                                                                                                                                                                |
| --- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| P21 | **The space** is in the shared style (`packages/ui/src/styles/additions.css`), with 1 class on the button row of `OtpPanel`. The 3 users are the sign-up, the password reset and the contact change. The contact request page has its own button row, which is correct. |
| P22 | **The guide** opens the preview after the languages section and makes 1 picture of it. It takes no year for a field that comes from the profile. The profile of the drive file must have the education.                                                                 |
| P23 | Each new text is in `en.json` and `bn.json`, at the end.                                                                                                                                                                                                                |

## Limits

- After a submit the list on the page can be some seconds late. The candidate then sees inputs and gets
  the refusal with the reason.
- 1 drive database that does not answer stops each change of the identity.
- The present password can have the new name in it.

## Questions for the owner

| ID  | Question                                                             | Recommendation                                                                                |
| --- | -------------------------------------------------------------------- | --------------------------------------------------------------------------------------------- |
| Q1  | Must the candidate confirm the preview before the first application? | No. The preview of the application already asks for a tick on the name and the date of birth. |
| Q2  | A new code by SMS before a change of the identity?                   | No code. The lock and the audit limit the harm, and each code costs money.                    |
| Q3  | A limit for the number of changes?                                   | No limit. The audit has each change.                                                          |
| Q4  | Open a pair again that staff decided as "not a duplicate"?           | Not now. Staff see the audit.                                                                 |
| Q5  | Can an edit after the submit change a year?                          | No. A drive should not list a year field in its edit window.                                  |

## Tasks

- [ ] **Task 1:** migration `central/0042`, `updateIdentity` in `packages/accounts` (TC-01 to TC-03).
- [ ] **Task 2:** the lock, the submit, the save of the personal section (TC-04 to TC-20).
- [ ] **Task 3:** `EXAM_YEAR_FIELDS`, `profileFormValues`, merge, check, view, draft service (TC-40 to TC-49).
- [ ] **Task 4:** texts (TC-62), the personal form (TC-21 to TC-23), the preview (TC-30 to TC-36), the year in the form (TC-50, TC-51).
- [ ] **Task 5:** the browser tests (TC-24, TC-37, TC-52, TC-60), the OTP space, the guide (TC-61).
- [ ] **Task 6:** design §7, README, ROADMAP, the item gate, the pull request.
