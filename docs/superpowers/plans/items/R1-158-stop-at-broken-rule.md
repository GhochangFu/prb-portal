# R1-158: the page stops at an answer that breaks a rule

This file is written in ASD-STE100 Simplified Technical English.

**Problem (live test, 2026-12-31).** R1-157 adds `fieldId` to a rule that is not met, and the page
stops when `fieldId` is an answer of the page. On the test server the form steps did not stop. The
server sent `fieldId`, but `parseDraftView` (`packages/application/src/view-schema.ts`) did not have
the key in its schema, and the schema removes unknown keys. The tests of R1-157 did not read the view
through `parseDraftView`. The upload step does not use `fieldId` and was correct.

A second cause (found by TC-R1-158-02): the section with the broken answer is saved, and an address
with no `?section=` opens the first step that is not complete. The refresh after the save showed the
next step.

**Change.** The schema of a rule has `fieldId` as an optional key. When the page stops, its address
gets the section (`router.replace`) before the refresh.

**Test cases.** TC-R1-157-02 also checks the address.

- TC-R1-158-01 (`packages/application/test/rule-field.unit.test.ts`): the view of the server and the
  view that `parseDraftView` gives are equal, with `fieldId`.
- TC-R1-158-02 (`apps/portal/e2e/profile/drives/apply-form.spec.ts`): a start date before the
  first permitted day saves, the page stays with the error at the date, and a correct date goes on. The
  test uses the server, the database and the browser.

No rule, server check or text changes.
