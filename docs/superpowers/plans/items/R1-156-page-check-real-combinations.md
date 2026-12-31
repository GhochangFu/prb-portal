# R1-156: the page check of the PDF counts the documents that 1 application can need

This file is written in ASD-STE100 Simplified Technical English. Test cases:
[R1-156-page-check-real-combinations.test-cases.md](R1-156-page-check-real-combinations.test-cases.md).

**Problem.** The drive check of R1-153 (`checkLegacyPages`) puts all documents of the drive file into 1
application. EFR version 7 has 14 documents, and 4 of them are for 4 options of 1 list (the horizontal
category). No application needs more than 11, but the check refused the version with
`legacy_layout_overflow`.

**Change.** `documentSetsOf` (`packages/drives/src/document-sets.ts`) makes each largest set of
documents that 1 application can need. `checkLegacyPages` measures each set. The letter sizes, the page
measure, the template and the PDF do not change.

- The lists and the yes/no fields of the conditions take each value, and no value.
- A condition on another field (a date, a number, a text, an area) counts as possible.
- The rules on eligibility are not used. So a set can be too large, never too small.
- More than 20,000 combinations: all documents count together, as before.

**Tests.** TC-R1-156-01 (the sets), TC-R1-156-02 (the drive check: 18 documents with 1 choice are good;
18 documents that are needed together are refused). The tests of R1-153 do not change.
