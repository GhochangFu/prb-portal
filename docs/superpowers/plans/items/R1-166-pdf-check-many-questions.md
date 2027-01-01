# R1-166: the page check of the PDF for a drive with many questions

This file is written in ASD-STE100 Simplified Technical English.

**Problem (2027-01-01).** The server refused the 2 constable drives of 2026 with
`legacy_layout_overflow`. The application PDF has 2 pages with letters of 7 points or more. The check
builds the largest application, and it counted parts that no application can have together:

1. 10 questions decide which documents are necessary. That is more than 1,000,000 combinations of
   answers. Above 20,000 combinations the check took all 18 documents together.
2. It counted each line, also the lines with the rule `omit` whose field does not show. For example,
   the service years and the sports event belong to different options of 1 list.
3. It always counted the fee lines. The PDF prints none when the fee is 0 (R1-151).

**Change.**

- Answers with the same result for each condition count 1 time. The constable drives then have 4,608
  combinations. The limit of 20,000 stays.
- `applicationPartsOf` gives each largest set of documents and lines together. An omitted line counts
  only when its field can show.
- The fee lines count only when a fee row of the drive is more than 0.
- The check puts each long line beside a short line. That order needs the largest height, so the
  result is also safe for an application that leaves out a line.

The limit of the page, the letters and the PDF itself do not change. Each drive that passed before
still passes.

**Test cases.**

- TC-R1-166-01 and -02 (`packages/drives/test/document-sets.unit.test.ts`): equal options, and the
  lines.
- TC-R1-166-03 (`packages/drives/test/legacy-pages.unit.test.ts`): the fee lines.
- TC-R1-156-01 (too many combinations): now with 16 lists, because 12 lists are no longer too many.
