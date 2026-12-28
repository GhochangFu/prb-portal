# R1-141 Points of the owner from the test server: test cases

Roadmap item: R1-141. This file is written in ASD-STE100 Simplified Technical English.

Source: the messages and pictures of the owner of 2026-12-28.

## Test cases

| ID           | Level     | Given                                                                      | When                                      | Then                                                                                                                |
| ------------ | --------- | -------------------------------------------------------------------------- | ----------------------------------------- | ------------------------------------------------------------------------------------------------------------------- |
| TC-R1-141-01 | unit, e2e | A profile.                                                                 | The personal form and the read view open. | No community field and no community row.                                                                            |
| TC-R1-141-02 | unit      | A stored `rajbansi` and the category `OBC`.                                | The candidate saves.                      | The body has `community: null`, and the save is not refused.                                                        |
| TC-R1-141-03 | unit      | An older snapshot with a community, and 1 without.                         | The preview opens.                        | Only the first has the row.                                                                                         |
| TC-R1-141-04 | unit, db  | A drive with a `pdf` block.                                                | The PDF is made.                          | Template version 6; no "Your Community"; the community line of the drive is there.                                  |
| TC-R1-141-05 | unit      | The education form.                                                        | It opens.                                 | Marks and grade have no "(optional)"; the text of P4 describes the 2 boxes; the roll number keeps "(optional)".     |
| TC-R1-141-06 | unit, e2e | A read-only value with a hint.                                             | The form opens.                           | The order is label, value, hint; the boxes of name and date of birth, and of state and district, have the same top. |
| TC-R1-141-07 | unit      | Labels of 40, 41, 95 and 96 characters; help texts of 65, 66, 130 and 131. | `fieldSpan` runs.                         | 1, 2, 2 and 3 columns.                                                                                              |
| TC-R1-141-08 | unit      | A service step as in the EFR drive.                                        | It opens.                                 | The choice has the full row in 1 line; years, months and days have 1 column each; the long question has 2.          |

The tests with older IDs that change: TC-R1-59-24, TC-R1-121-07, TC-R1-121-08, TC-R1-61-102,
TC-R1-61-116, TC-R1-88-17, TC-R1-88-19, TC-R1-88-39, TC-R1-97-59.
