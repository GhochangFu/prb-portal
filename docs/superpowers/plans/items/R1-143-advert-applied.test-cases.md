# R1-143 An advertisement shows the application of the candidate: test cases

Roadmap item: R1-143. This file is written in ASD-STE100 Simplified Technical English.

Source: the message and the pictures of the owner of 2026-12-29.

| ID           | Level | Given                                                                     | Then                                                                                     |
| ------------ | ----- | ------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------- |
| TC-R1-143-01 | unit  | A submitted application, English and Bengali.                             | State, number and "View the application"; no start link, rule, fee or category.          |
| TC-R1-143-02 | unit  | A draft.                                                                  | "Draft – not submitted", the rules and "Continue the application".                       |
| TC-R1-143-03 | unit  | A held, a cancelled and an unknown state.                                 | The state text and a link to My applications.                                            |
| TC-R1-143-04 | unit  | An application in a different drive.                                      | The card does not change.                                                                |
| TC-R1-143-05 | unit  | A profile that is not complete, and a submitted application.              | No notice for the submitted drive.                                                       |
| TC-R1-143-06 | unit  | The 2 answers of the API.                                                 | The page joins them.                                                                     |
| TC-R1-143-07 | unit  | The request for the applications fails.                                   | The page opens with "Start application"; 1 log line with a code.                         |
| TC-R1-143-08 | unit  | The session ended.                                                        | The log-in page.                                                                         |
| TC-R1-143-09 | unit  | The page of 1 advertisement and a submitted application, open and closed. | State, number and link in the banner; no start link.                                     |
| TC-R1-143-10 | unit  | The page of 1 advertisement and a draft, or no application.               | "Continue the application", or "Start application".                                      |
| TC-R1-143-11 | unit  | A visitor with no session.                                                | No request for applications.                                                             |
| TC-R1-143-12 | e2e   | The 3 drives with a submitted, an unpaid and a draft application.         | The state and the link of each; no accessibility fault; no scroll to the side at 390 px. |
| TC-R1-143-13 | e2e   | The page of 1 advertisement with a submitted application.                 | The state and the link; no accessibility fault.                                          |
