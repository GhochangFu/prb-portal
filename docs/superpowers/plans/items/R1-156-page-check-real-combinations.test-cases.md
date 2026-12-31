# R1-156 test cases

This file is written in ASD-STE100 Simplified Technical English. Item plan:
[R1-156-page-check-real-combinations.md](R1-156-page-check-real-combinations.md).

| ID           | Case                                            | Expected result                                            |
| ------------ | ----------------------------------------------- | ---------------------------------------------------------- |
| TC-R1-156-01 | Documents for 2 options of 1 list               | They are never in 1 set                                    |
| TC-R1-156-01 | A condition on a date                           | The document counts as possible                            |
| TC-R1-156-01 | `any`, `not` and a field with no value          | The set has each document that the rule engine can require |
| TC-R1-156-01 | More than 20,000 combinations                   | 1 set with all documents, as before                        |
| TC-R1-156-02 | 18 documents, 6 of them for 6 options of 1 list | The drive check accepts the drive                          |
| TC-R1-156-02 | 18 documents, 6 of them needed together         | `legacy_layout_overflow` at `pdf`                          |
