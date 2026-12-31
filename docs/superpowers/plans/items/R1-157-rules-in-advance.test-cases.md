# R1-157 test cases

This file is written in ASD-STE100 Simplified Technical English. Item plan:
[R1-157-rules-in-advance.md](R1-157-rules-in-advance.md).

| ID           | Case                                                     | Expected result                                                |
| ------------ | -------------------------------------------------------- | -------------------------------------------------------------- |
| TC-R1-157-01 | A rule that is not met and reads an answer               | `fieldId` is the last visible answer that the rule reads       |
| TC-R1-157-01 | A rule that is met, or that reads only profile values    | No `fieldId`                                                   |
| TC-R1-157-02 | A save of an answer that breaks a rule                   | The page stays, with the error at the field                    |
| TC-R1-157-03 | A save of a step while a rule of another step is not met | The next step opens                                            |
| TC-R1-157-04 | The upload step with an issue date that breaks a rule    | The page stays, with the error at the date                     |
| TC-R1-157-05 | The upload step with a rule of an earlier step not met   | A message at the top, and "Save and continue" stops            |
| TC-R1-157-06 | A number, an issue date and a certificate text           | The limit shows before the answer, in the 2 languages          |
| TC-R1-157-07 | The names, the address and the education of the profile  | The rules show before the answers, in the 2 languages          |
| TC-R1-157-08 | The place of the last step                               | The length shows before the answer                             |
| TC-R1-157-09 | The new texts                                            | In en.json and bn.json, at the end, with the same placeholders |
