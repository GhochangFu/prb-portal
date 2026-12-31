# R1-160: the rules in clear words, the start with 1 press, and the preview

This file is written in ASD-STE100 Simplified Technical English.

**Request (owner, 2026-12-31).** The page "How to apply", the page of the advertisement and the PDF of the
guide must show the rules clearly: who can apply, where, and for example that 1 candidate can select only 1
horizontal category.

**Before.** The advertisement had the list "Other rules". The portal makes it from the rules of the drive
("If A is Yes, then B is C"), so it is difficult to read. The guide had only the steps.

**Change.**

- `guide.json` and the drive file of the guide script have the optional key `rules`: groups with a title and
  items. A guide with no rules stays correct.
- The page of the guide shows the rules before the steps.
- The page of the advertisement shows the same rules at the top. They replace "Other rules"; the dates, the
  posts, the choices, the age limits and the files stay.
- A guide for another version of the drive can have wrong rules. Then the 2 pages do not show them, and the
  advertisement shows its own list.

**Start with 1 press (owner, 2026-12-31).** "Start application" on the advertisement opened the page of the
start, which has a button with the same name. Now the press on the list or on the advertisement starts the
application and opens step 1 (`StartLink`). It is still a link to the page of the start: a refusal, a new
tab and a browser with no JavaScript open that page, which shows the cause. An open or a prefetch of a page
starts nothing (R1-14 L11). The guide has no picture of the page of the start any more.

**The preview (owner, 2026-12-31).** The number, date and authority of a certificate (R1-153) were 1 letter on
a line: `.rb-kv div` made their block a row in a narrow column. A document with details now has the full
width of the group. The button "Submit application" was below the long list of the answers. It is now in the
column of the confirmation, below the draft PDF (on a phone it stays the last thing).

A person writes the rules. Each new version of a drive needs a check of them. No migration.

**Install:** first the portal, then the new guide. The portal before R1-160 refuses a guide with `rules`.

| ID           | Case                                            | Expected result                                   |
| ------------ | ----------------------------------------------- | ------------------------------------------------- |
| TC-R1-160-01 | The guide page of a guide with rules            | The rules before the steps, with the language     |
| TC-R1-160-02 | No rules, or a guide for another version        | No card of rules                                  |
| TC-R1-160-03 | The page of the advertisement                   | The rules replace the list; old rules do not show |
| TC-R1-160-04 | The form of the rules                           | An empty group or another form is refused         |
| TC-R1-160-05 | 1 press on "Start application"                  | The application starts and step 1 opens           |
| TC-R1-160-06 | A double press                                  | 1 request                                         |
| TC-R1-160-07 | A refusal, a failure, no session                | The page of the start, or the log-in page         |
| TC-R1-160-08 | A new tab, or no JavaScript                     | The page of the start; no request                 |
| TC-R1-160-09 | "Back" to a page from the memory of the browser | The link works again                              |
| TC-R1-160-10 | The details of a certificate in the preview     | Full width, each caption above its value          |
| TC-R1-160-11 | The submit button of the preview                | 1 button, below the draft PDF                     |
