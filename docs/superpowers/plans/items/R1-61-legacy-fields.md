# R1-61 Legacy fields: implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The profile gets the legacy fields (marital status, husband's name, religion, community, marks or grade, name hint, state confirmation) with rule D5. The 3 drives of 2024 get a `v2` file with the legacy fields, the help texts and the full legacy preview checklist. The preview shows the group "From your profile" and declaration (d) takes its wording from the answer of the form.

**Architecture:** The rules of the new profile fields are pure functions of `@prb/profile/rules`; the browser and the server call the same functions. The central migration `0024` adds 5 nullable columns to `candidate_profile`. The profile view gets a second indicator, `pendingSections`; the start rule (`completeSections`, `REQUIRED_SECTIONS`) does not change, and the final submit refuses with `409 profile_incomplete` when `pendingSections` is not empty. The drive fields are data in new files `drives/<code>/v2.*`; the `v1` files do not change. The existing key `previewChecklist` accepts 7 profile pseudo IDs; `@prb/application` makes the boxes, the digest and the declaration set from them.

**Tech Stack:** TypeScript, NestJS (`apps/api`), Next.js and React (`apps/portal`), Kysely, PostgreSQL, Zod, Vitest (integration tests with the test containers of `@prb/testing`), Playwright with axe, pino.

**Spec:** `docs/superpowers/specs/2026-12-12-candidate-ui-revamp-design.md` (here "revamp") §5 D5, §9.2, §9.3, §9.4, §9.4.1, §10; `docs/superpowers/specs/2026-12-05-prb-portal-design.md` (here "design") §6.2, §6.3, §8.1, §8.4, §14, §16; the test cases `docs/superpowers/plans/items/R1-61-legacy-fields.test-cases.md` (122 cases; its table "Answers" holds fixed decisions); the R1-16 plan `docs/superpowers/plans/items/R1-16-preview-submit.md` (OQ2, OQ8, OQ11 are closed with this item).

---

## Global Constraints

The Global Constraints of `docs/superpowers/plans/2026-12-05-release-1-build-plan.md` apply. These lines are the ones that this item can break:

- A module never reads the tables of another module. Only `@prb/profile` reads and writes `candidate_profile`.
- Rules are data, not code. A drive file has no SQL text and no procedure name. No file of `apps/api/src/application`, `apps/portal/components/apply` or `packages/application/src` names a drive code or a field ID of a drive file (TC-R1-14-54). A field ID that the code must know is a constant of `@prb/eligibility` (`STANDARD_FIELDS`, `PROFILE_FIELDS`).
- No dynamic SQL from user input. All queries use parameters.
- Each endpoint checks the login and the permission on the server.
- No secret in code, configuration files, tables, logs or test fixtures.
- Every data change writes to the audit log, in the same transaction.
- Error responses show no technical detail and no value of the request.
- Test data is synthetic. No connection to a legacy database.

Rules of this item:

- **Owner log rule: no log line, no span attribute and no span event holds a value of the profile.** A log line has only the keys of the R1-12 and R1-16 log rules (`accountId`, `section`, `result`, `requestId`, a code). Religion and community are plain in `audit_event` and `audit_change`, and nowhere else.
- **The `v1` drive files stay byte-for-byte unchanged.** No task opens a file `drives/**/v1*.json`, `drives/kp_si_2023/*` or `drives/open-points.json` for writing. The hash test of Task 6 is the guard.
- **No change to the configuration format.** No new key in a drive file. The key `previewChecklist` gets more permitted values (lead decision 2).
- **TDD (`docs/process/delivery.md` §2 step 4).** In each task: the failing tests first, a run that shows the failure, a commit `test(red): ...`, then the code, a run that passes, a second commit. The name of each test starts with its test-case ID (`TC-R1-61-NN ...`). A test of a planner decision that has no test case starts with `R1-61 P<n>`.
- **Bengali texts.** The names of the religion, community, MSP area and MSP discipline options have a `bn` value equal to the `en` value until the translation review. Each other new text gets a normal Bengali translation from the builder (it must have letters of U+0980 to U+09FF). The Bengali texts go into `packages/ui/i18n/bn.json` (portal texts) and into the `bn` keys of the `v2` drive files (field labels, help texts). The PR body lists each new Bengali text for the translation review.
- **Low-resource PC.** Run only the command that the step gives (1 file of 1 package). Do not run `pnpm test` at the root before Task 15. Run the integration and e2e commands one at a time.
- Follow the existing names, error shapes and file layout: `400 bad_request`, `422 profile_invalid` with `fields`, `409 profile_changed`, `409 profile_incomplete` with `missingSections`, `422 draft_invalid`, `422 checklist_not_ticked` with `items`.

## Review Focus

No Review Focus line of the build plan names R1-61. 2 lines apply to the new columns and texts, and tests of this plan pin them:

- Line 3 (a change with direct SQL is audited): TC-R1-61-52 (5) in Task 2 (`direct update is audited` for the new columns).
- Line 4 (Bengali names and spelling variants): TC-R1-61-10 in Task 1, TC-R1-61-41 in Task 4, TC-R1-61-111 in Task 13.

## Lead decisions

- **L1.** The `wbp_si_2024` rule "departmental Yes gives government employment Yes and the organisation `KP`" is not in R1-61. The candidate answers `govt_employed` and `govt_organisation`. This is a known gap (see "Known gaps"). No task.
- **L2.** The key `previewChecklist` accepts the pseudo IDs `father_name`, `mother_name`, `perm_district`, `perm_police_station`, `perm_post_office`, `perm_pin_code`, `community`, with the existing `name` and `post`. No new configuration key.

## Decisions of the planner

- **P1. Names.** All proposed names of the test-case file are accepted with no change: the body and view keys, the 5 columns, `marks` and `grade`, `confirmPermanentStateCode`, `pendingSections`, the codes `marks_out_of_range` and `too_many_decimals`, the 6 `v2` field IDs, the text keys, the sets `constable2024_v2` and `si2024_v2`.
- **P2. Central migration `0024_profile_legacy_fields.sql`.** On `main` and on each remote branch the central files were `0001` to `0013`, `0017_summary_draft` and `0019_candidate_link_reason`; the file was first `0020`. Note 2026-12-16: `main` got `0023_drive_config_withdraw` (R1-55/R1-56), so the file is now `0024`, which sorts after each central file of `main`.
- **P3. Husband's name.** `checkName` gets a second parameter `max` (default: the current `NAME_MAX`). The husband's name uses `45`. When the marital status is `unmarried`, a husband's name that is not `null` gives `not_allowed`. For each other marital status (also a value that is not valid) the name rule runs on a name that is not `null`.
- **P4. Marks.** The range check runs first (`marks_out_of_range`), then the decimals check (`too_many_decimals`: `Number(marks.toFixed(2)) !== marks`). A value that is not finite gives `marks_out_of_range`.
- **P5. Education difference.** `sectionDiff` compares the education items in the 6-key form (a missing `marks` or `grade` key is `null`). The `oldValue` of the audit event holds the old items in the 6-key form.
- **P6. State confirmation.** `confirmPermanentStateCode` is a top-level key of the address body, next to `permanent`. The rule runs only when `permanent.stateCode` has no error. Its error comes directly after the errors of `permanent`. The value of `checkAddress` has no confirmation key; nothing is stored.
- **P7. Pending sections.** `personal` is pending when it is in `completeSections` and `maritalStatus` is `null`. `education` is pending when it is in `completeSections` and 1 or more items have `marks` `null` and `grade` `null`. The order is `personal`, `education`. In the view, `pendingSections` comes directly after `completeSections`.
- **P8. Database checks.** The migration adds CHECK constraints (TC-R1-61-52). They accept each old row (all 5 columns null).
- **P9. Submit check of D5.** In `application-submit.service.ts` the check comes directly after `newDraftFactsOf(profile.input)` and before the checklist digest. `ProfileInput` gets the required key `pendingSections`. The profile snapshot keeps its form (the view without `aadhaar`, `completeSections` and `pendingSections`); `personal` and the education items have the new keys. The zod form `SNAPSHOT` reads a stored snapshot without the new keys as `null`.
- **P10. Checklist boxes.** `ChecklistItem.kind` gets the value `'profile'` (`fieldId` `null`). The box `community` shows only when the community of the profile is not `null`. The other 6 profile boxes always show. A field box (`nco_registration_no`) shows only when the field is visible (existing rule).
- **P11. Digest.** `checklistDigestOf` gets the profile values from a new key `profile` of its input. The value of `perm_district` is the master code of the district, or the free-text name when there is no code; the same for the police station.
- **P12. `DraftView.profile`.** The draft view gets the key `profile`: the profile snapshot without `profileVersion` (a structural type in `packages/application/src/view-types.ts`; no import of `@prb/profile`). It comes from the same snapshot as `applicant`. The preview group "From your profile" and the texts of the profile boxes read it.
- **P13. Declaration (d).** No new configuration key. `declarationOf` gives the set `si2024_v2` or `constable2024_v2` when the form has the field `STANDARD_FIELDS.criminalCase` (new constant, value `criminal_case`); item `d` of these sets has `choiceField` = that constant. The portal shows `declaration.<set>.d.yes` for the answer `true` and `.d.no` for `false`. With no answer it shows `declaration.<set>.d.none` (the "I have / have not" text). The stored declaration record does not change. So the `v2` files differ from `v1` by no declaration key (TC-R1-61-66: "the `choiceField` source" is the field `criminal_case`).
- **P14. Order of the new drive fields.** `msp_area` and `msp_discipline` come directly after `msp_to` (TC-R1-61-113). `nco_registration_no` comes directly after `nco`. `govt_employed`, `govt_organisation`, `criminal_case` come directly after `ews`, in this order.
- **P15. `v2` candidate files.** The acceptance support of `@prb/drives` gets a version parameter. The `v2` set is the `v1` set with the new required values, plus new candidates with the ID prefix `LF-` for the errors of TC-R1-61-72 to -74. `kp_si_2023` has no `v2` file.
- **P16. Flat view.** No product code calls `refreshFlatViews` today (only tests). TC-R1-61-83 calls it in the test, as the operator step, with the new keys. The README names this step.
- **P17. Conditional profile fields in the browser.** `PersonalForm` keeps the selected marital status and religion in React state (`onValueChange` of `SelectField`). A hidden field is not mounted. A pure function makes the body, so a unit test can check it. `SelectField` options get an optional key `lang`; the religion and community options of the Bengali page have `lang="en"`.
- **P18. Marks input.** The marks input is a text input with `inputMode="decimal"`. Empty text gives `null`. A text that is not `/^\d{1,3}(\.\d+)?$/` shows the `marks_out_of_range` text and sends no request.
- **P19. Profile count.** The count text uses the sections of `completeSections` that are not in `pendingSections`. `profile.canApply` shows when all 5 sections are in `completeSections` (no change).
- **P20. Existing test data.** The shared test values of the R1-12 bodies get the new keys: `PERS1` gets `maritalStatus: 'unmarried'` and `null` for the 4 optional keys; each `ADDR*` body gets `confirmPermanentStateCode` equal to its `permanent.stateCode`; each item of `EDU1` gets `marks: 60, grade: null`. Then each existing profile has no pending section, and the existing submit tests keep their results. The row `OLD` is written with SQL (the R1-12 columns only).
- **P21. Field-ID guard.** The repository test TC-R1-14-54 reads the field IDs of the `v1` files. It also reads the `v2` files after this item (test `R1-61 P21`).

- **P22. Box of the exempted category (owner answer 2026-12-16).** `STANDARD_FIELDS` gets the constant `exemptedCategory` (value `nco`). A checklist entry with this ID gives a box of the new kind `'exempted'` (`fieldId` = the constant), shown only when the field is visible. Its text is the key `preview.check.exempted` (`I belong to the exempted category: {value}`), not the "My {label} is {value}" form. A `v1` draft has no such box (the default list does not have the entry). **msp (ruling 2026-12-17).** The entry `msp` (the existing constant `STANDARD_FIELDS.mspClaim`, value `msp`) gives a box of the new kind `'sportsPerson'` (`fieldId` = the constant), shown only when the field is visible. Its text is the key `preview.check.sportsPerson` (en `I am a Meritorious Sports Person: {value}`, bn `আমি একজন কৃতী ক্রীড়াবিদ (মেরিটোরিয়াস স্পোর্টস পার্সন): {value}`). The digest holds the value of the field, as for `'exempted'`. The configuration format does not change.

## Owner and lead answers of 2026-12-16 (after the first version of this plan)

- In `v2` of `kp_cons_2024` and `wbp_cons_2024` the field `nco` gets the legacy label `Do you belong to the exempted category?` and a help text (registration with the labour department, Govt. of W.B.). `nco_registration_no` has the label `Registration and NCO no. issued by the labour department, Govt. of W.B.`. This is the 1 exception of TC-R1-61-66.

## Owner answers of 2026-12-17 (PR #101)

- **D5, 1 refusal.** When the start rule of the profile refuses at the final submit and the profile also has pending sections, the submit gives 1 answer `409 profile_incomplete`. Its `missingSections` holds the missing sections of the start rule and the `pendingSections`, in the order of the profile sections (`personal`, `address`, `education`, `languages`), each section 1 time. Before, the candidate got the pending sections only at a second submit. The start of a draft does not change (it does not use `pendingSections`). Test case TC-R1-61-133.
- **OQ1, label of `msp`.** MSP is the Meritorious Sports Person quota, not military service. In `v2` of `kp_cons_2024` and `wbp_cons_2024` the field `msp` gets the label en `Are you a Meritorious Sports Person?` (no legacy text for the question exists in the repository) and bn `আপনি কি একজন কৃতী ক্রীড়াবিদ (মেরিটোরিয়াস স্পোর্টস পার্সন)?`. Each other key of `msp` is equal to `v1`. The `v1` files do not change. This is the second exception of TC-R1-61-66.
- No operator command for `refreshFlatViews` in R1-61 (known limit, below).
- P13 (the constant `criminal_case`), P9 (no `pendingSections` in the snapshot) and the Bengali rule of the Global Constraints are accepted.

## Known gaps (no task)

- **`wbp_si_2024` departmental rule (L1).** The legacy form sets 23a to Yes and the organisation to `KP` for a departmental employee. The rule engine has no conditional or derived value. `S2` does not have the rule. Task 15 adds a roadmap row for it (proposal: "Rule engine: derived value of a field; `wbp_si_2024` departmental employee").
- **Flat view refresh (P16), known limit (lead call 2026-12-16).** No command refreshes `v_application` after a publish, and R1-61 adds none. TC-R1-61-83 runs the step in the test. Task 15 names the step in the README and adds a note to the roadmap row R1-33 (operations). No new roadmap item.

## Changes to the test-case file (made on 2026-12-16 and 2026-12-17)

- TC-R1-61-66: "the `choiceField` source" is the field `criminal_case` (P13). The `label` and the `help` of `nco` in `K2` and `W2` are the 1 exception of "each `v1` field is equal".
- TC-R1-61-68: the new label of `nco_registration_no`; the label and the help of `nco`.
- TC-R1-61-114: the new label texts.
- TC-R1-61-118: with no answer the legacy text shows (`declaration.<set>.d.none`).
- TC-R1-61-125: the box text `I belong to the exempted category: Yes` (P22).
- TC-R1-61-79 (2026-12-16): the record writes 1 `audit_change` row on `drive_config_test_set` in the same audited transaction, not an event `drive_config.test_set_recorded`. The product writes that event only in the backfill.
- TC-R1-61-71 (2026-12-16): the gender `help.en` says "the Board will cancel your candidature" (not "can cancel") and the `help.bn` ends "বাতিল করবে।": the legacy note is firm (design §13 call 5).
- TC-R1-61-133 (2026-12-17, owner answer on PR #101): new. A profile with the address section missing and the marital status null gets 1 submit answer `409 profile_incomplete` with `missingSections` `['personal', 'address']`.
- TC-R1-61-66 (2026-12-17, owner answer OQ1): the exception also has the `label` of `msp` in `K2` and `W2` (`Are you a Meritorious Sports Person?`).
- TC-R1-61-66 and TC-R1-61-125 (2026-12-17, controller ruling on PR #101): the exception also has the `label` of `msp_from` and `msp_to` in `K2` and `W2` (en `MSP period from` / `MSP period to`, bn `এমএসপি সময়কাল শুরু` / `এমএসপি সময়কাল শেষ`). The box `msp` has exactly the text `I am a Meritorious Sports Person: Yes` (P22), not the "My {label} is {value}" form.
- TC-R1-61-66 (2026-12-17, owner answer after PR #101): the labels of `msp_from` and `msp_to` have the meaning of the legacy form item 14c ("Represented in game / event ... From Date / To Date"): en `Represented in the game or event: from date` / `Represented in the game or event: to date`, bn `খেলা বা ইভেন্টে প্রতিনিধিত্ব: শুরুর তারিখ` / `খেলা বা ইভেন্টে প্রতিনিধিত্ব: শেষের তারিখ`. They replace `MSP period from` / `MSP period to`.

## File structure

| Area                                    | Files                                                                                                                                                                                                                           |
| --------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `packages/profile/src/rules/`           | Modify `codes.ts`, `name.ts`, `personal.ts`, `education.ts`, `address.ts`, `forms.ts`, `index.ts`                                                                                                                               |
| `packages/profile/src/profile/`         | Modify `view.ts`, `changes.ts`, `store.ts`; create `pending.ts`                                                                                                                                                                 |
| `packages/db/migrations/central/`       | Create `0024_profile_legacy_fields.sql`                                                                                                                                                                                         |
| `packages/ui/`                          | Modify `i18n/en.json`, `i18n/bn.json`, `src/form/SelectField.tsx`, `test/support/i18n-later.ts`; create `test/i18n-r1-61.test.ts`                                                                                               |
| `apps/api/src/profile/`                 | Modify `profile.service.ts` (the `emptyRow`, `changedRow` helpers and the 3 save functions)                                                                                                                                     |
| `packages/drives/`                      | Modify `src/preview.ts`, `src/index.ts`, `test/acceptance/*`, `browser/report-suite.ts`                                                                                                                                         |
| `drives/`                               | Create `v2.json`, `v2.candidates.json`, `v2.report.json` in `kp_cons_2024`, `wbp_cons_2024`, `wbp_si_2024` (9 files)                                                                                                            |
| `packages/eligibility/src/`             | Modify `standard-fields.ts`, `item.ts`                                                                                                                                                                                          |
| `packages/application/src/`             | Modify `checklist.ts`, `checklist-digest.ts`, `declaration.ts`, `view-types.ts`, `view-schema.ts`, `view.ts`, `index.ts` and the `form` entry                                                                                   |
| `apps/api/src/`                         | Modify `drives/profile-input.ts`, `application/application-submit.service.ts`, `application/application-draft.service.ts`, `application/snapshot.ts`                                                                            |
| `apps/portal/components/profile/`       | Modify `PersonalForm.tsx`, `AddressForm.tsx`, `AddressFields.tsx`, `EducationForm.tsx`, `ProfileScreen.tsx`, `ProfileSummary.tsx`, `SectionRead.tsx`, `messages.ts`; create `personalBody.ts`, `marks.ts`, `PendingNotices.tsx` |
| `apps/portal/components/apply/preview/` | Modify `PreviewGroups.tsx`, `checklistText.ts`, `declarationText.ts`; create `ProfileGroup.tsx`                                                                                                                                 |
| Tests                                   | New files that each task names; changed existing tests in Tasks 2, 4, 6, 7, 8                                                                                                                                                   |

## Commands

```bash
# 1 test file of 1 package
pnpm --filter @prb/profile exec vitest run test/<file>
pnpm --filter @prb/db exec vitest run test/<file>
pnpm --filter @prb/ui exec vitest run test/<file>
pnpm --filter @prb/drives exec vitest run test/<file>
pnpm --filter @prb/drive-config exec vitest run test/<file>
pnpm --filter @prb/eligibility exec vitest run test/<file>
pnpm --filter @prb/application exec vitest run test/<file>
pnpm --filter @prb/repo-tests exec vitest run src/<file>
pnpm --filter api exec vitest run test/<file>
pnpm --filter portal exec vitest run test/<file>

# A package that another package imports is built before the test of the importer
pnpm turbo run build --filter=<name>

# e2e of the portal (project "profile"). Build first.
pnpm turbo run build --filter=portal
cd apps/portal && npx playwright test --project=profile e2e/profile/<spec>

# Static checks of the changed packages
pnpm --filter <name> lint && pnpm --filter <name> typecheck && pnpm format:check
```

On the owner PC the folders `drives/test_cons_2026` and `drives/test_docs_2026` are local and not in git. They make the tests that list `drives/` fail in that folder. The lead builds in a separate git worktree of this repository (a clean checkout with no untracked test drives), so these tests run locally in the worktree.

## Task order

```
Task 1 (profile rules) ─> Task 2 (migration, view, store) ─> Task 4 (profile API) ──────────┐
Task 3 (texts) ──────────────────────────────────────────> Task 10 (portal profile) ─> Task 13 (e2e profile)
Task 5 (pseudo IDs) ─> Task 6 (v2 files) ─> Task 7 (model) ─> Task 8 (API: D5, preview) ─> Task 9 (API: v2 versions, logs)
                         │                    └─> Task 11 (portal preview) ──────────────> Task 14 (e2e apply)
                         └─> Task 12 (e2e browser reports)                                  Task 15 (coverage, docs)
```

**Independent tasks (they can run at the same time): Tasks 1, 3 and 5.** They have no shared file. After them: Task 2 (needs 1); Task 6 (needs 5); Task 4 (needs 1, 2); Task 7 (needs 2, 5, 6); Task 10 (needs 1, 2, 3); Task 8 (needs 4, 7); Task 11 (needs 3, 7); Task 9 (needs 6, 8). The line Tasks 1-2-4 and the line Tasks 5-6-7 can run at the same time. Tasks 10 and 11 change different folders and can run at the same time. The e2e tasks (12, 13, 14) are last; run them one at a time.

---

### Task 1: `@prb/profile/rules`: lists and rules of the new fields

**Owns:** TC-R1-61-01 (list), -02 (list), -06 to -25, -27 to -30. **Depends on:** nothing. **Parallel with:** Tasks 3, 5.

**Files:**

- Modify: `packages/profile/src/rules/codes.ts`, `name.ts`, `personal.ts`, `education.ts`, `address.ts`, `forms.ts`, `index.ts`
- Test: create `packages/profile/test/legacy-personal.unit.test.ts`, `legacy-education.unit.test.ts`, `legacy-address.unit.test.ts`; modify `packages/profile/test/rules.unit.test.ts` (the existing inputs get the new keys, P20)

**Interfaces:**

```ts
// codes.ts
export const RELIGIONS = [
  'hinduism',
  'islam',
  'christianity',
  'sikhism',
  'jainism',
  'buddhism',
  'jewish',
  'other',
] as const;
export const COMMUNITIES = ['rajbansi', 'garwali', 'gorkha'] as const;
export const MARITAL_STATUSES = ['unmarried', 'married'] as const;
export type Religion = (typeof RELIGIONS)[number];
export type Community = (typeof COMMUNITIES)[number];
export type MaritalStatus = (typeof MARITAL_STATUSES)[number];
/** The category that permits the community `rajbansi`. */
export const RAJBANSI_CATEGORY = 'SC';
// FieldCode gets: 'confirm_mismatch' | 'community_category' | 'marks_out_of_range' | 'too_many_decimals'
// ('not_allowed' is added if the union does not have it).
// LIMITS gets: husbandName: 45, religionOther: 30, grade: 10, marksMin: 0, marksMax: 100, marksDecimals: 2

// name.ts
export function checkName(input: string, max: number = NAME_MAX): RuleResult<string>;

// personal.ts
export interface PersonalInput {
  fatherName: string;
  motherName: string;
  gender: string;
  category: string;
  maritalStatus: string | null;
  husbandName: string | null;
  religion: string | null;
  religionOther: string | null;
  community: string | null;
}
export interface PersonalValues {
  fatherName: string;
  motherName: string;
  gender: Gender;
  category: Category;
  maritalStatus: MaritalStatus;
  husbandName: string | null;
  religion: Religion | null;
  religionOther: string | null;
  community: Community | null;
}
export function checkPersonal(input: PersonalInput): RuleResult<PersonalValues>;

// education.ts
export interface EducationItem {
  level: string;
  board: string;
  year: number;
  rollNumber: string | null;
  marks: number | null;
  grade: string | null;
}

// address.ts: the input gets the key confirmPermanentStateCode: string | null. The value type does not change.

// forms.ts: parsePersonalForm needs the 5 new keys (string or null); each item of parseEducationForm
// needs marks (number or null) and grade (string or null); parseAddressForm needs
// confirmPermanentStateCode (a text that matches STATE_CODE_PATTERN, or null).
```

Rules of `checkPersonal`, after the 4 existing checks, in this order (1 error for each path at most):

| Path            | Rule                                                                                                                                                                                                                                                               |
| --------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `maritalStatus` | `null` or `''`: `required`. Not in `MARITAL_STATUSES`: `value_not_allowed`.                                                                                                                                                                                        |
| `husbandName`   | `null`: value `null`. Marital status `unmarried` and a text: `not_allowed`. Else: empty after trim: `required`; else `checkName(text, 45)` (its codes; the value is the name in the stored form, upper case, NFC).                                                 |
| `religion`      | `null`: value `null`. Not in `RELIGIONS` (also `''`): `value_not_allowed`.                                                                                                                                                                                         |
| `religionOther` | Religion `other`: `null` or empty after trim: `required`; else `checkText(text, 30)` (`too_long`, `invalid_character`; the value is trimmed, NFC). Each other religion (also `null` or a value that is not valid): a value that is not `null` gives `not_allowed`. |
| `community`     | `null`: value `null`. Not in `COMMUNITIES` (also `''`): `value_not_allowed`. `rajbansi`, the category is a valid category and it is not `SC`: `community_category`.                                                                                                |

- [ ] **Step 1: Write the failing tests for the personal rules** in `legacy-personal.unit.test.ts`. Define `PIN` exactly as the test-case file gives it and `pin(changes)`. Each `it` has the name of its test case and the exact assertions of the test-case file:
  - `TC-R1-61-01 the religion codes`: `RELIGIONS` `toEqual` the 8 codes in order; no code matches `/\d/`. (The English names are in Task 3.)
  - `TC-R1-61-02 the community and marital status codes`: `COMMUNITIES` `toEqual(['rajbansi','garwali','gorkha'])`; `MARITAL_STATUSES` `toEqual(['unmarried','married'])`.
  - `TC-R1-61-06`: `pin({ maritalStatus: 'married', husbandName: ' rahul das ', religion: 'hinduism' })` gives `ok: true` and the value `toEqual` the 9-key object of the test case.
  - `TC-R1-61-07`: `''` and `null` each give `fields` `toEqual([{ path: 'maritalStatus', code: 'required' }])`.
  - `TC-R1-61-08`: `it.each` of the 6 bad values gives exactly `value_not_allowed`; `unmarried` and `married` give `ok: true`.
  - `TC-R1-61-09`: (a) `not_allowed`; (b) `ok: true` with `husbandName: null`; (c) `required`.
  - `TC-R1-61-10`: the 8 inputs with the results of the test case. Assert the value of the NFD input with `.normalize('NFC')`; assert `SK. RAHAMAN` and `SHAIKH RAHMAN`.
  - `TC-R1-61-11`: `null` and the 8 codes ok; the 5 other values give exactly `[{ path: 'religion', code: 'value_not_allowed' }]`.
  - `TC-R1-61-12`: the 8 inputs (`Sarna`, `X30`, `B30`, `X31`, `null`, `' '`, a text with U+202E, `' Sarna Dharma '`) with the results of the test case.
  - `TC-R1-61-13`: (a), (b) `not_allowed` at `religionOther`; (c) ok.
  - `TC-R1-61-14`: the 16 inputs give `ok: true` with the same `community`.
  - `TC-R1-61-15`: the 4 categories give exactly `[{ path: 'community', code: 'community_category' }]`.
  - `TC-R1-61-16`: category `''` gives exactly `[{ path: 'category', code: 'required' }]`; `sc` gives exactly `[{ path: 'category', code: 'value_not_allowed' }]`.
  - `TC-R1-61-17`: the 5 values give exactly `value_not_allowed` at `community`.
  - `TC-R1-61-18`: the paths `toEqual` the 9 paths in order.
  - `TC-R1-61-19`: `parsePersonalForm` (a) to (d) `toEqual({ ok: false })`; (e) `ok: true`.
- [ ] **Step 2: Write the failing tests for the education rules** in `legacy-education.unit.test.ts` with the helper `I(m, g)` of the test-case file and the year `2026`: `TC-R1-61-20` (3 inputs; `Object.keys` of each value item is the 6 keys), `TC-R1-61-21` (`it.each` of the 13 values with the exact error or ok), `TC-R1-61-22` (8 values), `TC-R1-61-23` ((a), (b) with exactly 2 errors, (c) level `other`), `TC-R1-61-24`, `TC-R1-61-25` (`parseEducationForm`).
- [ ] **Step 3: Write the failing tests for the address rules** in `legacy-address.unit.test.ts` with `ADDRC(c)`: `TC-R1-61-27` (the value has exactly the keys `permanent`, `communicationSameAsPermanent`, `communication`), `TC-R1-61-28`, `TC-R1-61-29`, `TC-R1-61-30` (`parseAddressForm`).
- [ ] **Step 4: Run and see the failure.** Run: `pnpm --filter @prb/profile exec vitest run test/legacy-personal.unit.test.ts test/legacy-education.unit.test.ts test/legacy-address.unit.test.ts`. Expected: FAIL (`RELIGIONS` is not exported; the new keys have no rule).
- [ ] **Step 5: Commit.** `git commit -m "test(red): TC-R1-61-01, -02, -06 to -25, -27 to -30 rules of the legacy profile fields"`
- [ ] **Step 6: Write the code** of the Interfaces block and the rule table. Marks: P4. Grade: `null` stays `null`; a text goes through `checkText(text, LIMITS.grade)`; empty after trim gives `required` at `items.<n>.grade`. When `marks` and `grade` are both `null`: `required` at `items.<n>.marks`. The errors of an item come after its `rollNumber` errors: `marks`, then `grade`. Confirmation: P6. Add the exports to `rules/index.ts`.
- [ ] **Step 7: Change `test/rules.unit.test.ts`** so that its inputs have the new keys (P20). No expected result of an R1-12 test changes its meaning.
- [ ] **Step 8: Run and see the pass.** Run: `pnpm --filter @prb/profile exec vitest run test/legacy-personal.unit.test.ts test/legacy-education.unit.test.ts test/legacy-address.unit.test.ts test/rules.unit.test.ts`. Expected: PASS.
- [ ] **Step 9: Commit.** `git commit -m "feat(profile): rules of marital status, husband's name, religion, community, marks or grade, state confirmation"`

---

### Task 2: Central migration `0024`, the view with `pendingSections`, the store and the difference

**Owns:** TC-R1-61-26, -31, -32, -33, -35, -52. **Depends on:** Task 1.

**Files:**

- Create: `packages/db/migrations/central/0024_profile_legacy_fields.sql`, `packages/profile/src/profile/pending.ts`
- Modify: `packages/profile/src/profile/view.ts`, `changes.ts`, `store.ts`, `packages/profile/src/index.ts`
- Test: create `packages/db/test/profile-legacy-fields.test.ts`, `packages/profile/test/legacy-view.unit.test.ts`; modify `packages/profile/test/profile-view.unit.test.ts`, `profile-changes.unit.test.ts`, `profile-store.test.ts` (new keys)
- Modify (the list of central migration names gets `'0024_profile_legacy_fields'` after `'0019_candidate_link_reason'`): `packages/audit/test/anchor-migration.test.ts`; `packages/db/test/audit-default-rights.test.ts`, `audit-redaction.test.ts`, `candidate-account.test.ts`, `delete-guard-runner.test.ts`, `duplicate-check.test.ts`, `notification-log.test.ts`, `staff-account.test.ts`, `summary-migrate.test.ts`; `packages/repo-tests/src/duplicate-queue-docs.test.ts`, `profile-migration.test.ts`; `packages/summary/test/rebuild.test.ts`; `packages/test-world/src/support.test.ts`. Find each list with `grep -rln "0019_candidate_link_reason" packages apps --include=*.ts`. A test that counts the applied files (`central: applied 1`) keeps its count only if it runs the files before a named file; read each test before the change.

**Interfaces:**

```sql
-- 0024_profile_legacy_fields.sql (the style of 0008_candidate_profile.sql)
alter table candidate_profile
  add column marital_status text,
  add column husband_name text,
  add column religion text,
  add column religion_other text,
  add column community text,
  add constraint candidate_profile_marital_status_check
    check (marital_status is null or marital_status in ('unmarried', 'married')),
  add constraint candidate_profile_husband_name_check
    check (husband_name is null
           or (marital_status = 'married' and char_length(husband_name) between 1 and 45)),
  add constraint candidate_profile_religion_check
    check (religion is null or religion in
           ('hinduism','islam','christianity','sikhism','jainism','buddhism','jewish','other')),
  add constraint candidate_profile_religion_other_check
    check ((religion_other is null and religion is distinct from 'other')
           or (religion = 'other' and char_length(religion_other) between 1 and 30)),
  add constraint candidate_profile_community_check
    check (community is null
           or (community in ('garwali', 'gorkha'))
           or (community = 'rajbansi' and category = 'SC'));
-- 0008 gives column-level rights. Give the same rights for the 5 new columns:
-- each grant of 0008 that has a column list (insert, update for prb_app; select for prb_app and
-- prb_read) gets a grant with the 5 columns. Read 0008 and copy its grant forms.
```

```ts
// pending.ts
/** The sections that are complete for the start rule but miss a value that the final submit needs (D5). */
export function pendingSectionsOf(input: {
  completeSections: readonly string[];
  maritalStatus: string | null;
  education: readonly { marks: number | null; grade: string | null }[];
}): ('personal' | 'education')[];

// view.ts: ProfileView.personal gets, after `category`: maritalStatus, husbandName, religion,
// religionOther, community (each string | null). Each education item gets, after `rollNumber`:
// marks: number | null, grade: string | null (a missing key of the jsonb item is null).
// ProfileView gets, after `completeSections`: pendingSections: ('personal' | 'education')[].

// store.ts: ProfileRow and DbProfileRow get the 5 columns; readProfileRow reads them; writeSection
// writes them in the personal insert and update (parameters only).
// changes.ts: the personal key list gets the 5 keys; the education items are compared in the 6-key form (P5).
```

- [ ] **Step 1: Write the failing migration test** `packages/db/test/profile-legacy-fields.test.ts` (the world and helpers of `packages/db/test/candidate-profile.test.ts`):
  - `TC-R1-61-35 the migration keeps the old rows`: migrate with the files before `0024` (the helper that `duplicate-check.test.ts` uses for `filesBefore`); insert the row `OLD` (version 5); run `migrate`; assert the 5 columns exist with `is_nullable = 'YES'`; the row has `null` in each; `version`, `updated_at`, `education` and each other column are equal to the values before; a second `migrate` applies 0 files; `audit_trigger_problems()` gives 0 rows; then, as the migration login, `update candidate_profile set religion = 'islam'` gives 1 `audit_change` row whose `old_value` and `new_value` hold the key `religion`.
  - `TC-R1-61-52 database checks and direct SQL audit`: with `FULL` values and category `OBC`: the 4 updates of the test case each reject with the PostgreSQL code `23514` and the row is equal to the row before; update (5) succeeds and gives 1 `audit_change` row `UPDATE` with `db_user` = the login, the old and new values of `marital_status` and `husband_name`; the chain check gives `ok`. (Review Focus line 3: `direct update is audited`.)
  - `R1-61 P2 the application login has the rights of the new columns`: as `prb_app`, an `update` of each new column succeeds; as `prb_read`, a `select` of each new column succeeds.
- [ ] **Step 2: Write the failing view tests** `packages/profile/test/legacy-view.unit.test.ts` with the rows `OLD` and `FULL` of the test-case file:
  - `TC-R1-61-26`: `buildProfileView(OLD)` items have `marks: null, grade: null`; `sectionDiff` with `marks: 70` on item 0 gives `{ oldValue: { education: [the 2 old items in the 6-key form] }, newValue: { education: [the new items] } }`; the stored values in another key order give `null`.
  - `TC-R1-61-31`: the 5 new keys of `personal` are `null`; `completeSections` `toEqual(['personal','contact','address','education','languages'])`; `pendingSections` `toEqual(['personal','education'])`.
  - `TC-R1-61-32`: (a) `[]`; (b) `['personal']`; (c) `['education']`; (d) `[]`; (e) `personal` is in neither list.
  - `TC-R1-61-33`: `[]`.
- [ ] **Step 3: Run and see the failure.** Run: `pnpm --filter @prb/db exec vitest run test/profile-legacy-fields.test.ts` and `pnpm --filter @prb/profile exec vitest run test/legacy-view.unit.test.ts`. Expected: FAIL (no file `0024`; no key `pendingSections`).
- [ ] **Step 4: Commit.** `git commit -m "test(red): TC-R1-61-26, -31 to -33, -35, -52 migration 0024, pending sections"`
- [ ] **Step 5: Write the migration, `pending.ts`, and the changes of `view.ts`, `store.ts`, `changes.ts`.** Add `'0024_profile_legacy_fields'` to each list of the Files block. Change the 3 existing profile tests for the new keys.
- [ ] **Step 6: Run and see the pass.** Run the 2 commands of Step 3, then `pnpm --filter @prb/profile exec vitest run test/profile-view.unit.test.ts test/profile-changes.unit.test.ts test/profile-store.test.ts`, then `pnpm --filter @prb/repo-tests exec vitest run src/profile-migration.test.ts`. Run each other changed list test one file at a time. Expected: PASS.
- [ ] **Step 7: Commit.** `git commit -m "feat(profile): central migration 0024, new columns, pendingSections"`

---

### Task 3: The texts in `packages/ui/i18n`

**Owns:** TC-R1-61-01 (names), -02 (names), -03. It also supplies the keys of TC-R1-61-84, -85, -88, -89, -105, -125. **Depends on:** nothing. **Parallel with:** Tasks 1, 5.

**Files:**

- Modify: `packages/ui/i18n/en.json`, `packages/ui/i18n/bn.json`, `packages/ui/test/support/i18n-later.ts` (new list `R1_61_KEYS`), each earlier test `packages/ui/test/i18n-r1-*.test.ts` that filters the keys of later items (add `R1_61_KEYS` to its filter)
- Test: create `packages/ui/test/i18n-r1-61.test.ts`

**New keys** (en text; a `bn` text is a Bengali translation unless the row says "bn = en"):

| Key                                                                                                                             | en                                                                                                                                                                                                                                               |
| ------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `profile.religion.<code>` (8)                                                                                                   | `Hinduism`, `Islam`, `Christianity`, `Sikhism`, `Jainism`, `Buddhism`, `Jewish`, `Others` (bn = en)                                                                                                                                              |
| `profile.community.<code>` (3)                                                                                                  | `Rajbansi`, `Garwali`, `Gorkha` (bn = en)                                                                                                                                                                                                        |
| `profile.maritalStatus.unmarried`, `.married`                                                                                   | `Unmarried`, `Married`                                                                                                                                                                                                                           |
| `profile.field.maritalStatus`, `.husbandName`, `.religion`, `.religionOther`, `.community`, `.confirmState`, `.marks`, `.grade` | `Marital status`, `Husband's name in full`, `Religion`, `Religion (other)`, `Community`, `Confirm state of permanent residence`, `Percentage of marks`, `Grade`                                                                                  |
| `profile.select.maritalStatus`, `.religion`, `.community`                                                                       | `Select marital status`, `Select religion`, `Select community`                                                                                                                                                                                   |
| `profile.hint.name`                                                                                                             | `As in your Madhyamik certificate`                                                                                                                                                                                                               |
| `profile.help.mobile`, `profile.help.email`                                                                                     | `For SMS alerts`, `For e-mail alerts`                                                                                                                                                                                                            |
| `profile.pending.personal`                                                                                                      | `Add your marital status. You can start and fill applications now, but you cannot submit an application until you add it.`                                                                                                                       |
| `profile.pending.education`                                                                                                     | `Add the percentage of marks or the grade for each qualification. You cannot submit an application until you add them.`                                                                                                                          |
| `profile.pending.link`                                                                                                          | `Edit {section}`                                                                                                                                                                                                                                 |
| `profile.read.religionOther`                                                                                                    | `{religion} ({text})`                                                                                                                                                                                                                            |
| `profile.read.marks`                                                                                                            | `{marks}%`                                                                                                                                                                                                                                       |
| `profile.error.maritalStatus.required`, `.value_not_allowed`                                                                    | `Select your marital status` (both)                                                                                                                                                                                                              |
| `profile.error.husbandName.required`, `.too_long`, `.name_invalid`, `.name_mixed_script`, `.not_allowed`                        | The texts of the same codes of `profile.error.fatherName.*`, with "husband's name" and the limit 45. `not_allowed`: `Enter the husband's name only when the marital status is Married`                                                           |
| `profile.error.religion.value_not_allowed`                                                                                      | `Select a religion from the list`                                                                                                                                                                                                                |
| `profile.error.religionOther.required`, `.too_long`, `.invalid_character`, `.not_allowed`                                       | `Enter your religion`, `Your religion must be 30 characters or fewer`, `Your religion has a character that is not permitted`, `Enter this text only when the religion is Others`                                                                 |
| `profile.error.community.value_not_allowed`, `.community_category`                                                              | `Select a community from the list`; `Rajbansi is allowed only with the category Scheduled Caste (SC). Clear the community, or select SC.`                                                                                                        |
| `profile.error.confirmPermanentStateCode.required`, `.confirm_mismatch`                                                         | `Select the same state as your state of permanent residence` (both)                                                                                                                                                                              |
| `profile.error.marks.required`, `.marks_out_of_range`, `.too_many_decimals`                                                     | `Enter the percentage of marks or the grade`; `Enter the percentage of marks from 0 to 100`; `Enter the percentage of marks with 2 decimals or fewer`                                                                                            |
| `profile.error.grade.required`, `.too_long`, `.invalid_character`                                                               | `Enter the grade`, `The grade must be 10 characters or fewer`, `The grade has a character that is not permitted`                                                                                                                                 |
| `preview.group.profile`                                                                                                         | `From your profile`                                                                                                                                                                                                                              |
| `preview.profile.<name>`                                                                                                        | The labels of the group "From your profile" that have no `profile.field.*` key today (builder: reuse an existing key when it has the same text)                                                                                                  |
| `preview.check.profile.fatherName`, `.motherName`, `.district`, `.policeStation`, `.postOffice`, `.pinCode`, `.community`       | `My father's name is {value}`, `My mother's name is {value}`, `My permanent district is {value}`, `My permanent police station is {value}`, `My permanent post office is {value}`, `My permanent PIN code is {value}`, `My community is {value}` |
| `preview.check.exempted`                                                                                                        | `I belong to the exempted category: {value}` (P22)                                                                                                                                                                                               |
| `preview.check.sportsPerson`                                                                                                    | `I am a Meritorious Sports Person: {value}` (P22, 2026-12-17)                                                                                                                                                                                    |
| `declaration.constable2024_v2.a`, `.b`, `.c`, `.e`; `declaration.si2024_v2.a`, `.b`, `.c`, `.e`, `.f`                           | The same text as the item of `constable2024` / `si2024` (en and bn copied exactly)                                                                                                                                                               |
| `declaration.<set>_v2.d.yes`                                                                                                    | The text of item `d` with `I have been subjected to`                                                                                                                                                                                             |
| `declaration.<set>_v2.d.no`                                                                                                     | The text of item `d` with `I have not been subjected to`                                                                                                                                                                                         |
| `declaration.<set>_v2.d.none`                                                                                                   | For `constable2024_v2`: the exact text of `declaration.constable2024.d`. For `si2024_v2`: the text of `declaration.si2024.d` with `I have / have not been subjected to`                                                                          |

- [ ] **Step 1: Write the failing test** `packages/ui/test/i18n-r1-61.test.ts`:
  - `TC-R1-61-01 the English names of the religions`: the 8 `profile.religion.<code>` values `toEqual` the 8 names in order; no name matches `/\d/`.
  - `TC-R1-61-02 the English names of the communities and the marital statuses`.
  - `TC-R1-61-03 the Bengali names of the option lists`: for the 11 option keys `bn[key] === en[key]`; each key of `R1_61_KEYS` is in both files; the `bn` values of `profile.field.maritalStatus`, `profile.maritalStatus.unmarried`, `.married` match `/[ঀ-৿]/`.
  - `R1-61 the other new texts have a Bengali translation`: each key of `R1_61_KEYS` that is not an option name has a `bn` value that matches `/[ঀ-৿]/`.
  - `R1-61 P13 the texts of the declaration sets`: for each `_v2` set, the items other than `d` have en and bn texts equal to the texts of the old set; `.d.yes` and `.d.no` do not hold `have / have not`; `.d.yes` holds `I have been`; `.d.no` holds `I have not been`. If the R1-16 test pins the set texts with a SHA-256, add the pins of the 2 new sets in the same way (compute them; do not write a hash by hand).
- [ ] **Step 2: Run and see the failure.** Run: `pnpm --filter @prb/ui exec vitest run test/i18n-r1-61.test.ts`. Expected: FAIL (the keys are not in the files).
- [ ] **Step 3: Commit.** `git commit -m "test(red): TC-R1-61-01 to -03 texts of the legacy fields"`
- [ ] **Step 4: Add the keys** to `en.json` and `bn.json` (next to the profile keys, the preview keys and the declaration keys), `R1_61_KEYS` to `i18n-later.ts`, and the filter to the earlier i18n tests. No existing value changes (the earlier tests pin the hashes of the old entries).
- [ ] **Step 5: Run and see the pass.** Run: `pnpm --filter @prb/ui exec vitest run test/i18n-r1-61.test.ts`, then each changed earlier i18n test file. Expected: PASS.
- [ ] **Step 6: Commit.** `git commit -m "feat(ui): texts of the legacy profile fields, the profile boxes and the v2 declaration sets"`

---

### Task 4: Profile API and the existing tests

**Owns:** TC-R1-61-36 to -51. **Depends on:** Tasks 1, 2.

**Files:**

- Modify: `apps/api/src/profile/profile.service.ts`; the shared test values `apps/api/test/profile-world.ts` (`PERS1`, `ADDR1`, `ADDR3`, `EDU1`; P20) and each API test helper that sends an R1-12 body (find them with `grep -rln "fatherName\|rollNumber\|communicationSameAsPermanent" apps/api/test apps/api/src packages --include=*.ts`)
- Test: create `apps/api/test/legacy-fields-world.ts`, `profile-legacy-read.test.ts`, `profile-legacy-personal.test.ts`, `profile-legacy-address.test.ts`, `profile-legacy-education.test.ts`, `profile-legacy-access.test.ts`; modify `profile-read.test.ts`, `profile-keys.test.ts`, `profile-first-save.test.ts`, `profile-personal.test.ts` (the exact view JSON gets the new keys)

**Interfaces:**

```ts
// legacy-fields-world.ts (test support). It uses the world of profile-world.ts.
/** Writes the row OLD of the test-case file with SQL: only the R1-12 columns, version 5. */
export function seedOld(world: ProfileWorld, accountId: string): Promise<void>;
/** Writes FULL: OLD plus the new values, with the changes of `changes`. */
export function seedFull(
  world: ProfileWorld,
  accountId: string,
  changes?: Partial<FullValues>,
): Promise<void>;
export const PIN: PersonalBody; // the 9 keys of the test-case file
export function PP(
  world: ProfileWorld,
  version: number,
  changes?: Partial<PersonalBody>,
): Promise<Response>;
export function ADDRC(code: string | null): AddressBody; // ADDR1 plus confirmPermanentStateCode
export const X30: string, X31: string, N45: string, N46: string;

// profile.service.ts: no new function. savePersonal, saveAddress and saveEducation take the new
// keys from the parsed body, call the changed rules, and write through writeSection. The log line
// profile_updated keeps exactly the keys accountId, section, result, requestId.
```

- [ ] **Step 1: Write the failing tests.** Each test has the exact statuses, bodies, row values, audit rows and log lines of its test case:
  - `profile-legacy-read.test.ts`: `TC-R1-61-36` (compare `JSON.stringify(Object.keys(body.personal))` with the 11 keys in order; `pendingSections` `toEqual(['personal','education'])`), `TC-R1-61-45` (versions 6, 7, 8; `marital_status` stays null; 3 audit events).
  - `profile-legacy-personal.test.ts`: `TC-R1-61-37` (`old_value` and `new_value` `toEqual` the 3-key objects; 1 `audit_change` with the same `request_id`; chain check `ok`; exactly 1 log line `profile_updated` whose keys, without the pino base keys, are `accountId`, `section`, `result`, `requestId`), `TC-R1-61-38` (body `toEqual({ error: 'profile_invalid', fields: [{ path: 'community', code: 'community_category' }], requestId: expect.any(String) })`; 0 new audit rows), `TC-R1-61-39`, `TC-R1-61-40` (6 requests), `TC-R1-61-41` (4 requests; the column holds the NFC text), `TC-R1-61-46`, `TC-R1-61-47` (20 runs with `Promise.all`; the lock helpers of `profile-locks.ts`), `TC-R1-61-49`, `TC-R1-61-51` (`Object.keys(body).sort()` `toEqual(['error','fields','requestId'])`; the body text does not hold `X31`, `at `, `select`, `religion_other`).
  - `profile-legacy-address.test.ts`: `TC-R1-61-42` (3 requests; (3) version 5, 0 audit rows, log `result: 'unchanged'`), `TC-R1-61-43` (exactly `master_unknown` at `permanent.stateCode`).
  - `profile-legacy-education.test.ts`: `TC-R1-61-44` (`jsonb_typeof(education->0->'marks')` is `number`; `pendingSections` `['personal']`), `TC-R1-61-50` (body `toEqual({ error: 'bad_request', requestId: expect.any(String) })` for both requests).
  - `profile-legacy-access.test.ts`: `TC-R1-61-48` (the 6 cases; the helpers of `profile-access.test.ts`).
- [ ] **Step 2: Run and see the failure.** Run: `pnpm turbo run build --filter=@prb/profile`, then `pnpm --filter api exec vitest run test/profile-legacy-personal.test.ts` (then each other new file, one at a time). Expected: FAIL (`400 bad_request` for the bodies with the new keys).
- [ ] **Step 3: Commit.** `git commit -m "test(red): TC-R1-61-36 to -51 profile API with the legacy fields"`
- [ ] **Step 4: Write the code** in `profile.service.ts` (`emptyRow` and `changedRow` get the 5 columns; the personal save passes the 9 values to `checkPersonal`; the address save passes `confirmPermanentStateCode` to `checkAddress` and does not store it; the education save passes `marks` and `grade`). Do not add a key to a log line.
- [ ] **Step 5: Change the shared test values (P20)** and the 4 R1-12 tests that compare the exact view JSON. Run `pnpm --filter api typecheck`; repair each test helper that the compiler names.
- [ ] **Step 6: Run and see the pass.** Run each new file, then `pnpm --filter api exec vitest run test/profile-read.test.ts test/profile-keys.test.ts test/profile-first-save.test.ts test/profile-personal.test.ts`, then each other `test/profile-*.test.ts` file, one at a time. Expected: PASS.
- [ ] **Step 7: Commit.** `git commit -m "feat(api): profile routes with the legacy fields"`

---

### Task 5: `@prb/drives`: the profile pseudo IDs of `previewChecklist`

**Owns:** TC-R1-61-122. **Depends on:** nothing. **Parallel with:** Tasks 1, 3.

**Files:**

- Modify: `packages/drives/src/preview.ts`, `packages/drives/src/index.ts`
- Test: create `packages/drives/test/preview-profile-ids.unit.test.ts`

**Interfaces:**

```ts
// preview.ts
/** The checklist entries that show a value of the profile (lead decision L2). */
export const PREVIEW_PROFILE = {
  fatherName: 'father_name',
  motherName: 'mother_name',
  district: 'perm_district',
  policeStation: 'perm_police_station',
  postOffice: 'perm_post_office',
  pinCode: 'perm_pin_code',
  community: 'community',
} as const;
export type PreviewProfileKey = keyof typeof PREVIEW_PROFILE;
export const PREVIEW_PROFILE_IDS: readonly string[]; // Object.values(PREVIEW_PROFILE)
// checkChecklist: an entry of PREVIEW_PROFILE_IDS is permitted (no unknown_field). The checks
// reserved_id (photo, signature) and duplicate_id do not change. If a form field has the ID of a
// pseudo ID, the entry is the field (existing rule for `name` and `post`).
```

- [ ] **Step 1: Write the failing test** (the fixture `minimal.json` and `withFields()` of `preview-loader.unit.test.ts`): `TC-R1-61-122 the checklist key accepts the profile pseudo IDs`: (a) the 9-entry list loads and `facts.previewChecklist` `toEqual` the list in order; (b) with `perm_state` as entry 9: exactly `err('previewChecklist[9]', 'unknown_field', { field: 'perm_state' })`; (c) with `photo`: `reserved_id`; (d) `father_name` 2 times: `duplicate_id` with `{ id: 'father_name' }`; the 4 `v1.json` files of `drives/` load with `facts.previewChecklist` `null`.
- [ ] **Step 2: Run and see the failure.** Run: `pnpm --filter @prb/drives exec vitest run test/preview-profile-ids.unit.test.ts`. Expected: FAIL ((a) gives `unknown_field`).
- [ ] **Step 3: Commit.** `git commit -m "test(red): TC-R1-61-122 profile pseudo IDs of previewChecklist"`
- [ ] **Step 4: Write the code.**
- [ ] **Step 5: Run and see the pass.** Run the command of Step 2, then `pnpm --filter @prb/drives exec vitest run test/preview-loader.unit.test.ts`. Expected: PASS.
- [ ] **Step 6: Commit.** `git commit -m "feat(drives): profile pseudo IDs in previewChecklist"`

---

### Task 6: The `v2` drive files, their test candidates and reports

**Owns:** TC-R1-61-04, -65 to -77, -123. **Depends on:** Task 5.

**Files:**

- Create: `drives/kp_cons_2024/v2.json`, `v2.candidates.json`, `v2.report.json`; the same 3 in `drives/wbp_cons_2024` and `drives/wbp_si_2024`
- Modify: `packages/drives/test/acceptance/build-candidates.ts`, `committed.ts`, `write-candidates.ts`, `packages/drives/test/support/files.ts`; create `packages/drives/test/acceptance/tables/legacy-fields.ts`
- Modify: `packages/repo-tests/src/drives-unchanged.test.ts` (9 new entries; `toHaveLength(22)` in the 2 tests), `packages/repo-tests/src/application-draft-source.test.ts` (P21)
- Test: create `packages/drives/test/v2-files.unit.test.ts`, `packages/drives/test/v2-form.unit.test.ts`, `packages/drives/test/v2-candidates.unit.test.ts`, `packages/drive-config/test/check-v2.test.ts`, `packages/repo-tests/src/drives-v2.test.ts`

**Content of each `v2.json`** (start from a byte copy of `v1.json`; change only these points):

| Point                                                                                       | `kp_cons_2024`, `wbp_cons_2024`                                                                                                                                                                                                                                                                                                                                                                       | `wbp_si_2024`                                                                                                                                                               |
| ------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `version`, `rules.version`                                                                  | `2`, `<driveCode>.v2`                                                                                                                                                                                                                                                                                                                                                                                 | the same                                                                                                                                                                    |
| New fields (section `service`)                                                              | `msp_area`, `msp_discipline` directly after `msp_to`: `pick_list`, `required: true`, `showIf` `{ "op": "is_true", "field": "msp" }`, labels en `MSP area`, `MSP discipline`. `nco_registration_no` directly after `nco`: `text`, `maxLength` 30, `required: true`, `showIf` `{ "op": "is_true", "field": "nco" }`, label en `Registration and NCO no. issued by the labour department, Govt. of W.B.` | none                                                                                                                                                                        |
| Changed `v1` field (exception 1, owner answer 2026-12-16)                                   | `nco`: `label.en` `Do you belong to the exempted category?`; new `help.en` `The exempted category means a registration with the labour department, Govt. of W.B.` (builder: keep the meaning of the legacy note); `label.bn` and `help.bn` are Bengali translations. Each other key of `nco` is equal to `v1`.                                                                                        | none                                                                                                                                                                        |
| Changed `v1` field (exception 2, owner answer OQ1 2026-12-17)                               | `msp`: `label.en` `Are you a Meritorious Sports Person?`; `label.bn` `আপনি কি একজন কৃতী ক্রীড়াবিদ (মেরিটোরিয়াস স্পোর্টস পার্সন)?`. Each other key of `msp` is equal to `v1` (`msp_from` and `msp_to` keep their `v1` labels).                                                                                                                                                                              | none                                                                                                                                                                        |
| New fields (section `personal`, directly after `ews`)                                       | `govt_employed` (`yes_no`, `required: true`); `govt_organisation` (`text`, `maxLength` 200, `required: true`, `showIf` `{ "op": "is_true", "field": "govt_employed" }`); `criminal_case` (`yes_no`, `required: true`). The en labels are the item texts of revamp §9.2 rows 23a, 23b, 24.                                                                                                             | the same 3 fields                                                                                                                                                           |
| Options                                                                                     | `msp_area`: `international`, `national`, `inter_university`, `school_games`; `msp_discipline`: the 19 codes `athletics` to `wrestling`; the en labels of the tables of revamp §9.4.1 exactly; `label.bn` = `label.en`                                                                                                                                                                                 | none                                                                                                                                                                        |
| `help`                                                                                      | `gender`, `category` (texts of TC-R1-61-71); `nco` (row above)                                                                                                                                                                                                                                                                                                                                        | `gender`, `category`, `paper_language`                                                                                                                                      |
| `previewChecklist` (root key, after the key that `ROOT_KEYS` of the loader gives before it) | `["name","father_name","mother_name","gender","category","birth_date","service_group","perm_district","perm_police_station","perm_post_office","perm_pin_code","msp","community","nco","nco_registration_no"]`                                                                                                                                                                                        | `["name","father_name","mother_name","gender","category","birth_date","departmental","perm_district","perm_police_station","perm_post_office","perm_pin_code","community"]` |

Each new `label.bn` and `help.bn` is a Bengali translation (the option labels are the exception). The category `help.bn` holds `পশ্চিমবঙ্গ`. Make the `v2.json` files with an editor or a script that is not committed; format them with Prettier.

**Interfaces:**

```ts
// test/support/files.ts: no signature change (the `name` parameter takes 'v2.json').
// test/acceptance/committed.ts
export const V2_CODES = ['kp_cons_2024', 'wbp_si_2024', 'wbp_cons_2024'] as const;
export function candidateFileName(version: 1 | 2): string; // 'v1.candidates.json' | 'v2.candidates.json'
export function reportFileName(version: 1 | 2): string;
// The existing helpers get an optional last parameter `version: 1 | 2 = 1`.
// test/acceptance/build-candidates.ts
export function buildCandidates(driveCode: string, version?: 1 | 2): CandidateSource[];
export function candidateFileText(driveCode: string, version?: 1 | 2): string;
// tables/legacy-fields.ts: the added values of each v1 candidate (govt_employed false,
// criminal_case false; msp_area 'national' and msp_discipline 'kabaddi' when msp is true;
// nco_registration_no 'REG123' when nco is true) and the LF- candidates:
//   LF-MSP-01 msp true, no area, no discipline   -> fieldErrors values.msp_area required, values.msp_discipline required
//   LF-MSP-02 msp true, msp_area 'chess'         -> values.msp_area not_in_list
//   LF-NCO-01 nco true, 31 characters            -> values.nco_registration_no too_long { max: 30 }
//   LF-NCO-02 nco true, no number                -> values.nco_registration_no required
//   LF-GOV-01 govt_employed true, 201 characters -> values.govt_organisation too_long { max: 200 }
//   LF-GOV-02 no govt_employed                   -> values.govt_employed required
//   LF-CRI-01 no criminal_case                   -> values.criminal_case required
//   LF-CRI-02 criminal_case 'yes'                -> values.criminal_case wrong_type
// (the MSP and NCO candidates only for the 2 constable drives).
```

- [ ] **Step 1: Write the failing tests.**
  - `packages/repo-tests/src/drives-unchanged.test.ts`: in the 2 existing tests the path list gets the 9 new paths and the count 22; the 13 old entries of `HASHES` do not change; the 9 new hashes are added in Step 5 (computed, not written by hand). Add `it('TC-R1-61-65 the v1 files are byte-for-byte unchanged', ...)`: the SHA-256 of each of the 13 old files is its value of `HASHES`; the list of `drives/` is exactly the 22 paths; `drives/kp_si_2023` has no file that starts with `v2`.
  - `packages/drives/test/v2-files.unit.test.ts`: `TC-R1-61-04` (the 2 lists with the en labels of revamp §9.4.1; `label.bn === label.en`; `K2` and `W2` lists are equal), `TC-R1-61-66` (remove the new fields, the `help` keys of the named fields, `previewChecklist`, `version` and `rules.version` from the parsed `v2`, and in `K2` and `W2` put the `v1` `label` back on `nco`, `msp`, `msp_from` and `msp_to` (2026-12-17) and remove the `help` of `nco`; the result `toEqual` the parsed `v1`; in `S2` no `v1` field has a change other than the `help` keys; the index of each new field is higher than the index of the field of its `showIf`), `TC-R1-61-67`, `TC-R1-61-68` (also: `nco` has the en label `Do you belong to the exempted category?`, a `help.en` that holds `labour department, Govt. of W.B.`, a `help.bn` with Bengali letters, and each other key equal to `v1`), `TC-R1-61-69`, `TC-R1-61-70` (16 field IDs), `TC-R1-61-71` (the 3 en texts exactly; each `help.bn` matches `/[ঀ-৿]/`; each text has 2000 characters or fewer; `paper_language` has `help` only in `S2`), `TC-R1-61-123` (the 2 lists exactly; no entry `domicile_state`, `photo`, `signature`).
  - `packages/drives/test/v2-form.unit.test.ts` (the loader gives the rules; `evaluateForm` of `@prb/rules`; the values of a valid candidate of the committed set): `TC-R1-61-72` ((a) to (e)), `TC-R1-61-73`, `TC-R1-61-74` ((a) to (f), with `S2`).
  - `packages/drives/test/v2-candidates.unit.test.ts`: `TC-R1-61-76`: each `v1` candidate ID is in the `v2` set; its values are the `v1` values plus the values of `tables/legacy-fields.ts`; its expected `overall`, `ageResult`, `bandId`, `limits`, `failedRules`, `fee`, `requiredDocuments` are equal; the `LF-` candidates have their exact `fieldErrors`; the run of the `v2` set gives `status` `passed`; `candidateFileText(code, 2)` is byte-equal to the committed `v2.candidates.json`; `candidateFileText(code, 1)` is byte-equal to the committed `v1.candidates.json` (guard).
  - `packages/drive-config/test/check-v2.test.ts` (as `check-process.test.ts`): `TC-R1-61-75`: for the 3 drives and for `TZ=UTC` and `TZ=Asia/Kolkata`: exit code `0`; stdout byte-equal to the committed `v2.report.json`; the report has `status` `passed`, `mismatches` `[]`, `gaps` `[]`; the loader gives `ok: true`.
  - `packages/repo-tests/src/drives-v2.test.ts`: `TC-R1-61-77`: for the 9 new files: no key matches the regular expression of `drives-files.test.ts`; no text value matches `/\b(select|insert|update|delete|exec)\b.*\b(from|into|set)\b/i`; no text matches `/\b[6-9]\d{9}\b/`; the secret-scan configuration of the repository has no allow-list entry with `v2`. (`pnpm format:check` is in Step 6.)
  - `packages/repo-tests/src/application-draft-source.test.ts`: `R1-61 P21`: `fieldIds()` also reads `v2.json` of the 3 drives; `expect(ids).toContain('msp_area')` and `toContain('criminal_case')`.
- [ ] **Step 2: Run and see the failure.** Run: `pnpm --filter @prb/drives exec vitest run test/v2-files.unit.test.ts`. Expected: FAIL (no file `v2.json`). Run `pnpm --filter @prb/repo-tests exec vitest run src/drives-unchanged.test.ts`. Expected: FAIL (the list has 13 paths).
- [ ] **Step 3: Commit.** `git commit -m "test(red): TC-R1-61-04, -65 to -77, -123 v2 drive files"`
- [ ] **Step 4: Write the 3 `v2.json` files** and the acceptance support (`version` parameter, `tables/legacy-fields.ts`). Run `pnpm --filter @prb/drives candidates:write`; it writes the `v1` and `v2` candidate files. Run `git status --short drives/`: only the 6 new `v2` files show (the `v1` files have no change). Make each report with the built CLI: `drive-config check drives/<d>/v2.json > drives/<d>/v2.report.json` (the same way as the `v1` report; read `packages/drive-config/README` or `check-process.test.ts` for the command).
- [ ] **Step 5: Add the 9 hashes** to `HASHES` (`sha256sum drives/*/v2*.json`).
- [ ] **Step 6: Run and see the pass.** Run each new test file one at a time, then `pnpm --filter @prb/repo-tests exec vitest run src/drives-unchanged.test.ts src/drives-files.test.ts src/drives-v2.test.ts src/application-draft-source.test.ts`, then `pnpm --filter @prb/drives exec vitest run test/candidates.unit.test.ts test/report.test.ts`, then `pnpm format:check`. Expected: PASS. If `application-draft-source.test.ts` fails, a source file names a new field ID: move the name into `@prb/eligibility` or `@prb/drives`.
- [ ] **Step 7: Commit.** `git commit -m "feat(drives): v2 of the 3 drive files of 2024 with the legacy fields, help texts and preview checklist"`

---

### Task 7: The model in `@prb/eligibility` and `@prb/application`

**Owns:** TC-R1-61-34, -84, -124, -126, -127. **Depends on:** Tasks 2, 5, 6.

**Files:**

- Modify: `packages/eligibility/src/standard-fields.ts`, `item.ts`; `packages/application/src/checklist.ts`, `checklist-digest.ts`, `declaration.ts`, `view-types.ts`, `view-schema.ts`, `view.ts`, the index and the `form` entry
- Test: create `packages/eligibility/test/pending.unit.test.ts`, `packages/application/test/checklist-v2.unit.test.ts`, `declaration-v2.unit.test.ts`; modify `packages/eligibility/test/standard-fields.unit.test.ts`, `packages/application/test/checklist.unit.test.ts`, `checklist-digest.unit.test.ts`, `view.unit.test.ts` and the supports (new required keys)

**Interfaces:**

```ts
// @prb/eligibility standard-fields.ts
// STANDARD_FIELDS gets: criminalCase: 'criminal_case', exemptedCategory: 'nco' (P22)
// mspClaim ('msp', existing) gives the box kind 'sportsPerson' (P22, 2026-12-17)
// @prb/eligibility item.ts
// ProfileInput gets: pendingSections: readonly string[]   (REQUIRED_SECTIONS does not change)

// @prb/application view-types.ts
export interface ChecklistItem {
  id: string;
  kind: 'name' | 'field' | 'post' | 'photo' | 'signature' | 'profile' | 'exempted';
  fieldId: string | null;
}
/** The profile snapshot without profileVersion (structural; no import of @prb/profile). */
export interface DraftProfile { personal: ...; contact: ...; address: ... | null; education: ...; languages: ...; }
// DraftView gets: profile: DraftProfile
// DeclarationView.set: 'drive' | 'constable2024' | 'si2024' | 'constable2024_v2' | 'si2024_v2'

// checklist.ts
/** The 7 values of the profile boxes, in the stored form (P11). */
export interface ChecklistProfile {
  fatherName: string | null; motherName: string | null;
  district: string | null; policeStation: string | null;
  postOffice: string | null; pinCode: string | null; community: string | null;
}
export function checklistProfileOf(profile: DraftProfile): ChecklistProfile;
/** The key of a profile box, or null for an ID that is not a profile pseudo ID. */
export function profileKeyOf(id: string): PreviewProfileKey | null;
export function checklistOf(input: {
  previewChecklist: readonly string[] | null;
  rules: RuleConfig;
  visibleFields: readonly string[];
  /** The community of the profile; the box `community` shows only when it is not null. */
  community: string | null;
}): ChecklistItem[];

// checklist-digest.ts: ChecklistValues gets `profile: DraftProfile`. The value of a box of kind
// 'profile' is checklistProfileOf(profile)[profileKeyOf(id)]. A DraftView is still a ChecklistValues.

// declaration.ts
export const DEFAULT_DECLARATION_SETS = {
  constable2024: ['a','b','c','d','e'], si2024: ['a','b','c','d','e','f'],
  constable2024_v2: ['a','b','c','d','e'], si2024_v2: ['a','b','c','d','e','f'],
} as const;
/** The item of a default set whose wording comes from the answer of STANDARD_FIELDS.criminalCase. */
export const DECLARATION_CHOICE_ITEM = 'd';
// declarationOf: when the form has the field STANDARD_FIELDS.criminalCase, the set is the _v2 set
// and item 'd' has choiceField = STANDARD_FIELDS.criminalCase. Else no change.
```

- [ ] **Step 1: Write the failing tests.**
  - `packages/eligibility/test/pending.unit.test.ts`: `TC-R1-61-34 the start rule does not use the new fields`: with `completeSections` of `OLD` and `pendingSections: ['personal','education']`, `buildDriveItem` for an open drive gives an `overall` that is not `profile_incomplete` and `missingSections` `[]`; `REQUIRED_SECTIONS` `toEqual(['personal','address'])`. (`newDraftFactsOf` is in Task 8.) In `standard-fields.unit.test.ts`: `STANDARD_FIELDS.criminalCase` is `'criminal_case'` and `STANDARD_FIELDS.exemptedCategory` is `'nco'`.
  - `packages/application/test/checklist-v2.unit.test.ts` (the rules of the committed `v2` and `v1` files through the loader; `visibleFields` from `evaluateForm` with `nco` false or true): `TC-R1-61-124` ((a) the IDs `toEqual` the 13 IDs then `photo`, `signature`; (b) 17; (c) 13; (d) 14 with `community` at index 11; each profile box has `kind: 'profile'`, `fieldId: null`; the box `nco` has `kind: 'exempted'` and `fieldId` `STANDARD_FIELDS.exemptedCategory`), `TC-R1-61-126` (the `v1` rules of the 3 drives with `previewChecklist: null`: the IDs of TC-R1-16-05), `TC-R1-61-127` (4 digests: the base, the father's name `SUBRATA MANDAL`, another post office, community `gorkha`: all different; the same values with another key order of `values` and of `profile`: the same digest), `R1-61 P11 the district value is the code or the free-text name` (`checklistProfileOf` for an address with a master district and for an address of another state).
  - `packages/application/test/declaration-v2.unit.test.ts`: `TC-R1-61-84` (for `K2`, `W2`, `S2`: `set` is `constable2024_v2`, `constable2024_v2`, `si2024_v2`; item `d` has `choiceField` `STANDARD_FIELDS.criminalCase`; each other item has `null`; for `K1`: `set` `constable2024`, item `d` `choiceField` `null`; the keys `declaration.<set>.d.yes` and `.d.no` are in `en.json` and `bn.json` of `packages/ui/i18n`, read as files), `R1-61 P13 a drive declaration keeps choiceField null` (a fact with `declaration.items`).
  - `packages/application/test/view.unit.test.ts`: `R1-61 P12 the view has the profile` (`buildDraftView` gives `profile` equal to the input snapshot part; the schema of `view-schema.ts` accepts the view and refuses a view with no `profile`).
- [ ] **Step 2: Run and see the failure.** Run: `pnpm turbo run build --filter=@prb/drives`, then `pnpm --filter @prb/application exec vitest run test/checklist-v2.unit.test.ts test/declaration-v2.unit.test.ts` and `pnpm --filter @prb/eligibility exec vitest run test/pending.unit.test.ts`. Expected: FAIL (type errors and wrong lists).
- [ ] **Step 3: Commit.** `git commit -m "test(red): TC-R1-61-34, -84, -124, -126, -127 checklist, digest and declaration of v2"`
- [ ] **Step 4: Write the code.** `checklistOf`: an entry that `profileKeyOf` knows gives `{ id, kind: 'profile', fieldId: null }`, but the entry `PREVIEW_PROFILE.community` only when `input.community !== null`. An entry equal to `STANDARD_FIELDS.exemptedCategory` whose field is shown gives `{ id, kind: 'exempted', fieldId: id }` (P22). Keep the file free of drive field IDs (use `PREVIEW_PROFILE`, `STANDARD_FIELDS`). `view-schema.ts`: the `kind` enum and the `set` enum get the new values; `profile` is a required object. Change the existing tests and supports of the 2 packages for the new required keys.
- [ ] **Step 5: Run and see the pass.** Run the commands of Step 2, then `pnpm --filter @prb/application exec vitest run test/checklist.unit.test.ts test/checklist-digest.unit.test.ts test/declaration.unit.test.ts test/view.unit.test.ts`, then `pnpm --filter @prb/eligibility exec vitest run test/item.unit.test.ts test/standard-fields.unit.test.ts`. Expected: PASS.
- [ ] **Step 6: Commit.** `git commit -m "feat(application): profile boxes of the checklist, digest with profile values, v2 declaration sets"`

---

### Task 8: API: D5 at the submit, the snapshot, the draft view

**Owns:** TC-R1-61-53 to -64, -128, -129, -130. **Depends on:** Tasks 4, 7.

**Files:**

- Modify: `apps/api/src/drives/profile-input.ts`, `apps/api/src/application/application-submit.service.ts`, `application-draft.service.ts`, `snapshot.ts`
- Test: extend `apps/api/test/legacy-fields-world.ts`; create `apps/api/test/d5-drafts.test.ts`, `d5-submit.test.ts`, `d5-submit-race.test.ts`, `submit-checklist-v2.test.ts`, `draft-declaration-v2.test.ts`; modify `apps/api/test/submit-world.ts`, `draft-world.ts`, `drive-list-world.ts` (profile values, P20; `checklistOf` and `digestOf` get the new inputs)

**Interfaces:**

```ts
// profile-input.ts: `input` gets pendingSections: view.pendingSections. The snapshot type does not
// change its keys (personal and education carry the new keys through ProfileView).

// application-submit.service.ts, directly after `const facts = newDraftFactsOf(profile.input);`:
//   if (profile.input.pendingSections.length > 0) -> the same refusal as an incomplete profile:
//   CodedHttpException(409, 'profile_incomplete', { missingSections: [...profile.input.pendingSections] })
//   and the log line application_submit_refused with the code only.
// Change of 2026-12-17 (owner, TC-R1-61-133): when the start rule also refuses, 1 refusal holds
//   both: missingSections = the start-rule missing sections and pendingSections, in the order of
//   the profile sections, each 1 time.
// checklistOf gets `community: profile.snapshot.personal.community`.
// The digest input gets `profile` (the snapshot without profileVersion).

// application-draft.service.ts: viewOf passes `profile` to buildDraftView (same snapshot as
// `applicant`); checklistOf gets `community`.

// snapshot.ts: SNAPSHOT.personal gets maritalStatus, husbandName, religion, religionOther,
// community (each z.string().nullable().default(null)); each education item gets
// marks: z.number().nullable().default(null), grade: z.string().nullable().default(null).

// legacy-fields-world.ts (added)
/** DBW with W2 recorded and published as version 2 (the helpers of publish-world.ts). */
export function publishW2(world: SubmitWorld): Promise<void>;
/** A complete draft of DBW (form sections, 2 files, 2 upload declarations) on the current version. */
export function completeDraft(
  world: SubmitWorld,
  account: Account,
  values?: Record<string, unknown>,
): Promise<Draft>;
export const SUB = '/candidate/v1/drives/wbp_cons_2024/application/submit';
```

- [ ] **Step 1: Write the failing tests** (the worlds of `submit-world.ts` and `drive-list-world.ts`; the profile `OLD` through `seedOld`):
  - `d5-drafts.test.ts`: `TC-R1-61-53` (the item of `wbp_cons_2024` for `OLD` has the same `eligibility.overall` as for `FULL`; `missingSections` `[]`), `TC-R1-61-54` (start `201`; each save `200`; uploads and the 2 declarations succeed; read `200`; no answer has `profile_incomplete`), `TC-R1-61-60` (no address: the item has `overall` `profile_incomplete` and `missingSections` contains `address`; the start gives `409` with `address`; 0 draft rows), `TC-R1-61-34 newDraftFactsOf of the OLD input does not throw` (import `newDraftFactsOf`).
  - `d5-submit.test.ts`: `TC-R1-61-55` (body `toEqual({ error: 'profile_incomplete', missingSections: ['personal','education'], requestId: expect.any(String) })`; 0 `application` rows, 0 `summary_outbox` rows, 0 `audit_event` `application.submitted`; the draft row is not marked; exactly 1 log line `application_submit_refused` with `code: 'profile_incomplete'`; the line text does not hold `SUBRATA`, `MONDAL`, `OBC`), `TC-R1-61-56`, `TC-R1-61-57` (application number `WC24000001`; the stored `profileSnapshot.personal` has the 5 values; the education items have `marks` and `grade`; the second `SUB` gives the stored result and 0 new rows), `TC-R1-61-58`, `TC-R1-61-59` ((a) `profile_incomplete`; (b) `drive_not_open`; (c) `draft_changed`; 0 writes), `TC-R1-61-61` (a draft with `config_version` 1 after `publishW2`: `409`, then accepted; the application row has `config_version` 1), `TC-R1-61-63`, `R1-61 P9 an old stored snapshot reads with null` (parse a snapshot JSON without the new keys with `SNAPSHOT`).
  - `d5-submit-race.test.ts`: `TC-R1-61-62` (20 runs; each `SUB` status is `409` with `profile_incomplete` or `profile_changed`, or the accepted status; no accepted application has `profileSnapshot.personal.maritalStatus` null; no `500`).
  - `draft-declaration-v2.test.ts`: `TC-R1-61-64` (a version-2 draft: `declaration.set` `constable2024_v2`, item `d` `choiceField` `'criminal_case'`; a version-1 draft: `set` `constable2024`, `choiceField` `null`), `R1-61 P12 the draft view has the profile` (the keys of `view.profile` are `personal`, `contact`, `address`, `education`, `languages`; no key `aadhaar`).
  - `submit-checklist-v2.test.ts` (`publishW2`; profile `FULL` with community `garwali`; `nco: true` with `nco_registration_no: 'REG123'`): `TC-R1-61-128` ((a) `422` `checklist_not_ticked`, `items` `['perm_pin_code']`; (b) `items` `['community','nco_registration_no']`; (a), (b) write 0 rows and 0 audit rows; (c) accepted, the stored checklist has the 17 IDs; (d) `400` `bad_request`), `TC-R1-61-129` (`409` `profile_changed`, 0 writes; a new read gives a new `checklistDigest`; then accepted), `TC-R1-61-130` ((a) accepted; (b) `400`).
- [ ] **Step 2: Run and see the failure.** Run: `pnpm turbo run build --filter=@prb/application --filter=@prb/eligibility --filter=@prb/profile`, then `pnpm --filter api exec vitest run test/d5-submit.test.ts`. Expected: FAIL (TC-R1-61-55 gets an accepted submit). Run each other new file one at a time.
- [ ] **Step 3: Commit.** `git commit -m "test(red): TC-R1-61-53 to -64, -128 to -130 D5 at the submit, v2 checklist"`
- [ ] **Step 4: Write the code** of the Interfaces block. No file of `apps/api/src/application` imports `@prb/profile` (the profile read stays in `drives/profile-input.ts`).
- [ ] **Step 5: Run `pnpm --filter api typecheck`** and repair the test worlds that the compiler names. Run and see the pass: each new file, then `pnpm --filter api exec vitest run test/submit.test.ts test/submit-refusals.test.ts test/draft-read.test.ts test/draft-profile.test.ts test/drive-list.test.ts`, one command at a time. Expected: PASS.
- [ ] **Step 6: Commit.** `git commit -m "feat(api): D5 check at the final submit, profile in the draft view, v2 checklist and declaration"`

---

### Task 9: API and `drive-config`: the `v2` versions, the form values, the logs and traces

**Owns:** TC-R1-61-79 to -83, -121. **Depends on:** Tasks 6, 8.

**Files:**

- Test only (no product code is expected): create `packages/drive-config/test/record-v2.test.ts`, `apps/api/test/draft-versions-v2.test.ts`, `apps/api/test/application-values-v2.test.ts`, `apps/api/test/telemetry/legacy-fields-no-value.test.ts`
- Modify only if a test fails for a product reason: the file that the failure names. Then the test commit comes first (`test(red)`), and the repair is a second commit.

- [ ] **Step 1: Write the tests.**
  - `record-v2.test.ts` (as `record.test.ts`, `record-refused.test.ts`): `TC-R1-61-79` (record `K1`, then `K2` with `--actor s1 --reason "R1-61 legacy fields"`: exit `0`, `recorded` version 2; 1 `audit_event` `drive_config.recorded` with `object_id` `kp_cons_2024/2` and `new_value` `toEqual({ driveCode: 'kp_cons_2024', version: 2, contentHash })`; 1 `drive_config.test_set_recorded`; the version-1 row has the same `content_hash` and `content`), `TC-R1-61-80` ((a) `version_gap` with expected 1; (b) exit `0`, `recorded: false`, 0 new rows, 0 new audit rows; (c) a copy of `K2` in a temporary folder with 1 help text changed: `version_conflict`, 0 rows change).
  - `draft-versions-v2.test.ts` (`publish-world.ts`, `draft-world.ts`): `TC-R1-61-81` (publish `W2` with the 2-person approval; the new draft of `PB` has `config_version` 2; the old draft keeps 1; `update drive_config_version set content = ... where version = 1` as the application login rejects and the row does not change), `TC-R1-61-82` (A: `422` `draft_invalid` with the issues `values.msp_area` `required` and `values.msp_discipline` `required`; B: `200`; B with `msp_area`: `422` with `values.msp_area` `unknown_field`; 0 rows and 0 audit rows for each refused save).
  - `application-values-v2.test.ts`: `TC-R1-61-83` (an accepted application on version 2 with the 8 values; the row holds each value in its form values; after `refreshFlatViews('wbp_cons_2024', ['msp_area','msp_discipline','nco_registration_no','govt_employed','govt_organisation','criminal_case'], { url: migratorUrl })` (P16) the view `v_application` has a column for each key with the value as text).
  - `telemetry/legacy-fields-no-value.test.ts` (the capture of `no-secret-flows.ts`: `captureAll`, the in-memory span exporter): `TC-R1-61-121`: run the requests of TC-R1-61-37, -38, -40 (3), -44 (1), -55 and -57; no log line, no span attribute and no span event holds `married`, `RAHUL DAS`, `hinduism`, `Sarna`, `rajbansi`, `78.25`, `A+`, `IN-JH` or `রাহুল`; each `profile_updated` line has only the keys `accountId`, `section`, `result`, `requestId` (and the pino base keys); each `application_submit_refused` line has only the keys of the R1-16 rule; the `audit_event` rows of the personal save hold `married` and `hinduism` (plain).
- [ ] **Step 2: Run.** Run: `pnpm --filter @prb/drive-config exec vitest run test/record-v2.test.ts`; `pnpm --filter api exec vitest run test/draft-versions-v2.test.ts`; `pnpm --filter api exec vitest run test/application-values-v2.test.ts`; `pnpm --filter api exec vitest run test/telemetry/legacy-fields-no-value.test.ts`. Expected: PASS, because Tasks 6 and 8 made the behaviour. To show that TC-R1-61-121 can fail, add a line `logger.info({ religion }, 'x')` to `savePersonal` locally, see the test fail, and remove the line (do not commit it).
- [ ] **Step 3: Commit.** `git commit -m "test: TC-R1-61-79 to -83, -121 v2 versions, form values, no profile value in logs and traces"`. If a test showed a defect: `test(red): ...` first, then `fix(...)`.

---

### Task 10: Portal: the profile forms, the read view and the D5 notices

**Owns:** TC-R1-61-05, -85 to -89. **Depends on:** Tasks 1, 2, 3. **Parallel with:** Task 11.

**Files:**

- Create: `apps/portal/components/profile/personalBody.ts`, `marks.ts`, `PendingNotices.tsx`
- Modify: `apps/portal/components/profile/PersonalForm.tsx`, `AddressForm.tsx`, `AddressFields.tsx`, `EducationForm.tsx`, `ProfileScreen.tsx`, `ProfileSummary.tsx`, `SectionRead.tsx`, `messages.ts`; `packages/ui/src/form/SelectField.tsx` (option key `lang`)
- Test: create `apps/portal/test/profile-legacy-forms.test.tsx`, `profile-legacy-screen.test.tsx`, `packages/repo-tests/src/profile-lists-source.test.ts`; modify `apps/portal/test/profile-messages.test.ts`, `profile-rules.test.ts`, `profile-section-save.test.ts`

**Interfaces:**

```ts
// personalBody.ts
/** The body of PUT /profile/personal from the form. husbandName is null unless the marital status
 *  is 'married'; religionOther is null unless the religion is 'other'; an empty text is null. */
export function personalBodyOf(form: FormData, version: number): PersonalBody;
// marks.ts
/** '' gives null; a text of /^\d{1,3}(\.\d+)?$/ gives its number; else 'invalid' (P18). */
export function marksOf(text: string): number | null | 'invalid';
// PendingNotices.tsx
export function PendingNotices(props: {
  pendingSections: readonly string[];
  lang: Lang;
}): ReactElement | null;
// SelectField: options: readonly { value: string; label: string; lang?: Lang }[]  (the option gets the attribute lang)
// messages.ts: ERROR_KEYS gets each pair of TC-R1-61-85. errorKey keeps its rule (the last part of the path).
```

Screen rules:

- Personal form: the select `Marital status` (required mark) after `Category`; `Husband's name in full` directly after it, mounted only when `Married` is selected, no required mark, `maxLength` 45; the select `Religion` (no required mark, the 8 options of `RELIGIONS` after `Select religion`); `Religion (other)` (required mark, `maxLength` 30) directly after it, mounted only when `Others` is selected; the select `Community` (no required mark). The form calls `checkPersonal` before the request, as today.
- Name hint: `profile.hint.name` under `Candidate's name` in the read view and in the edit form. Contact section: `profile.help.mobile` under the mobile number, `profile.help.email` under the e-mail ID.
- Address form: the select `Confirm state of permanent residence` (required mark) directly after the state select of the permanent address, with the same state list. It opens empty. A change of the state select clears it. Its error is linked with `aria-describedby`.
- Education form: for each qualification, `Percentage of marks` (`inputMode="decimal"`) and `Grade` (`maxLength` 10) after the roll number.
- Profile screen: a section of `pendingSections` has no tick. The count uses P19. `PendingNotices` shows 1 warning notice for each pending section, with a link to the edit form of the section. `profile.canApply` keeps its rule.
- Read view: `Marital status`, `Husband's name in full` (only when married), `Religion` (`Others (Sarna)` through `profile.read.religionOther`), `Community`; each education row shows the marks with `%` and the grade. A value that is `null` shows the existing "Not given" text.
- The lists come only from `@prb/profile/rules`. The portal makes no request for a list.

- [ ] **Step 1: Write the failing tests.**
  - `profile-messages.test.ts`: `TC-R1-61-85 the error texts of the new fields` (each pair of the test case is in `ERROR_KEYS` and its key is in `en.json` and `bn.json`; the 4 en texts of the test case exactly; `errorKey('personal', 'community', 'no_such_code')` gives `profile.error.generic`).
  - `profile-rules.test.ts` and `profile-legacy-forms.test.tsx`: `TC-R1-61-86` (the source text of the 3 forms imports `checkPersonal`, `checkAddress`, `checkEducation` from `@prb/profile/rules`; `personalBodyOf` of a `FormData` with `maritalStatus` `unmarried` and `husbandName` `Rahul Das` gives `husbandName: null`; with `religion` `hinduism` and `religionOther` `Sarna` gives `religionOther: null`; with `married` and `Rahul Das` gives the text), `R1-61 P18 the marks text` (`marksOf` for `''`, `78.25`, `100.01`, `abc`, `1e2`).
  - `profile-section-save.test.ts`: `TC-R1-61-87` (a mocked `422` with `community_category`: the community field shows the text and the summary has exactly 1 link whose `href` is the field ID; then a mocked `422` with `items.1.marks` `required`: the marks field of qualification 2 shows its text and the summary has exactly 1 link).
  - `profile-legacy-screen.test.tsx`: `TC-R1-61-88` (the view of `OLD`: the list items `Personal details` and `Education` have no tick; the text `3 of 5 sections complete`; 2 notices with the exact texts; each has a link to its edit form; `You can apply to open advertisements.` is in the page), `TC-R1-61-89` (`FULL` with `other` / `Sarna` and `rajbansi`: the 4 rows and `78.25%`, `A+`; `OLD`: `Not given` for the new values and no husband row).
  - `packages/repo-tests/src/profile-lists-source.test.ts`: `TC-R1-61-05 the lists are constants` (in `apps/portal/components/profile`: a file that holds `'hinduism'` or `'rajbansi'` fails; `PersonalForm.tsx` imports `RELIGIONS`, `COMMUNITIES`, `MARITAL_STATUSES` from `@prb/profile/rules`; no file there calls `fetch(` with a path that holds `religion`, `communit` or `masters/`-list names for these lists; in `packages/profile/src`, `apps/api/src/profile`: no code line matches `/from\s+["'\x60]?\w*(religion|community|msp)\w*/i` in an SQL text; no route file of `apps/api/src/profile` reads a parameter named `list`, `table` or `procedure`).
- [ ] **Step 2: Run and see the failure.** Run: `pnpm --filter portal exec vitest run test/profile-legacy-forms.test.tsx test/profile-legacy-screen.test.tsx test/profile-messages.test.ts test/profile-section-save.test.ts` and `pnpm --filter @prb/repo-tests exec vitest run src/profile-lists-source.test.ts`. Expected: FAIL.
- [ ] **Step 3: Commit.** `git commit -m "test(red): TC-R1-61-05, -85 to -89 portal profile with the legacy fields"`
- [ ] **Step 4: Write the code** of the Interfaces block and the screen rules. Each new input has a visible label; each conditional field and each error text is linked to its input with `aria-describedby`; each control keeps the 44 px height of the existing form controls.
- [ ] **Step 5: Run and see the pass.** Run the commands of Step 2, then `pnpm --filter portal exec vitest run test/profile-rules.test.ts test/profile-client.test.ts test/profile-saved.test.ts`. Expected: PASS.
- [ ] **Step 6: Commit.** `git commit -m "feat(portal): legacy fields in the profile forms, D5 notices, name hint"`

---

### Task 11: Portal: the preview (profile boxes, "From your profile", declaration (d))

**Owns:** TC-R1-61-125. **Depends on:** Tasks 3, 7. **Parallel with:** Task 10.

**Files:**

- Create: `apps/portal/components/apply/preview/ProfileGroup.tsx`
- Modify: `apps/portal/components/apply/preview/PreviewGroups.tsx`, `checklistText.ts`, `declarationText.ts`; `apps/portal/test/apply-fixtures.ts` (the view fixture gets `profile` and the new enum values)
- Test: create `apps/portal/test/preview-profile.test.tsx`; modify `apps/portal/test/preview-step.test.ts`, `preview-notice.test.ts`

**Interfaces:**

```ts
// checklistText.ts: a box of kind 'profile' gives t(lang, `preview.check.profile.${profileKeyOf(item.id)}`, { value }).
// value: fatherName, motherName, postOffice, pinCode from view.profile; district and policeStation:
// the master name of the language, or the free-text name; community: t(lang, `profile.community.${code}`).
// A box of kind 'exempted' gives t(lang, 'preview.check.exempted', { value }) with the Yes or No text of the answer (P22).
// A box of kind 'sportsPerson' gives t(lang, 'preview.check.sportsPerson', { value }) in the same way (P22, 2026-12-17).
// declarationText.ts: for an item with choiceField !== null: the key `declaration.${set}.${id}.yes`
// when view.values[choiceField] === true, `.no` when it is false, `.none` else.
// ProfileGroup.tsx
export function ProfileGroup(props: { profile: DraftProfile; lang: Lang }): ReactElement;
```

- [ ] **Step 1: Write the failing tests** in `preview-profile.test.tsx` (the view fixture with the checklist of TC-R1-61-124 (b)):
  - `TC-R1-61-125 the text and the value of each box`: for `FULL` with `ADDR1`, in `en`: `My name is ANANYA MONDAL`, `My father's name is SUBRATA MONDAL`, `My mother's name is MITA MONDAL`, `My permanent PIN code is <PIN of ADDR1>`, `My permanent district is <master name of ADDR1>`, `My community is Garwali`; the box `nco` has exactly the text `I belong to the exempted category: Yes` (P22; `Yes`, not `true`); the box `msp` has exactly the text `I am a Meritorious Sports Person: Yes` (P22, 2026-12-17); a pick list box shows the option label; for a profile with `ADDR3` the district and the police station are the free-text names; in `bn` each box text matches `/[ঀ-৿]/`.
  - `R1-61 P12 the group From your profile`: the group has the heading `From your profile` and a row for each value of TC-R1-61-119 (name, date of birth, father's name, mother's name, gender, category, marital status, husband's name, `Others (Sarna)`, community `Not given`, mobile, e-mail, each address value, each qualification with marks or grade, each language); the text of the group does not hold an Aadhaar label.
  - `R1-61 P13 the wording of declaration (d)`: a view with set `constable2024_v2` and `criminal_case` `false` shows the `.d.no` text; `true` shows `.d.yes`; neither holds `have / have not`; a view with set `constable2024` shows the old text.
  - In `preview-notice.test.ts`: `R1-61 P9 the profile_incomplete notice names the pending sections` (`missingSections` `['personal','education']` gives a text with `Personal details` and `Education` and 1 link to the profile page).
- [ ] **Step 2: Run and see the failure.** Run: `pnpm turbo run build --filter=@prb/application`, then `pnpm --filter portal exec vitest run test/preview-profile.test.tsx test/preview-notice.test.ts`. Expected: FAIL.
- [ ] **Step 3: Commit.** `git commit -m "test(red): TC-R1-61-125 texts of the profile boxes, profile group, declaration (d)"`
- [ ] **Step 4: Write the code.** No file of `components/apply` names a drive field ID (use `profileKeyOf`, `item.kind`, `choiceField`). The group is the fifth group of the preview; the existing note `preview.profileNote` stays.
- [ ] **Step 5: Run and see the pass.** Run the command of Step 2, then `pnpm --filter portal exec vitest run test/preview-step.test.ts test/preview-steps.test.ts test/apply-page.test.ts` and `pnpm --filter @prb/repo-tests exec vitest run src/application-draft-source.test.ts`. Expected: PASS.
- [ ] **Step 6: Commit.** `git commit -m "feat(portal): profile boxes, group From your profile and declaration (d) wording in the preview"`

---

### Task 12 (e2e): Browser reports of the `v2` files

**Owns:** TC-R1-61-78. **Depends on:** Task 6.

**Files:**

- Modify: `packages/drives/browser/report-suite.ts`

- [ ] **Step 1: Write the failing test.** In `report-suite.ts`, the list of configuration files becomes the 4 `v1.json` files and the 3 `v2.json` files (the assertion of the count changes from 4 to 7). Add `it('TC-R1-61-78 the browser reports of v2', ...)`: for each `v2.json`, the report text of the browser is byte-equal to the committed `v2.report.json`. The suite runs in `kolkata.browser.test.ts` and `utc.browser.test.ts`.
- [ ] **Step 2: Run.** Run: `pnpm --filter @prb/drives test:browser`. Expected before the change of the glob: FAIL (the suite finds 7 files and expects 4). Commit the test change as `test(red): TC-R1-61-78 browser reports of v2`, then repair the support (the candidate and report file names by version) and commit `test: browser report suite reads v2`.

---

### Task 13 (e2e): The profile in the browser

**Owns:** TC-R1-61-100 to -112. **Depends on:** Tasks 4, 10.

**Files:**

- Modify: `apps/portal/e2e/profile/world.ts` (`PERS1`, `ADDR*`, `EDU1` get the new keys, P20; new helpers `seedOld(mobile)`, `seedFull(mobile, changes)` that write the row with SQL), `full-flow.spec.ts`, `bengali.spec.ts`, `personal-form.spec.ts`, `address-form.spec.ts`, `list-forms.spec.ts`, `read-view.spec.ts` (the existing flows fill the new required fields)
- Create: `apps/portal/e2e/profile/legacy-personal.spec.ts`, `legacy-address-education.spec.ts`, `legacy-d5.spec.ts`, `legacy-profile-a11y.spec.ts`

- [ ] **Step 1: Write the specs** with the exact assertions of the test cases:
  - `legacy-personal.spec.ts`: `TC-R1-61-100` (the options of the select; the husband field is not attached before `Married`; it is the next field after the select; the `PUT` body, read with `page.waitForRequest`, has `maritalStatus: 'unmarried'` and `husbandName: null`), `TC-R1-61-101` (0 `PUT` with `X31`, counted with `page.on('request')`; the text `Your religion must be 30 characters or fewer`), `TC-R1-61-102` (3 steps; focus on the error summary), `TC-R1-61-105` (`en`, then `bn`), `TC-R1-61-107` (the Bengali name is complete and NFC after the reload; `5 of 5 sections complete`).
  - `legacy-address-education.spec.ts`: `TC-R1-61-103` (the 2 selects have the same `y` at `V1280`; 0 `PUT` with `Jharkhand`; a change of the state clears the confirmation; the form opens with an empty confirmation), `TC-R1-61-104`.
  - `legacy-d5.spec.ts`: `TC-R1-61-106`, `TC-R1-61-112` (the HTML of the redirect answer has no profile value; the `PUT` gives `401`).
  - `legacy-profile-a11y.spec.ts`: `TC-R1-61-108` (axe with the 4 tags on the 4 states, `en` and `bn`, the 2 themes: 0 violations; `aria-describedby` of each conditional field and error), `TC-R1-61-109` (keyboard only), `TC-R1-61-110` (`V390`, `V320`, `en` and `bn`, text size `A+`: `scrollWidth <= clientWidth`; each select and input has a height of 44 px or more; the confirmation select is under the state select), `TC-R1-61-111` (`lang="bn"` on the page; the 11 option names are the English names with `lang="en"`; the Bengali husband's name is complete).
- [ ] **Step 2: Run.** Run: `pnpm turbo run build --filter=portal`, then `cd apps/portal && npx playwright test --project=profile e2e/profile/legacy-personal.spec.ts` (then each other new spec, one at a time; then the 6 changed specs). Expected: PASS. A failure that shows a product defect: commit the spec as `test(red): ...`, then the repair.
- [ ] **Step 3: Commit.** `git commit -m "test(e2e): TC-R1-61-100 to -112 legacy fields in the profile"`

---

### Task 14 (e2e): The application form and the preview with `v2`

**Owns:** TC-R1-61-113 to -120, -131, -132. **Depends on:** Tasks 8, 9, 11, 13.

**Files:**

- Modify: `apps/portal/e2e/profile/drives/drives-world.ts` (new helper `publishV2(code)`: record and publish the committed `v2.json` of the drive in the e2e stack, in the same way as the stack makes version 1), `submit-world.ts` (`draftD4` and `draftD4s` take the version; the `v2` drafts answer the new required fields), `apply-world.ts`
- Create: `apps/portal/e2e/profile/drives/v2-form.spec.ts`, `v2-preview.spec.ts`, `v2-a11y.spec.ts`

- [ ] **Step 1: Write the specs.**
  - `v2-form.spec.ts`: `TC-R1-61-113` (4 and 19 options; the 2 fields come after `msp_to` in the DOM order; `required` errors on the 2 fields; with `msp` No the save body has no `msp_area` and no `msp_discipline`), `TC-R1-61-114` (the labels `Do you belong to the exempted category?` with its help text and `Registration and NCO no. issued by the labour department, Govt. of W.B. *`), `TC-R1-61-115`, `TC-R1-61-120` (a draft started before `publishV2`).
  - `v2-preview.spec.ts`: `TC-R1-61-117` (the notice names `Personal details` and `Education` with a link to the profile; no application number; after the profile is complete the submit shows the number), `TC-R1-61-118` (No: the text holds `I have not been subjected to`; Yes: `I have been subjected to`; neither holds `have / have not`; a version-1 draft shows the R1-16 text), `TC-R1-61-119` (`en`, then `bn`; each value of the test case is in the group; no Aadhaar value; after the submit, the stored `profileSnapshot`, read with SQL, has the same values), `TC-R1-61-131` (15 checkboxes, then 17, with the label texts of Task 11; the submit with 1 box not ticked shows the R1-16 checklist error on that box; `wbp_si_2024`: 13 checkboxes in the `S2` order).
  - `v2-a11y.spec.ts`: `TC-R1-61-116` (axe at `V1280` and `V390`, `en` and `bn`: 0 violations; no horizontal scroll at `V390`; each new `pick_list` and `yes_no` has the width of 1 column and `govt_organisation` the width of 2 columns at `V1280`; the Tab order is the field order), `TC-R1-61-132` (axe: 0 violations; each checkbox has its text as its accessible name; Tab reaches the 17 boxes in list order, then Submit; at `V390` each checkbox target is 44 x 44 px or more and no text is cut).
- [ ] **Step 2: Run.** Run: `pnpm turbo run build --filter=portal`, then `cd apps/portal && npx playwright test --project=profile e2e/profile/drives/v2-form.spec.ts` (then the 2 other new specs, then `preview.spec.ts`, `submit-flow.spec.ts`, `apply-form.spec.ts`, one at a time). Expected: PASS. A product defect: `test(red)` commit first, then the repair.
- [ ] **Step 3: Commit.** `git commit -m "test(e2e): TC-R1-61-113 to -120, -131, -132 v2 form, D5 submit, v2 checklist"`

---

### Task 15: Coverage, documents, roadmap, pull request

**Files:**

- Modify: `README.md`, `ROADMAP.md`

- [ ] **Step 1: Coverage.** Run `pnpm --filter <name> test` for `@prb/profile`, `@prb/drives`, `@prb/eligibility`, `@prb/application`, `@prb/ui`, `@prb/db`, `api`, `portal`, one at a time. The line coverage of each is 80 % or more. For a line with no test: write a failing test first, commit it as `test(red)`, then repair.
- [ ] **Step 2: Check the migration number.** `git fetch origin main && git ls-tree --name-only origin/main packages/db/migrations/central/`. If `main` has a file `0024_*` or a later number, rename this file to the next free number that sorts after each existing file, change each list of names, and run the tests of Task 2 again.
- [ ] **Step 3: README.** Add a section "Legacy fields (R1-61)": the new profile keys and their rules; `pendingSections` and rule D5 (start rule not changed; `409 profile_incomplete` at the submit); the migration `0024_profile_legacy_fields`; the `v2` drive files and the rule "a published version does not change"; the profile pseudo IDs of `previewChecklist`; the `_v2` declaration sets; the operator steps for a drive: `drive-config record drives/<code>/v2.json`, the publish with 2 persons, and the refresh of `v_application` with the new keys (P16); the log rule.
- [ ] **Step 4: ROADMAP.** Set the row R1-61: state `review`, the plan link, the PR link. Add the row of the known gap (L1). Add a note to the row R1-33 (operations): "after the publish of a new drive version, refresh `v_application` with the new form keys (`refreshFlatViews`); no operator command yet (R1-61 known limit)". Do not change another row.
- [ ] **Step 5: Static checks.** `pnpm lint && pnpm typecheck && pnpm format:check`. Commit: `git commit -m "docs: legacy fields in the README; R1-61 in review"`.
- [ ] **Step 6: PR body.** Use `.github/pull_request_template.md`. Include: the lead decisions L1, L2; the planner decisions P1 to P22; the list of the changed existing tests; the list of each new Bengali text for the translation review; the sections "Known gaps", "Design conflicts" and the changes to the test-case file; the note that no `v1` file changed (the 13 hashes).

---

## Test case map

| TC       | Task                 | TC            | Task                                        | TC            | Task |
| -------- | -------------------- | ------------- | ------------------------------------------- | ------------- | ---- |
| 01       | 1 (codes), 3 (names) | 53 to 64, 133 | 8                                           | 100 to 112    | 13   |
| 02       | 1 (codes), 3 (names) | 65 to 77      | 6                                           | 113 to 120    | 14   |
| 03       | 3                    | 78            | 12                                          | 121           | 9    |
| 04       | 6                    | 79 to 83      | 9                                           | 122           | 5    |
| 05       | 10                   | 84            | 7 (texts: 3)                                | 123           | 6    |
| 06 to 25 | 1                    | 85 to 89      | 10 (texts: 3)                               | 124, 126, 127 | 7    |
| 26       | 2                    | 34            | 7 (`buildDriveItem`), 8 (`newDraftFactsOf`) | 125           | 11   |
| 27 to 30 | 1                    | 35, 52        | 2                                           | 128 to 130    | 8    |
| 31 to 33 | 2                    | 36 to 51      | 4                                           | 131, 132      | 14   |

All 123 test cases have a task. The IDs 90 to 99 are not used.

## Design conflicts

1. **TC-R1-61-125 against TC-R1-61-66. Closed (owner answer 2026-12-16).** `v2` of the 2 constable drives gives `nco` the legacy label and a help text; TC-R1-61-66 has this 1 exception; the box text is `I belong to the exempted category: Yes` (P22).
2. **Revamp §9.2 rows 23a-b for `wbp_si_2024` (L1).** The legacy form sets the answer and the organisation `KP` for a departmental employee. The rule engine cannot express it. `S2` does not have the rule (known gap, new roadmap row).
3. **TC-R1-61-83 "`v_application` shows each as a column".** The view gets a column for a key only after `refreshFlatViews`. No product code or command calls it today. The test does the operator step (P16). **Closed (lead call 2026-12-16):** known limit; a note on the roadmap row R1-33.
4. **TC-R1-61-66 "the `choiceField` source".** There is no configuration key for it (L2, "no change to the configuration format"). The source is the presence of the field `criminal_case` (P13). So a drive file cannot select a different field for item (d). **Accepted (lead, 2026-12-16).**
5. **R1-16 P7 (the snapshot is the profile view without `aadhaar` and `completeSections`).** The view now has `pendingSections`. The snapshot does not get it (P9). This is an addition to the R1-16 rule, not a change of a stored key. **Accepted (lead, 2026-12-16).**
6. **Revamp §9.4.1 "The Bengali name is the English name until the translation review" against TC-R1-61-03, -71, -105, -111, -125 (Bengali text required).** This plan reads the rule as a rule for the option names only (religion, community, MSP). Each other new text gets a Bengali translation from the builder, and the PR lists it for the translation review. **Accepted (lead, 2026-12-16).**

## Open questions for the owner (for the PR body)

None. The 2 questions of the first version of this plan have an answer (2026-12-16): the label of `nco` (conflict 1) and the refresh of `v_application` (conflict 3).
