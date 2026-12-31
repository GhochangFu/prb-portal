# R1-157: the candidate sees each rule before the answer, and a page stops an answer that breaks a rule

This file is written in ASD-STE100 Simplified Technical English. Test cases:
[R1-157-rules-in-advance.test-cases.md](R1-157-rules-in-advance.test-cases.md).

**Problem (owner request, 2026-12-31).** The candidate must see each validation at the proper time.

1. "Save and continue" opened the next step also when an answer broke a rule on eligibility. Only the
   side card showed it. The submit refused the application after all uploads.
2. The limits of a number, an issue date and a certificate text showed only after an error.
3. The profile pages showed the limits of the names, the address and the education only after an error.

**Change.**

- `DraftRuleItem.fieldId` (`packages/application/src/view.ts`): for a rule with the outcome
  `does_not_meet`, the last visible answer of the form that the rule reads. A rule that reads only
  profile values has no `fieldId`.
- A form step: the answers are saved, and the page stays with the error at that field. The candidate
  goes on after a new answer.
- The upload step: a message at the top names each rule that an earlier step broke. "Save and continue"
  stops for each rule that is not met.
- Hints of the portal (`apps/portal/components/apply/hints.ts`): the range of a number, "not after
  today" for a date with `notFuture`, and the length of a certificate text.
- The profile: 1 text with the rules at the start of the names, the address and the education. The
  place of the last step has its length.

The personal form has 1 more line. It still fits the first screen (TC-R1-78-07), and its fixed height
(TC-R1-97-60) grows by 36 px in English and 38 px in Bengali.

The rules, the server checks and the submit do not change. The edit window has the hints and keeps its
own refusal.
