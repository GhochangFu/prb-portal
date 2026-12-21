# R1-93 Category display (EWS) and the UR rule for an address in another state: test cases

Roadmap item: R1-93. Plan: [R1-93-category-ews-other-state.md](R1-93-category-ews-other-state.md).
This file is written in ASD-STE100 Simplified Technical English. Levels: `unit` = Vitest with no
database; `integration` = the API with a real PostgreSQL; `e2e` = Playwright on the portal.

| ID          | Level       | Test case                                                                                                                             |
| ----------- | ----------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| TC-R1-93-01 | unit        | Profile EWS, `category` and `ews` from the profile: `categoryEws` true, `ews` hidden.                                                 |
| TC-R1-93-02 | unit        | Profile UR, SC, ST, OBC or no category: no change.                                                                                    |
| TC-R1-93-03 | unit        | Profile EWS with only 1 of the 2 fields from the profile: the `ews` line stays.                                                       |
| TC-R1-93-04 | unit        | The 2 field IDs are `PROFILE_FIELDS.category` and `.ews` of `@prb/eligibility`.                                                       |
| TC-R1-93-05 | unit        | The drive values of an EWS profile stay category `G` and `ews` true.                                                                  |
| TC-R1-93-10 | unit        | `isOtherState`: a state that is not `IN-WB` is another state; null is not.                                                            |
| TC-R1-93-11 | unit        | `checkPersonal` with another state refuses each category except UR (`other_state_ur_only`).                                           |
| TC-R1-93-12 | unit        | `checkPersonal` accepts each category for West Bengal, no address, or no option.                                                      |
| TC-R1-93-13 | unit        | A category that is not in the list keeps `value_not_allowed` (1 error only).                                                          |
| TC-R1-93-14 | unit        | `checkStateCategory` gives 1 error only for another state and not UR.                                                                 |
| TC-R1-93-15 | unit        | `categoryAfterAddress` sets UR for another state; it clears Rajbansi and keeps Gorkha and Garwali.                                    |
| TC-R1-93-16 | unit        | `categoryAfterAddress` gives null for UR, no category, or West Bengal.                                                                |
| TC-R1-93-17 | unit        | Another state, UR, drive community Rabha (EFR rules on the `efr_test` fixture): `domicile_ur` meets, no community rule fails (guard). |
| TC-R1-93-18 | unit        | Another state, UR: each of the 7 EFR drive communities passes the community rules (guard).                                            |
| TC-R1-93-19 | unit        | West Bengal, UR, drive community Rabha: `community_st` fails (guard).                                                                 |
| TC-R1-93-20 | integration | A personal save with a reserved category and a stored address in another state: 422, no change; UR is accepted.                       |
| TC-R1-93-21 | integration | An address save in another state sets UR and clears Rajbansi in the same write; 1 audit event with the 2 values.                      |
| TC-R1-93-22 | integration | Another community stays; the same address again writes nothing.                                                                       |
| TC-R1-93-23 | integration | An address in West Bengal keeps the category; the audit event has no category.                                                        |
| TC-R1-93-30 | unit        | The texts `apply.category.ews` exist in English and Bengali.                                                                          |
| TC-R1-93-31 | unit        | Profile EWS: the category value shows EWS; the stored value stays G.                                                                  |
| TC-R1-93-32 | unit        | Profile EWS: `ews` is not a shown profile field.                                                                                      |
| TC-R1-93-33 | unit        | Profile UR: the category shows General and `ews` shows.                                                                               |
| TC-R1-93-34 | unit        | The checklist box of the category says "My category is EWS".                                                                          |
| TC-R1-93-35 | unit        | The status text `addressCategoryUr`, the error text and the hint exist in English and Bengali.                                        |
| TC-R1-93-36 | unit        | `addressSavedAs` gives `addressCategoryUr` only for another state and a category that is not UR.                                      |
| TC-R1-93-37 | unit        | The strip of the apply pages says EWS for a profile category EWS; General for UR.                                                     |
| TC-R1-93-38 | unit        | The read-only answers (after the last date, the edit page) say EWS and have no EWS line.                                              |
| TC-R1-93-40 | e2e         | EWS candidate: step 1 and the preview show Category EWS and no EWS line; Bengali page shows ইডব্লিউএস.                                 |
| TC-R1-93-41 | e2e         | An address in another state sets UR; the personal form shows the category read-only and saves.                                        |
| TC-R1-93-42 | e2e         | A save of the same address in another state (category already UR) gives "Address saved.".                                             |
| TC-R1-93-43 | e2e         | The address form changes the state from West Bengal to another state: the status text says the category is UR.                        |
