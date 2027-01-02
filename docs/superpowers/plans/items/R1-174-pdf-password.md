# R1-174 A PDF with a password: implementation plan

This file is written in ASD-STE100 Simplified Technical English.

**Goal:** When a candidate uploads a PDF that needs a password to open, the portal refuses it at the confirm
step with a clear text. The candidate can upload another copy at once.

**Request:** project owner, 2027-01-02 (question 4 of R1-173, answer a). It must be merged and tested by about
8 January 2027. The first window opens on 10 January 2027. The owner decided: no separate EGM plan review.

**Spec:** design §12.1, §14, §16. No decision of the design changes.

**Test cases:** `R1-174-pdf-password.test-cases.md`.

## The rule

| PDF                                                                             | Answer                       |
| ------------------------------------------------------------------------------- | ---------------------------- |
| Not encrypted                                                                   | Accept                       |
| Encrypted, opens with the empty user password (limits only print, copy, change) | Accept                       |
| Encrypted, does not open with the empty user password                           | Refuse, `password_protected` |
| Encrypted with another handler (for example a certificate)                      | Refuse, `password_protected` |
| Encrypted, but the encryption dictionary is missing, damaged or unknown         | Refuse, `password_protected` |
| The official PDF of an advertisement (`noPassword: true`)                       | As before: `unreadable`      |

Why refuse a damaged or unknown dictionary: nobody can say that the file opens, and staff and the scan
probably cannot open it. A refusal now is better than a candidate who learns it after the close.
A PDF with no `/Encrypt` entry is never refused by this check, also when other parts of it are damaged.

## Decision 1: an own check, not `pdfjs-dist`

|                   | A: own check in `packages/files`                                      | B: `pdfjs-dist` 6.5.438                                                                |
| ----------------- | --------------------------------------------------------------------- | -------------------------------------------------------------------------------------- |
| Used today        | -                                                                     | Only in the browser of the candidate (`apps/portal`), and in its tests. Not in the API |
| Weight in the API | 1 file, about 400 lines, no package                                   | 38 MB installed; `pdf.mjs` 1.1 MB and `pdf.worker.mjs` 2.4 MB of code in the process   |
| What it reads     | The end of the file, 1 trailer, 1 dictionary. No page, font or stream | The whole structure. With a bad table it indexes all objects                           |
| Memory and time   | 1 text copy of the file (at most 2 MB). Each search has a fixed limit | No limit that we control. In Node.js it runs in the main thread: it can stop the API   |
| Security          | A small part that we can read in full. Only hash, AES and RC4         | A large parser for hostile input in the process that has the database login            |
| Risk              | An error of ours in a rare form of PDF                                | Small for the format                                                                   |

**Choice: A.** The API process never reads the inside of a file today, and this stays so. The risk of A is
reduced in 3 ways: a refusal needs an `/Encrypt` entry, the test PDFs come from another program (qpdf), and the
answers were compared with qpdf and with pdf.js on a large set of files (see "Checks" below).

## Decision 2: a new code, and no migration

`application_file.refusal_code` has the check `^[a-z_]{1,32}$` (drive migration 0008). It has no list of codes.
`password_protected` has 18 characters, so **no migration is necessary**. No other table, view or staff page has a
list of these codes. The other way, the present code `unreadable`, also needs no migration, but its text "We cannot
read this file" does not tell the candidate what to do. So the item uses the new code.

## Decision 3: where the check is

`checkStoredBytes` stays as it is: it is in the entry `./pure`, which the browser uses, and this entry has no
`node:` import. A new function `checkStoredFile` (not in `./pure`) runs `checkStoredBytes` and then, for a PDF that
passed, the password check. The 3 upload paths call `checkStoredFile`:

- the draft and the edit window through `checkObject` of `file-upload.ts`;
- the copy of an earlier document in `earlier-documents.service.ts`.

The official PDF also uses `checkObject`. Its limit `noPassword: true` keeps its present rule and code.

## How the check works (`packages/files/src/pdf-password.ts`)

1. Read the last `startxref` and the trailer there: a `trailer` dictionary or the dictionary of a
   cross-reference stream. It must have `/Root`.
2. If this fails, search the newest trailer with `/Root` from the end of the file (a PDF viewer does the same). If
   no trailer can be read, the PDF is refused only when `isEncryptedPdf` is true for the text from the last
   `trailer` (the whole file when it has none).
3. No `/Encrypt`, `null`, or a reference to a `null` object: the PDF opens.
4. Read the encryption dictionary: a direct dictionary, or an object with that number. When a later text looks
   like the object, each of the last 16 places is tested; the PDF opens when 1 of them opens.
5. `/Filter` must be `/Standard`, `/V` 1, 2, 4 or 5, `/R` 2 to 6.
6. Test the empty user password:
   - R 2 to 4: MD5 and RC4 (ISO 32000-1, 7.6.3, algorithms 2, 4, 5 and 6). RC4 is not in OpenSSL 3, so it has its
     own 15 lines. MD5 is only the format of the PDF here; it protects nothing in the portal.
   - R 5: SHA-256. R 6: the hash of ISO 32000-2, algorithm 2.B (SHA-256, 384, 512 and AES-128-CBC).

**Limits for a hostile PDF.** The size of a document is at most 2 MB (the database limits it). 1 dictionary: at
most 64 KB and 16 levels. The search: at most 64 places for each of the 2 forms of a trailer. The object search is 1
pass for all the references, with a regular expression whose repeats all have a maximum; at most 16 places of a
number are read. All the parses together read at most 256 K characters, so the limits cannot multiply (security
review: before this limit, a PDF of 300 KB needed 2.3 s; now it needs less than 0.2 s). "Use the earlier one" tests
the limit of the uploads of 1 hour before it reads and checks the file. The R 6 hash has at
most 288 rounds, because its end condition is always true then. No stream is decompressed.

**Not a security border.** A person can make a PDF that passes this check and does not open in a viewer. Then the
state is the same as today: staff do not get the file, because the scan of R1-173 does not give "clean".

## Texts

New keys at the end of `en.json` and `bn.json`:

| Key                               | English                                                               | Bengali                                                             |
| --------------------------------- | --------------------------------------------------------------------- | ------------------------------------------------------------------- |
| `upload.error.password_protected` | This PDF has a password. Upload a copy that opens without a password. | এই পিডিএফে পাসওয়ার্ড আছে। পাসওয়ার্ড ছাড়া খোলে এমন একটি কপি আপলোড করুন। |
| `upload.rules.noPassword`         | without a password                                                    | পাসওয়ার্ড ছাড়া                                                       |

The hint is in the "File rules" cell of the document table, after the limits: "PDF, 100 KB to 300 KB, without a password". This is the present
place of the file rules, and the chooser is already described by this cell (`aria-describedby`). It shows only in a
row that can upload and allows PDF. The edit window uses the same row.

"Use the earlier one" shows each 422 as "The earlier document is not available now". For `password_protected` it
shows the new text.

## The test PDFs

`packages/files/src/test-support/encrypted-pdf.ts` has 12 small PDFs (about 1 KB each) as base64 text. Each has 1
page with the invented text "Test page". qpdf 12.4.4 made them (through pikepdf 10.21.0, on the machine of the
developer; neither is a dependency): revisions 2, 3, 4, 5 and 6, each with a user password and with only an owner
password, and revision 6 with a cross-reference stream. The passwords are invented words and no test needs them. A
program that is not ours made the files, so an error in our reading of the format cannot hide in the tests. Comment
bytes before `%%EOF` give a file the size that a test needs. The damaged and hostile PDFs are made in the tests.

## Tasks

- [x] **Task 1: the check.** `test(red)` TC-01 to 11, then `pdf-password.ts`, `check-stored.ts`, the code in
      `check.ts`, the exports, and the 2 callers in the API.
- [x] **Task 2: the API paths.** Tests TC-20 to 23. They are in the red commit of task 1, because task 1 makes them green.
- [x] **Task 3: the portal.** `test(red)` TC-30 to 33 and 40, then the texts, the hint and the answer of "Use the
      earlier one".
- [x] **Task 4: the documents.** The `ROADMAP.md` row and this plan. A short README part. No setting, no migration and no new command.
- [ ] **Task 5: the gate.** All checks, code review, security review, pull request.

## Deployment

No migration and no setting. Update the portal first, then the API: an old portal page shows "The upload failed.
Try again." for the new code. Both orders are safe for the data.
