# R1-160: the rules of the recruitment in clear words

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

A person writes the rules. Each new version of a drive needs a check of them. No migration.

**Install:** first the portal, then the new guide. The portal before R1-160 refuses a guide with `rules`.

| ID           | Case                                     | Expected result                                   |
| ------------ | ---------------------------------------- | ------------------------------------------------- |
| TC-R1-160-01 | The guide page of a guide with rules     | The rules before the steps, with the language     |
| TC-R1-160-02 | No rules, or a guide for another version | No card of rules                                  |
| TC-R1-160-03 | The page of the advertisement            | The rules replace the list; old rules do not show |
| TC-R1-160-04 | The form of the rules                    | An empty group or another form is refused         |
