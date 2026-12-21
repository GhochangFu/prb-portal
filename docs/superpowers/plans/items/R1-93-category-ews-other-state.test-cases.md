# R1-93 Category display (EWS) and the UR rule for an address in another state: test cases

Roadmap item: R1-93. Plan: [R1-93-category-ews-other-state.md](R1-93-category-ews-other-state.md).
This file is written in ASD-STE100 Simplified Technical English. Levels: `unit` = Vitest with no
database; `integration` = the API with a real PostgreSQL; `e2e` = Playwright on the portal.

| ID          | Level       | Test case                                                                                                                               |
| ----------- | ----------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| TC-R1-93-01 | unit        | Profile EWS, `category` and `ews` from the profile: `categoryEws` true, `ews` hidden.                                                   |
| TC-R1-93-02 | unit        | Profile UR, SC, ST, OBC or no category: no change.                                                                                      |
| TC-R1-93-03 | unit        | Profile EWS with only 1 of the 2 fields from the profile: the `ews` line stays.                                                         |
| TC-R1-93-04 | unit        | The 2 field IDs are `PROFILE_FIELDS.category` and `.ews` of `@prb/eligibility`.                                                         |
| TC-R1-93-05 | unit        | The drive values of an EWS profile stay category `G` and `ews` true.                                                                    |
| TC-R1-93-10 | unit        | `isOtherState`: a state that is not `IN-WB` is another state; null is not.                                                              |
| TC-R1-93-11 | unit        | `checkPersonal` with another state refuses each category except UR (`other_state_ur_only`).                                             |
| TC-R1-93-12 | unit        | `checkPersonal` accepts each category for West Bengal, no address, or no option.                                                        |
| TC-R1-93-13 | unit        | A category that is not in the list keeps `value_not_allowed` (1 error only).                                                            |
| TC-R1-93-14 | unit        | `checkStateCategory` gives 1 error only for another state and not UR.                                                                   |
| TC-R1-93-15 | unit        | `categoryAfterAddress` sets UR for another state; it clears Rajbansi and keeps Gorkha and Garwali.                                      |
| TC-R1-93-16 | unit        | `categoryAfterAddress` gives null for UR, no category, or West Bengal.                                                                  |
| TC-R1-93-17 | unit        | Another state, UR, drive community Rabha (`efr_test`): the engine refuses Rabha (`option_not_allowed`); `domicile_ur` meets.            |
| TC-R1-93-18 | unit        | Another state, UR, drive community Gorkha or Jalda (open): no field error, no rule fails.                                               |
| TC-R1-93-19 | unit        | West Bengal, UR: the engine refuses each ST-only and SC-only community.                                                                 |
| TC-R1-93-20 | integration | A personal save with a reserved category and a stored address in another state: 422, no change; UR is accepted.                         |
| TC-R1-93-21 | integration | An address save in another state sets UR and clears Rajbansi in the same write; 1 audit event with the 2 values.                        |
| TC-R1-93-22 | integration | Another community stays; the same address again writes nothing.                                                                         |
| TC-R1-93-23 | integration | An address in West Bengal keeps the category; the audit event has no category.                                                          |
| TC-R1-93-30 | unit        | The texts `apply.category.ews` exist in English and Bengali.                                                                            |
| TC-R1-93-31 | unit        | Profile EWS: the category value shows EWS; the stored value stays G.                                                                    |
| TC-R1-93-32 | unit        | Profile EWS: `ews` is not a shown profile field.                                                                                        |
| TC-R1-93-33 | unit        | Profile UR: the category shows General and `ews` shows.                                                                                 |
| TC-R1-93-34 | unit        | The checklist box of the category says "My category is EWS".                                                                            |
| TC-R1-93-35 | unit        | The status text `addressCategoryUr`, the error text and the hint exist in English and Bengali.                                          |
| TC-R1-93-36 | unit        | `addressSavedAs` gives `addressCategoryUr` only for another state and a category that is not UR.                                        |
| TC-R1-93-37 | unit        | The strip of the apply pages says EWS for a profile category EWS; General for UR.                                                       |
| TC-R1-93-38 | unit        | The read-only answers (after the last date, the edit page) say EWS and have no EWS line.                                                |
| TC-R1-93-40 | e2e         | EWS candidate: step 1 and the preview show Category EWS and no EWS line; Bengali page shows ইডব্লিউএস.                                   |
| TC-R1-93-41 | e2e         | An address in another state sets UR; the personal form shows the category read-only and saves.                                          |
| TC-R1-93-42 | e2e         | A save of the same address in another state (category already UR) gives "Address saved.".                                               |
| TC-R1-93-43 | e2e         | The address form changes the state from West Bengal to another state: the status text says the category is UR.                          |
| TC-R1-93-50 | unit        | A file with `limitBy` and `allowedFor` parses and keeps the keys.                                                                       |
| TC-R1-93-51 | unit        | A wrong form of `allowedFor` (not a list, empty, not text, not a code) gives `invalid_value`.                                           |
| TC-R1-93-52 | unit        | A code of `allowedFor` that is not an option of the `limitBy` field gives `unknown_option`.                                             |
| TC-R1-93-53 | unit        | A code 2 times in `allowedFor` gives `duplicate`.                                                                                       |
| TC-R1-93-54 | unit        | A `limitBy` that names no field gives `unknown_field`.                                                                                  |
| TC-R1-93-55 | unit        | `limitBy` that names the field itself, a field that is not a pick-list or a bad id, or `allowedFor` with no `limitBy`: `invalid_value`. |
| TC-R1-93-56 | unit        | `isOptionAllowed`: an option with no `allowedFor` is open; else only a listed code; no value allows it.                                 |
| TC-R1-93-57 | unit        | The engine refuses a value that the `limitBy` value does not allow (`option_not_allowed`).                                              |
| TC-R1-93-58 | unit        | `limitBy` on a field that is not a pick-list gives `unknown_key`.                                                                       |
| TC-R1-93-60 | unit        | Portal form: a UR candidate (category G) sees Gorkha and Jalda only.                                                                    |
| TC-R1-93-61 | unit        | Portal form: an ST candidate sees the 4 ST communities plus Gorkha and Jalda.                                                           |
| TC-R1-93-62 | unit        | Portal form: an SC candidate sees Koch/Rajbansi plus Gorkha and Jalda.                                                                  |
| TC-R1-93-63 | unit        | Portal form: with no category value the form shows each option.                                                                         |
| TC-R1-93-64 | unit        | The error `option_not_allowed` has a text in English and Bengali with the label.                                                        |
| TC-R1-93-65 | unit        | West Bengal, ST, drive community Rabha: no error, `community_st` meets.                                                                 |
| TC-R1-93-66 | unit        | `community_st` and `community_sc` apply to each state, not only West Bengal.                                                            |
| TC-R1-93-67 | unit        | The section check refuses Rabha for a UR candidate from West Bengal and from another state.                                             |
| TC-R1-93-68 | unit        | The section check accepts Gorkha for UR and Rabha for ST.                                                                               |
| TC-R1-93-69 | unit        | A stored value that a new category does not allow: the engine refuses it and the section is incomplete.                                 |
