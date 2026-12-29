# R1-147 Messages about a changed profile Implementation Plan

This file is written in ASD-STE100 Simplified Technical English. Code, commands and names stay as
they are. Test cases:
[R1-147-profile-change-messages.test-cases.md](R1-147-profile-change-messages.test-cases.md).

**Goal:** A candidate must know which applications a change of the profile changes, before the save,
after the save, and on the application (owner decision of 2026-12-29).

**The data does not change.** A draft uses the profile of today. A submit stores the profile in the
application (design §6.2). This item adds only texts, and 2 optional keys of the draft view (messages 3 and 4).

## Decisions

| ID  | Decision                                                                                                                                                                                                                                                                                                           |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| P1  | **1 notice for all forms.** `SectionForm` shows `ChangeNotice` as the last part of the body, directly above the Save button. It gets plain data (`ProfileApplications`), because it is a client component. The server page reads the list.                                                                         |
| P2  | **The 2 groups.** Submitted: an application with a number, also when it is held or cancelled. In progress: a draft whose next action is `continue`, so the window of its drive is open. A draft of a closed drive is in no group: the candidate cannot submit it.                                                  |
| P3  | **A list that does not load** is `null`, not an empty list. The notice then has a general text that is true for each candidate. The page and the save work.                                                                                                                                                        |
| P4  | **Aadhaar.** The profile copy in an application has no Aadhaar number (`ProfileSnapshot`), in a draft or after the submit. The notice of the 2 Aadhaar forms says only this. The text after the save has the number of the application, as for the other sections: it is true.                                     |
| P5  | **Mobile number and e-mail address.** An application stores them at the submit, as the other details. So the first step of the change flow shows the same notice above its button, before the candidate asks for an OTP. The end text names the submitted application.                                             |
| P6  | **Message 4 compares with the start of the draft**, not with its last save. The text says "after you started". A save of an answer, an upload or a declaration does not show the profile details again, so it must not remove the message. The message stays until the submit.                                     |
| P7  | **No migration.** `candidate_profile.updated_at` and `application_draft.created_at` exist. A save of the same values writes nothing, so its time does not change.                                                                                                                                                  |
| P8  | **1 clock.** The draft has the time of the service clock; the profile had the time of the database. 2 clocks can give a wrong message when the candidate saves the profile and starts an application at once. The save of the profile now writes `updated_at` from the service clock, as `candidate_account` does. |
| P9  | **The key `profileChanged`** is optional in the draft view, and only `true` is sent. An older portal drops it. A portal with an older API shows no message.                                                                                                                                                        |
| P10 | **Message 3** uses `submittedAt`, which the view has. It is between the confirmation and the stored answers. After a saved edit (`edit_count`, design §8.6) the answers are not only those of the submit, so the view has the optional key `edited` and the text also names the saved changes.                     |
| P11 | **`profile.intro` stays.** It is at the top of the page, and the notice is at the end of a form. The warning of R1-142 beside the category stays too (owner decision of 2026-12-28).                                                                                                                               |

## Limits

- The list of the applications is the candidate summary. After a submit it can be some seconds old.
- The Aadhaar number has no time of its own. A change of only this number also gives message 4.
- A change of only the mobile number or the e-mail address does not give message 4: the account row
  has 1 time for these values and for the password.

## Tasks

- [x] **Task 1:** texts in `en.json` and `bn.json`, `i18n-later.ts`, `i18n-r1-147.test.ts` (TC-30).
- [x] **Task 2:** `writeSection` with the time of the service (TC-23), `profileOf` with the time of the
      profile, `buildDraftView` and the parser with `profileChanged` (TC-20 to TC-22).
- [x] **Task 3:** `components/profile/applications.ts`, `ChangeNotice`, `SavedText`, the forms, the page
      of the profile and the 2 contact pages (TC-01 to TC-08).
- [x] **Task 4:** message 3 in `SubmittedScreen`, message 4 in `ApplyScreen` (TC-10, TC-11).
- [x] **Task 5:** the browser test (TC-40), the README, the roadmap, the item gate and the pull request.
