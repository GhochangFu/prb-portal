# Use the documents of an earlier application (R1-172)

This file is written in ASD-STE100 Simplified Technical English.

Status: approved by the project owner on 2027-01-02. Nothing is built.

## 1. Goal

Less work to apply. A candidate who submitted an application in one drive does not have to upload the
same certificates again, or type their details again, in the next drive.

**Not in this item:** a page "My documents", a central document library, the edit window after the
submit, and a change of an earlier application.

**This would be a failure:** a candidate submits a wrong or old certificate and did not see it, or a
candidate sees a document of another person.

## 2. Decisions of the owner (2027-01-02)

1. Build it now, with a switch for each drive that is off. The owner decides before 15 January 2027 if the
   constable drives use it.
2. The candidate decides for each document: "Use the earlier one" or "Upload a new one".
3. The photo and the signature are always new.
4. The No Objection Certificate is always new.
5. The EWS certificate and the renewed OBC certificate are offered only if their issue date is correct for
   the new drive.
6. Only a submitted application of the same account is a source. A cancelled one is not.
7. The new drive checks the file and the details again, and keeps its own copy.
8. The file is copied when the candidate presses the button (way A below).

## 3. Approaches

| Way                                | Good                                                                        | Cost                                                                                             | Result       |
| ---------------------------------- | --------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------ | ------------ |
| A. Copy on the press               | Small change, no drive migration, works for applications that already exist | Works only while the earlier drive is on the server                                              | **Selected** |
| B. Central document library        | Works after the archive of a drive; 1 page for all documents                | New tables and page, 1 more copy of personal documents, a rule of the Board for the storage time | Not now      |
| C. Only a link to the earlier file | No copy                                                                     | The new application loses its document when the files of the earlier drive are deleted           | Not suitable |

## 4. What the candidate sees

On the upload step, a document with an earlier file shows this, until the slot has a file:

```
Caste certificate
  You uploaded this document for application ER260000018.
  No. 1234 | 12-05-2026 | SDO Barasat
  [ View ]   [ Use the earlier one ]   [ Upload a new one ]
```

- "View" opens the earlier file in the same preview as a new file.
- "Use the earlier one" puts the file and its details in the draft. The row then looks the same as after an
  upload. The candidate can change the details or replace the file until the submit.
- The existing notes of the document stay visible, for example the Rajbanshi note of the caste certificate.
- If the earlier document is not available, the row looks as it does today. There is no error message.
- All new texts are in English and Bengali.

## 5. When a document is offered

All of these must be true:

1. The switch of the new drive is on, its window is open, and the draft is not submitted.
2. The new drive needs the document for the saved answers of the candidate.
3. The document is not the photo, the signature or a document of the "always new" list.
4. A submitted application of the same account in another drive, not cancelled, has a checked file for the
   document with the same ID, and that application needs the document.
5. The **reason** is the same in both applications: each answer in the condition `requiredIf` of the two
   drives has the same value (the detail fields do not count). Examples: the SC certificate is not offered
   to a person who now applies as OBC, and an NCC "B" certificate is not offered for NCC "C".
6. The type and the size of the file obey the limits of the new drive.
7. The details obey the rules of the new drive, for example the first issue date of an EWS certificate.

If more than one application has the document, the portal offers the one of the newest application.

## 6. How it works

**Read the offers.** When the upload step opens, the API reads the list of applications of the account from
the central summary, then the file records and the details from those drive databases. A drive that is not
ready or does not answer gives no offer. The upload step never waits for it longer than a short time limit.

**View.** The API signs a link of the same short duration as today, after it checks the rules of section 5.

**Use.** The browser sends the slot, the draft version and the application number that it showed. It sends no
file path and no account ID. Then the API:

1. finds the source again with the account of the session, and checks section 5 again. If the source is not
   the same as the one on the page, it answers 409 and the page shows the new state;
2. reads the earlier file and does the same checks as for an upload (type, size, content);
3. saves a copy under a new random path of the new drive;
4. in 1 transaction: locks the draft, records the file as checked, replaces an earlier file of the slot,
   saves the details in the draft, adds 1 to the draft version, and writes the audit event
   `application.file_added` with the source (drive code, upload ID).

The press counts in the limit of 60 uploads in 1 hour. The submit, the PDF and the edit window do not
change, because the copy is a normal file of the new drive.

**The switch.** Server setting `REUSE_DOCUMENTS_DRIVES`: the codes of the drives that offer earlier documents.
Empty is the default, so all drives are off. Setting `REUSE_DOCUMENTS_NEVER`: document IDs that are always
new, default `noc_certificate`. They are server settings and not a part of the drive version, so the switch
works at once in both directions, also for a draft that is already started.

**Database.** No migration. The API already has the necessary rights in each drive database and in the file
store.

## 7. Security

- The source comes only from the account of the session. A request cannot name an account, a path or an
  upload ID.
- No log line has a path, a link or a detail value (the log rule of R1-15).
- The API reads the earlier drive and never writes in it.

## 8. Tests

- Each rule of section 5: 1 case where it is true and 1 case where it is not.
- Another account: no offer, no view and no copy.
- A cancelled application, a draft, a file from the edit window that was not saved: no offer.
- 2 presses at the same time, a submit at the same time, a draft version that is old.
- The earlier drive or the file store does not answer: the upload step still works.
- A change in the new drive does not change the earlier application, and the reverse.
- The switch is off: the answer of the API and the page are the same as today.
- Browser test, English and Bengali, desktop and phone: use 1 document, change a detail, submit, read the PDF.
- On the test server: EFR to constable, and constable to constable, with invented candidates.

## 9. Decisions of the lead session, approved with this design

1. Rule 5 of section 5 (the same reason) is new. It was not in our discussion.
2. The newest application is found for each document, not for all documents together.
3. The switch is a server setting. A change needs a restart of the API of some seconds.
4. The "How to apply" pages and PDFs get this step only for a drive whose switch is on.
