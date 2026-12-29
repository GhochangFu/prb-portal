# R1-149: "Unreserved (UR)" in place of "General" in a new draft

**Goal:** a drive that staff start from an older drive never shows the word "General" for the
category. The owner decided on 2026-12-29 that each page says "Unreserved (UR)", as the profile does.

## Why the editor

The texts of the portal already say "Unreserved (UR)". The word "General" comes only from the drive
files of 2024. These files are recorded versions, and `drives-unchanged.test.ts` locks them, so they
stay as they are. The editor copies such a version, so the start of the draft is the correct place.

## What changes

1. `withUnreserved` (`packages/drive-config/src/draft/unreserved.ts`): the option `G` of the field
   `category` gets the new label, only where the label is exactly "General" or "সাধারণ". The words
   "General (UR)" and "সাধারণ (ইউ আর)" change in each text, because with "(UR)" they can only be the
   category. All other uses of the word stay.
2. `startTexts` uses it: a new drive and a next version of a drive.
3. `changedOutsideEditor` (the recorder does not trust the API) accepts a draft that is equal to the
   source, or equal to the source after exactly this replacement. A mix of the 2 is a difference, so
   a wrong label still stops the record. A draft from before this change can still be recorded.
4. The start page of a draft tells the staff about the replacement.

No migration, no new right, no change of a recorded version and no change of a rule: the code `G`
stays.

## Test cases

- TC-R1-149-01: the label and the help text of a new draft have the new words, and the loader accepts
  the text.
- TC-R1-149-02: "General Duty Constable" and the label of another option stay.
- TC-R1-149-03: the recorder accepts the new draft and a draft from before the change; it refuses
  another label, a mix, and a draft that brings the old word back.
- Changed: TC-R1-108-08, -10, -26 and -60 expect the new label.
