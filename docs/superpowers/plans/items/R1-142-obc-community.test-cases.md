# R1-142 The OBC community and the community beside the category: test cases

Roadmap item: R1-142. This file is written in ASD-STE100 Simplified Technical English.

| ID                 | Level     | Given                                                                       | When                                                                        | Then                                                                                          |
| ------------------ | --------- | --------------------------------------------------------------------------- | --------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------- |
| TC-R1-142-01 to 05 | unit      | The rules and the pending sections with OBC and other categories.           | The rules run.                                                              | OBC needs 1 of the 66 codes; another category refuses a value; an old OBC profile is pending. |
| TC-R1-142-10, 11   | unit, e2e | The personal form.                                                          | The category changes to and from OBC.                                       | The required list with 66 names shows only for OBC; the body has the value only for OBC.      |
| TC-R1-142-12, 13   | unit      | Submitted applications, none, or a list that did not load.                  | The candidate selects another category.                                     | The warning with the applications; no warning; the text only.                                 |
| TC-R1-142-14       | unit      | An application with OBC, also after a change to General in the edit window. | The category line shows.                                                    | `OBC (Kurmi)`; no brackets after the change.                                                  |
| TC-R1-142-15 to 17 | unit      | A drive with a community limited by the category, and a drive with none.    | The form and the read views open.                                           | The category and the community are first, side by side; the other drive does not change.      |
| TC-R1-142-20 to 22 | unit      | The EFR test drive.                                                         | The PDF is made.                                                            | Version 7 with 1 row Category and Community; the community prints 1 time.                     |
| TC-R1-142-30       | unit      | The text files.                                                             | The test reads them.                                                        | The 8 new keys are in English and Bengali.                                                    |
| TC-R1-142-31, 32   | unit      | A select and a choice group with `hintBelow`.                               | They show.                                                                  | The hint is under the control and still describes it.                                         |
| TC-R1-142-40       | api       | A stored OBC profile.                                                       | Saves with no value, a wrong value, a value with SC, a good value, then SC. | 3 refusals with no change; the value is stored and audited; SC clears it.                     |
| TC-R1-142-41       | db        | A row with OBC.                                                             | SQL writes a text that is no code, or a value with SC.                      | The check refuses it (`23514`).                                                               |

The tests with older IDs that change: TC-R1-12-24, TC-R1-12-30, TC-R1-12-64, TC-R1-12-65,
TC-R1-14-12, TC-R1-61-31, TC-R1-76-17, TC-R1-78-07, TC-R1-78-14, TC-R1-78-21, TC-R1-78-37,
TC-R1-78-46, TC-R1-88-15, TC-R1-88-17, TC-R1-94-06, TC-R1-97-59. The test worlds give the community `kurmi` to a
candidate with the category OBC.
