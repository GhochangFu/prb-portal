# R1-93 Category display (EWS) and the UR rule for an address in another state: item plan

Roadmap item: R1-93. Source: the owner decisions of 2026-12-21 on the candidate-screens document
of the EFR Rifleman 2027 drive (lead brief `briefs/2026-12-21-category-ews-and-other-state.md`).
Test cases: [R1-93-category-ews-other-state.test-cases.md](R1-93-category-ews-other-state.test-cases.md).

This file is written in ASD-STE100 Simplified Technical English. The lead session wrote the test
cases and this plan in 1 step (no separate test-designer and planner run; see the pull request).

## Owner decisions (2026-12-21)

1. **Single OBC.** The profile keeps the 5 categories UR, OBC, SC, ST, EWS. New drive files use the
   single OBC option `O`. No code change: the drive check still accepts the split form `A` + `B` of
   the old 2024 test drives.
2. **EWS shows as a category in the application form.** A profile category EWS maps to the drive
   values `ews = true` and category `G` (or `E` when the drive has it). The form showed `Category:
General` and a separate read-only line `Economically weaker section: Yes`. Now the form shows 1
   line `Category: EWS` and no EWS line, in step 1, in the preview list and in the preview
   checklist. The stored values do not change, so eligibility, fee, age bands, seat matrix and the
   PDF data do not change.
3. **Another state = UR only.** A permanent address whose state is not `IN-WB` gives the category
   UR. The server refuses another category, the address save sets UR in the same write, and the
   personal form shows the category as a read-only value.
4. **A community for 1 category only is not open to UR** (owner correction, relayed by the lead
   session 2026-12-21). A drive community that is true only for ST (for example) is not available
   to UR, from West Bengal or from another state. The form hides the options that the category
   does not allow. The EFR meaning: Rabha, Meche, Kachari and Garo are ST only; Koch/Rajbansi is SC
   only; Gorkha and Jalda are open to each category (Jalda: the Board still decides). The rules
   `community_st` and `community_sc` apply to each state.

## Tasks

### Task 1: the profile rule (`packages/profile/src/rules/state-category.ts`)

- `OTHER_STATE_CATEGORY = 'UR'`, `isOtherState(stateCode)`, `checkStateCategory(stateCode,
category)` (1 error `{ path: 'category', code: 'other_state_ur_only' }`), and
  `categoryAfterAddress(stateCode, category, community)`: `{ category: 'UR', community }` for
  another state and a category that is not UR (the community Rajbansi becomes null, because only SC
  permits it); else null.
- `checkPersonal(input, { permanentStateCode })`: the new error after the list check of the
  category. The new field code `other_state_ur_only`.
- Tests: TC-R1-93-10 to TC-R1-93-16.

### Task 2: the API (`apps/api/src/profile/profile.service.ts`, `packages/profile/src/profile`)

- The personal save checks the category against the stored permanent state after the read of the
  row (422 `profile_invalid`). The version check of the write makes sure that an address save
  between the read and the write gives 409.
- The address save: the change has an optional `personal` part `{ category, community }` from
  `categoryAfterAddress` and the stored row. `writeSection` writes the 2 columns in the same update.
  `sectionDiff` puts the 2 values in the old and the new value of the audit event
  `profile.address_update`. A first address save (no row) has no category, so no change.
- Tests: TC-R1-93-20 to TC-R1-93-23. The old drive-rule tests that need a profile with another
  state and a reserved category (TC-R1-13-12, TC-R1-13-13 and the P2 candidate of the draft tests)
  now save UR through the API and then write the old category into the row (a test seed, as a
  profile from before R1-93).

### Task 3: the application form display (`packages/application/src/profile-display.ts`, portal)

- `profileDisplayOf(view)`: `{ categoryEws, hidden }` from `view.profile.personal.category` and
  `view.fromProfile`.
- Portal: `profileValueText` and `profileFieldsShown` in `components/apply/display.ts`; used by
  `ProfileValue`, `SectionForm`, `PreviewGroups` and the checklist text. New text `apply.category.ews`
  (en `EWS`, bn `ইডব্লিউএস`).
- Tests: TC-R1-93-01 to TC-R1-93-05, TC-R1-93-30 to TC-R1-93-34, e2e TC-R1-93-40.

### Task 4: the profile pages (portal)

- `PersonalForm`: with a saved permanent address in another state, the category is a
  `ReadOnlyField` (value UR, hint `profile.hint.categoryOtherState`) and a hidden input `category =
UR`. The browser check passes the state to `checkPersonal`.
- `AddressForm`: the save goes to `?saved=addressCategoryUr` when the new state is another state
  and the stored category is not UR (`addressSavedAs`). New texts `profile.saved.addressCategoryUr`
  and `profile.error.category.other_state_ur_only` (en and bn).
- Tests: TC-R1-93-35, TC-R1-93-36, e2e TC-R1-93-41 to TC-R1-93-43.

### Task 5: options limited by the drive category (`packages/rules`, portal)

- The rules engine: a `pick_list` field can have `limitBy` (the id of another `pick_list`; in a
  drive: `category`). An option can have `allowedFor` (codes of the `limitBy` field). The engine
  source names no field ID (TC-R1-09-26), so the keys are generic. `parseRuleConfig` checks the
  form of the keys and the references. `evaluateForm` refuses a value that is not allowed
  (`option_not_allowed`, the value is not used). `isOptionAllowed(option, value)` is exported (also
  from `@prb/application/form`).
- The portal: `shownOptions` hides an option that the stored category value does not allow. New
  text `apply.error.option_not_allowed` (en and bn).
- A stored value that a new category does not allow (after a profile change): the value stays,
  the engine refuses it, the section is incomplete, the form shows the field with no answer and
  the error, and the candidate must select again before the submit. Owner question in the pull
  request.
- The `efr_test` fixture gets the field `efr_community` with the EFR meaning and the rules
  `community_st` and `community_sc` for each state (with an `is_set` guard). The local file
  `drives/efr_rifleman_2027/` is not in this item: the lead session changes it (v4) after the
  merge.
- README: the keys, the errors and the `is_set` guard.
- Tests: TC-R1-93-17 to TC-R1-93-19 (changed), TC-R1-93-50 to TC-R1-93-69.

## Not in this item

- The application PDF keeps the lines of the legacy form (`category_text`, `ews_text`). Owner
  question in the pull request.
- Existing profiles with another state and a reserved category are not changed by a migration. The
  next address save of such a candidate sets UR; a personal save is refused until the category is
  UR. Submitted applications keep their snapshot. Owner question in the pull request.
