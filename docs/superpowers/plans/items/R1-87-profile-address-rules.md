# R1-87 Drive rules read the permanent district and subdivision of the profile: implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A drive file can name a list of master codes (districts and subdivisions) and a yes/no form field. The profile fills the field: `true` when the permanent district or the permanent subdivision of the profile is in the list. The candidate does not answer the field and cannot change it. A rule of the drive reads the field as each other field (owner answer EFR-Q10 of 2026-12-21: "Bengali is required unless the permanent address is in a hill area").

**Architecture:** The drive rules (`RuleConfig`, `@prb/rules`) get the optional key `profileAreas`. The rules parser checks its structure. The drive loader (`@prb/drives`) checks the field against the reserved profile fields and the edit window, and checks the codes against a set of master codes when the caller gives the set. `@prb/eligibility` gets 2 new profile facts (`permanentDistrictCode`, `permanentSubdivisionCode`) and makes the value in `driveValuesOf`; the precheck, `profileFormValues` and the engine need no new parameter. A submitted application gets the 2 facts from its profile snapshot. The texts of a rule on an area field show the master names; the API reads the names from the master tables through `@prb/profile` and gives them to `@prb/eligibility` and `@prb/application`. No migration. No new endpoint. No new audit action.

**Tech Stack:** TypeScript, NestJS (`apps/api`), Next.js (`apps/portal`), Kysely, PostgreSQL, Zod, Vitest (integration tests with the test containers of `@prb/testing`), Playwright, pino.

**Spec:** `docs/superpowers/specs/2026-12-05-prb-portal-design.md` (here "design") §6.2, §8.1, §8.2, §8.4, §8.6, §11.1 items 3 and 4, §11.4, §14, §16; the test cases `docs/superpowers/plans/items/R1-87-profile-address-rules.test-cases.md` (72 cases, TC-R1-87-01 to -72); the lead brief of 2026-12-21 (lead decisions 1 to 8).

---

## Global Constraints

The Global Constraints of `docs/superpowers/plans/2026-12-05-release-1-build-plan.md` apply. These lines are the ones that this item can break:

- Rules are data, not code. A rule contains no SQL text and no procedure name. The list of the hill subdivisions is a value of the drive file. No source file of a package or an app has a master code of the list (TC-R1-87-11).
- A module never reads the tables of another module. Only `@prb/profile` reads the master tables (`district`, `subdivision`). `apps/api/src/drives` has no SQL text and no import of `kysely` (TC-R1-13-31).
- `@prb/drives` and `@prb/rules` do not use the database and import no Node module (TC-R1-10-07; they run in the browser).
- No dynamic SQL from user input. All queries use parameters.
- Each endpoint checks the login and the permission on the server. This item adds no endpoint. The 3 candidate endpoints that show the new value need a candidate session; they have no other permission (TC-R1-87-66).
- Every data change writes to the audit log, in the same transaction. This item adds no new kind of data change (TC-R1-87-69).
- Error responses show no technical detail and no value of the request.
- Test data is synthetic. No connection to a legacy database.

Rules of this item:

- **Never log a candidate value.** No log line has the district code, the subdivision code, the police station code, a name text of the address or the value of the area field of a candidate (TC-R1-87-68). `onTextError` gets only the rule ID.
- **The files of `drives/` do not change.** No task opens a file under `drives/` for writing. Their check, their candidate runs and their report files give the same results (TC-R1-87-43, -44, -45).
- **No migration.** The rules are JSON text in `drive_config_version.content`. `prb_app` already has `select` on `district` and `subdivision` (central migration `0008`).
- **Do not change** `.github/workflows/ci.yml`, an existing migration or an existing text key. A new text is a new key. English and Bengali only. Each new Bengali text is a draft; the PR body lists it.
- **TDD (`docs/process/delivery.md` §2 step 4).** In each task: the failing tests first, a run that shows the failure, a commit `test(red): <the test case IDs>`, then the code, a run that passes, a second commit. The name of each test starts with its test case ID (`TC-R1-87-NN ...`). A test of a planner decision that has no test case starts with `R1-87 P<n>`. End each commit message with the trailer lines of the lead brief.
- **Guard tests.** Some test cases must pass before and after the code (for example "the existing drives give the same results"). The plan marks them "guard". Put them in the `test(red)` commit of their task. List each guard test in the PR body as a TDD gap.
- **Low-resource PC.** Run only the command that the step gives. Run the integration and e2e commands one at a time. Do not run `pnpm test` at the root before Task 10.

## Review Focus

No Review Focus line of the build plan names R1-87. 1 line applies to the new texts, and tests of this plan pin it:

- Line 4 ("forms and PDFs show Bengali text correctly"): TC-R1-87-47 in Task 7 (the `bn` text has the `nameBn` values, in NFC, character for character) and TC-R1-87-71 in Task 9 (the drive card in Bengali, with the screenshot check of R1-14).

## Lead decisions (from the brief)

- **L1.** The form is the optional list `profileAreas` in the drive rules, plus a yes/no form field that the profile fills.
- **L2.** An address in another state gives `false`. No permanent address gives no key (the engine gives `unknown`).
- **L3.** A master code that is not active is a known code.
- **L4.** The field is in `fromProfile` (read-only, "From your profile."). A body value for it is refused with `from_profile`. A submitted application uses its snapshot.
- **L5.** The text of a rule names the districts and subdivisions by their master names (English and Bengali), not by codes. A missing name gives the generic text (P7 of R1-13).
- **L6.** The files `drives/*/v*.json` and their candidate and report files do not change.
- **L7.** No migration. Never log a candidate value.
- **L8.** No change to `ci.yml`, to an existing migration or to an existing text key.

## Decisions of the planner

- **P1. The key and its limits.** `RuleConfig.profileAreas?: ProfileArea[]`, with `ProfileArea = { field: string; districts: string[]; subdivisions: string[] }`. All 3 keys of an entry are necessary. A file writes an empty list as `[]`. The limit `L` of the test-case file is `MAX_LIST` = `200`, for the entries of `profileAreas` and for each code list (the masters have 23 districts and 68 subdivisions). A code is a JSON text; the parser does not check its form (TC-R1-87-26 and -41 want `unknown_code` for a text of a wrong form, not `invalid_value`). The parser adds no default: a file with no key stays a file with no key, so the canonical text and the content hash of each existing version do not change.
- **P2. The value.** `ProfileFacts` gets the 2 required keys `permanentDistrictCode: string | null` and `permanentSubdivisionCode: string | null`. They are required, not optional, so the compiler finds each place that makes a `ProfileFacts` (for example `packages/documents/src/jobs/pdf-job.ts`). For each entry of `profileAreas`, in order:
  1. The state is not `WEST_BENGAL_STATE_CODE`: the value is `false`. (The masters have only West Bengal districts and subdivisions.)
  2. The district code is in `districts`, or the subdivision code is in `subdivisions`: `true`.
  3. A list that is not empty has a `null` code of the profile (`districts` not empty and the district code `null`, or `subdivisions` not empty and the subdivision code `null`): no key. The engine then gives `unknown`; it does not guess.
  4. Else `false`.

  Step 3 is the "no permanent address" form of lead decision L2. `ProfileFacts` always has a state, so the facts of TC-R1-87-07 have the state `IN-WB` and 2 `null` codes. Through the API this form cannot occur today: a profile with no address is `profile_incomplete`, and `readAddressMasters` gives the 3 master rows of each West Bengal address. It is a guard for a stored snapshot of another shape.

- **P3. The master-code check: 1 pure function, 2 callers.** `@prb/drives` gets `checkAreaCodes(rules, codes)` and the option `areaCodes` of `loadDriveConfig` and `loadDriveConfigText`. With the option, each code that is not in the set gives `unknown_code`. With no option, the loader checks the structure only. Reason: `@prb/drives` has no masters and no database, and it runs in the browser. The callers that give the set are the 2 gates of a drive file:
  - `drive-config check` (and each test that loads a file of `drives/`): the set comes from the file `masters/v1.json`. This is the check that CI runs. It makes no database call (TC-R1-87-41, -42).
  - `drive-config record`: the set comes from the master tables of `prb_central`, after the login check and before the drive database is made. Reason: the master tables are the lists that the profile uses; they can be older or newer than the file. `record` with the migration login is the only way to put a version into `drive_config_version` (TC-R1-10-46), so no version with an unknown code can go live.

  The read of a recorded version (`readConfigVersion`, the publish store) gives no set: the version passed the check at `record`, the loader of the masters never deletes a row, and a code that is not active is a known code (L3).

- **P4. The master read.** `@prb/profile` gets `listAreaMasters(db)`: each row of `district` and `subdivision` (active or not), with `code`, `nameEn`, `nameBn`, ordered by `code`. 91 rows today. `record` uses the codes; the drive list and the draft view use the names. The API reads it 1 time for each request, and only when a drive of the request has `profileAreas`.
- **P5. Reserved fields.** An area field cannot be a field with another source. The rules parser gives `unknown_field`, `not_yes_no` and `duplicate`. The drive loader gives `reserved_id` for the IDs of the new constant `AREA_RESERVED_FIELDS` of `@prb/drives` (`gender`, `category`, `domicile_state`, `ews`, `service_group`, `nco`, `msp`, `departmental`) and for `rules.age.birthDateField`. `@prb/drives` cannot import `@prb/eligibility` (the dependency goes the other way), so a test of `@prb/eligibility` compares the constant with `PROFILE_FIELDS` and `NO_CLAIM_VALUES`, as for `EDIT_PROFILE_FIELDS`. The loader reads the raw rules for this check, so `reserved_id` also shows when the parser gives `not_yes_no` for the same field (TC-R1-87-29).
- **P6. An area field never comes from a body or from an old stored value.** `checkSection` refuses a body key of an area field with `from_profile`, also when `profile.fromProfile` does not have it (TC-R1-87-50). The merge takes the value of an area field only from `profile.values`; a stored value of an area field with no profile value is removed. `profileFormValues` does not change: an area field with a value is in `values` and `fromProfile`, after the keys of R1-14.
- **P7. Edit window.** An area field in `editWindow.fields` gives `from_profile` at `editWindow.fields[n]` (TC-R1-87-39). So `editedProfileValues` never moves an area field out of `fromProfile`, and the edit check uses the value of the snapshot (TC-R1-87-61).
- **P8. Texts.** 4 new templates in `packages/eligibility/src/templates.ts` (new keys only):

  | Key                 | `en`                                   | `bn` (draft)                       |
  | ------------------- | -------------------------------------- | ---------------------------------- |
  | `area_in`           | `Permanent address is in {places}`     | `স্থায়ী ঠিকানা {places}-এর মধ্যে`    |
  | `area_not_in`       | `Permanent address is not in {places}` | `স্থায়ী ঠিকানা {places}-এর মধ্যে নয়` |
  | `area_districts`    | `the district {names}`                 | `{names} জেলা`                     |
  | `area_subdivisions` | `the subdivision {names}`              | `{names} মহকুমা`                    |

  `{names}` is the list of the master names in the order of the file, joined with the template `or` (`or`, `বা`). `{places}` is the district part, then the subdivision part, joined with the template `or`; a part with an empty list is left out. The words "district" and "subdivision" are necessary: the district `8` and the subdivision `55` have the same name `Darjeeling`, and a candidate from the Siliguri subdivision of the Darjeeling district must not read the rule as an exemption. A condition on an area field gets these texts: `is_true` and `eq true` and `ne false` give `area_in`; `not` of `is_true`, `eq false` and `ne true` give `area_not_in`. Each other operator on an area field keeps its text of today (the label of the field, no code). The text never shows a code and never the field ID. For the drive `efr_test` the English text of `bengali_required` is: `If Permanent address is not in the subdivision Darjeeling or Kurseong Sub-Division or Kalimpong Sub-Division or Mirik, then Can read and write Bengali is Yes`.

- **P9. Names.** `ruleText(rules, ruleId, areaNames?)`, `buildDriveItem(drive, profile, window, onTextError?, areaNames?)` and the input key `areaNames?` of `buildDraftView`. `AreaNames = { districts: ReadonlyMap<string, LocalText>; subdivisions: ReadonlyMap<string, LocalText> }`. A rule with an area condition and no name for a code (or no `areaNames`) throws `RuleTextError` with the new cause `unknown_area`; the callers give the generic text and call `onTextError(ruleId)` (existing P7 path). The application PDF job gives no names: the PDF templates print no rule text.
- **P10. Fixtures.** The unit tests use the drive `efr_test` of the test-case file, from the new file `packages/drives/test/fixtures/efr_test/v1.json` (not under `drives/`). The integration and e2e tests use the same rules in the drive `t_efr_2024`: the worlds remove only drives `t_*`, and they use the window of `wbp_cons_2024` v1 with the clock `T1` (2024-03-10). The age rule of the fixture keeps the reference date `2027-01-01`; it does not use the clock. The fixture has `perm_district` and `perm_police_station` in `previewChecklist`, so the checklist digest changes when the permanent address changes (TC-R1-87-59 wants `409 profile_changed` first). The master rows of the fixture table are added to the test masters `M0` in the world of the item; the file `packages/profile/test/fixtures/masters-test.json` does not change.

## Changes to the test-case file

Make these edits in `R1-87-profile-address-rules.test-cases.md` in Task 10 and list each one (old -> new) in the PR body. The behaviour does not change.

1. TC-R1-87-07 Given: "facts with no permanent district and no permanent subdivision" -> "facts with the state `IN-WB`, the district code `null` and the subdivision code `null`" (P2).
2. TC-R1-87-23 to -26, -29, -41 When: `loadDriveConfig(bytes, path)` -> `loadDriveConfig(bytes, path, { areaCodes })` with the codes of `masters/v1.json`. TC-R1-87-40 When: `loadDriveConfigText(text)` -> `loadDriveConfigText(text, { areaCodes })` (P3).
3. TC-R1-87-27 Given: "`efr_test` with `hill_area` of type ..." -> "`efr_test` without the rule `bengali_required`, with `hill_area` of type ...". Reason: `is_true` on a field that is not yes/no gives its own error `invalid_value` at the `op` of the rule, so "only this error" is not possible with the rule.
4. TC-R1-87-28 Then: the error has `params: { field: 'hill_areas' }` (the existing form of `unknown_field`).
5. TC-R1-87-29 Then: add "for `gender`, `category`, `domicile_state` and `birth_date` the list also has `not_yes_no` at the same path".
6. TC-R1-87-42 When: "The check with this masters file" -> `runCheck(file, root, io, mastersFile)` of `@prb/drive-config`.
7. TC-R1-87-46 to -48 When: `ruleText(rules, ruleId, areaNames)`. Then: the names come after the words `the subdivision` or `the district` (P8).
8. TC-R1-87-49 When: `buildDriveItem(drive, profile, window, onTextError, areaNames)`.
9. TC-R1-87-51 to -64, -66 to -72 Given: the drive `efr_test` -> the drive `t_efr_2024` with the rules of `efr_test`, the window of `wbp_cons_2024` v1 and the clock `T1` (P10).
10. TC-R1-87-65 Level: `integration` -> `unit`. When: "The re-check of the submitted applications against v2" -> "`effectiveValues(v2 rules, values stored under v1, profileFormValues(snapshotFactsOf(snapshot), v2 rules))`". The integration part waits for the application port (see "Design conflicts", DC1).
11. "Assumed form of the drive file": `L` = `200`; the 3 keys of an entry are necessary.

## File structure

| Area                                      | Files                                                                                                                                                                  |
| ----------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `packages/rules/src/`                     | Modify `types.ts`, `schema.ts`, `references.ts`, `index.ts`                                                                                                            |
| `packages/drives/src/`                    | Create `profile-areas.ts`; modify `loader.ts`, `runner.ts`, `index.ts`                                                                                                 |
| `packages/drives/test/fixtures/efr_test/` | Create `v1.json`                                                                                                                                                       |
| `packages/profile/src/`                   | Modify `masters/store.ts`, `index.ts`                                                                                                                                  |
| `packages/drive-config/`                  | Modify `package.json` (add `@prb/profile`), `src/files.ts`, `src/check-command.ts`, `src/record.ts`                                                                    |
| `packages/eligibility/src/`               | Modify `mapping.ts`, `item.ts`, `texts.ts`, `templates.ts`, `index.ts`                                                                                                 |
| `packages/application/src/`               | Modify `check.ts`, `merge.ts`, `view.ts`                                                                                                                               |
| `packages/documents/src/`                 | Modify `jobs/pdf-job.ts`, `test-support/seed.ts`, `test-support/legacy-seed.ts` (the 2 new facts)                                                                      |
| `apps/api/src/`                           | Modify `drives/profile-input.ts`, `drives/drive-list.service.ts`, `application/snapshot.ts`, `application/application-draft.service.ts`; create `drives/area-names.ts` |
| `apps/portal/`                            | No product file (the form shows each field of `view.fromProfile` read-only). New e2e files only.                                                                       |
| Docs                                      | Modify `README.md` (the key `profileAreas`, the masters file of `drive-config check`, the check of `record`)                                                           |
| Tests                                     | New files that each task names; changed existing tests in Tasks 4 and 5                                                                                                |

## Commands

```bash
# 1 test file of 1 package
pnpm --filter @prb/rules exec vitest run test/<file>
pnpm --filter @prb/drives exec vitest run test/<file>
pnpm --filter @prb/profile exec vitest run test/<file>
pnpm --filter @prb/drive-config exec vitest run test/<file>
pnpm --filter @prb/eligibility exec vitest run test/<file>
pnpm --filter @prb/application exec vitest run test/<file>
pnpm --filter @prb/repo-tests exec vitest run src/<file>
pnpm --filter api exec vitest run test/<file>

# A package that another package imports is built before the test of the importer
pnpm turbo run build --filter=<name>

# e2e of the portal (project "profile"). Build first.
pnpm turbo run build --filter=portal
cd apps/portal && npx playwright test --project=profile e2e/profile/<spec>

# Static checks of the changed packages
pnpm --filter <name> lint && pnpm --filter <name> typecheck && pnpm format:check
```

## Task order

```
Task 1 (parser) ─> Task 2 (loader) ─┬─> Task 4 (check, record)
Task 3 (master read) ───────────────┘
Task 2 ─> Task 5 (value, facts, API) ─┬─> Task 6 (body merge)
                                      └─> Task 7 (texts) ─> Task 8 (API names, logs, audit) ─> Task 9 (e2e) ─> Task 10
```

Tasks 1 and 3 have no shared file and can run at the same time. Task 4 needs Tasks 2 and 3. Tasks 6 and 7 change different files and can run at the same time after Task 5. Task 8 needs Tasks 3 and 7. Run the integration and e2e tasks one at a time.

## The fixture drive `efr_test`

Task 1 makes `packages/drives/test/fixtures/efr_test/v1.json`. Start from a copy of `drives/wbp_cons_2024/v1.json` and change only these keys (keep `names`, `opensAt`, `closesAt`, the upload rules and each other fact):

- `driveCode`: `efr_test`; `version`: `1`; `ageReferenceDate`: `2027-01-01`;
- `editWindow`: remove the key (a test that needs an edit window adds it);
- `esahaj`: `{ "enabled": false, "chargePaise": 0 }` (if `checkFacts` refuses `0`, keep the charge of the copy; the fee rows have only the channel `online`);
- `previewChecklist`: `["name", "birth_date", "gender", "category", "perm_district", "perm_police_station"]`;
- `rules`: the object below.

```json
{
  "schemaVersion": 1,
  "version": "efr_test.v1",
  "form": {
    "sections": [{ "id": "personal", "title": { "en": "Personal details", "bn": "ব্যক্তিগত তথ্য" } }],
    "fields": [
      {
        "id": "birth_date",
        "section": "personal",
        "type": "date",
        "required": true,
        "label": { "en": "Date of birth", "bn": "জন্ম তারিখ" }
      },
      {
        "id": "gender",
        "section": "personal",
        "type": "pick_list",
        "required": true,
        "label": { "en": "Gender", "bn": "লিঙ্গ" },
        "options": [{ "code": "M", "label": { "en": "Male", "bn": "পুরুষ" } }]
      },
      {
        "id": "category",
        "section": "personal",
        "type": "pick_list",
        "required": true,
        "label": { "en": "Category", "bn": "শ্রেণি" },
        "options": [
          { "code": "G", "label": { "en": "Unreserved", "bn": "অসংরক্ষিত" } },
          { "code": "O", "label": { "en": "OBC", "bn": "ওবিসি" } },
          { "code": "C", "label": { "en": "SC", "bn": "তফসিলি জাতি" } },
          { "code": "T", "label": { "en": "ST", "bn": "তফসিলি উপজাতি" } }
        ]
      },
      {
        "id": "domicile_state",
        "section": "personal",
        "type": "pick_list",
        "required": true,
        "label": { "en": "State of domicile", "bn": "বাসস্থানের রাজ্য" },
        "options": [
          { "code": "36", "label": { "en": "West Bengal", "bn": "পশ্চিমবঙ্গ" } },
          { "code": "10", "label": { "en": "Another state", "bn": "অন্য রাজ্য" } }
        ]
      },
      {
        "id": "bengali",
        "section": "personal",
        "type": "yes_no",
        "required": true,
        "label": { "en": "Can read and write Bengali", "bn": "বাংলা পড়তে ও লিখতে পারেন" }
      },
      {
        "id": "hill_area",
        "section": "personal",
        "type": "yes_no",
        "required": true,
        "label": { "en": "Permanent address in a hill area", "bn": "স্থায়ী ঠিকানা পার্বত্য এলাকায়" }
      }
    ],
    "crossFieldRules": []
  },
  "eligibility": {
    "rules": [
      {
        "id": "bengali_required",
        "kind": "condition",
        "when": { "op": "not", "of": { "op": "is_true", "field": "hill_area" } },
        "check": { "op": "is_true", "field": "bengali" }
      }
    ]
  },
  "age": {
    "birthDateField": "birth_date",
    "referenceDate": "2027-01-01",
    "bands": [{ "id": "all", "minYears": 18, "maxYears": 35 }]
  },
  "fee": {
    "rows": [
      { "id": "no_fee", "applicationFee": 0, "processingCharge": 0, "channels": { "online": 0 } }
    ]
  },
  "documents": [],
  "profileAreas": [
    { "field": "hill_area", "districts": [], "subdivisions": ["55", "56", "58", "68"] }
  ]
}
```

The Bengali labels of the fixture are test data, not texts of the product.

Test support (Task 1 makes the first 2; a later task that needs the fixture in another package reads the file with a relative URL, as `packages/eligibility/test/support/drives.ts` reads `drives/`):

```ts
// packages/drives/test/support/efr.ts
export function efrConfig(
  edit?: (config: Record<string, unknown>) => void,
): Record<string, unknown>; // a new copy
export function efrBytes(edit?: (config: Record<string, unknown>) => void): Uint8Array;
export const EFR_PATH = 'efr_test/v1.json';
/** The district and subdivision codes of masters/v1.json (JSON.parse of the file; no import of @prb/profile). */
export function masterCodes(): { districts: Set<string>; subdivisions: Set<string> };
```

The profile facts of the fixture table, for the unit tests (Task 5 makes them in `packages/eligibility/test/support/areas.ts`):

| Name       | `permanentStateCode` | `permanentDistrictCode` | `permanentSubdivisionCode` |
| ---------- | -------------------- | ----------------------- | -------------------------- |
| `P_HILL`   | `IN-WB`              | `8`                     | `55`                       |
| `P_KURS`   | `IN-WB`              | `8`                     | `56`                       |
| `P_KALIM`  | `IN-WB`              | `22`                    | `58`                       |
| `P_MIRIK`  | `IN-WB`              | `8`                     | `68`                       |
| `P_PLAIN`  | `IN-WB`              | `8`                     | `57`                       |
| `P_PS55`   | `IN-WB`              | `1`                     | `6`                        |
| `P_OTHER`  | `IN-AS`              | `null`                  | `null`                     |
| `P_NOADDR` | `IN-WB`              | `null`                  | `null`                     |

Each has `dateOfBirth` `2000-06-15`, `gender` `male`, `category` `UR`.

---

### Task 1: `@prb/rules`: the key `profileAreas` and its structure check

**Owns:** TC-R1-87-16, -17, -19, -21, -22, -27, -28, -30 to -38. **Depends on:** nothing. **Parallel with:** Task 3.

**Files:**

- Modify: `packages/rules/src/types.ts`, `schema.ts`, `references.ts`, `index.ts`
- Create: `packages/drives/test/fixtures/efr_test/v1.json`, `packages/drives/test/support/efr.ts`
- Test: create `packages/rules/test/profile-areas.unit.test.ts`, `packages/drives/test/profile-areas-file.unit.test.ts`, `packages/drives/test/profile-areas-engine.unit.test.ts`

**Interfaces:**

```ts
// packages/rules/src/types.ts
/** A list of master codes whose result fills a yes/no field from the permanent address (R1-87). */
export interface ProfileArea {
  /** The ID of a yes_no field of `form.fields`. */
  field: string;
  /** District codes of the masters. No repeat. */
  districts: string[];
  /** Subdivision codes of the masters. No repeat. */
  subdivisions: string[];
}
export interface RuleConfig {
  // ... the keys of today
  /** Optional. A file with no key has no area. */
  profileAreas?: ProfileArea[];
}

// packages/rules/src/schema.ts
const ROOT_KEYS = [, /* the keys of today */ 'profileAreas'];
const AREA_KEYS = ['field', 'districts', 'subdivisions'];
function checkProfileAreas(root: SnapObject, state: SchemaState): void; // called from checkRoot, after checkDocuments

// packages/rules/src/references.ts
function checkProfileAreaFields(root: SnapObject, index: FieldIndex, state: SchemaState): void; // called from checkReferences, after checkAge
```

The errors, with their exact paths (the paths of `parseRuleConfig` have no prefix `rules.`; the loader adds it):

| Fault                                                     | Path                        | Code            | Params            |
| --------------------------------------------------------- | --------------------------- | --------------- | ----------------- |
| `profileAreas` is not a list                              | `profileAreas`              | `invalid_value` | `{}`              |
| more than 200 entries                                     | `profileAreas`              | `too_large`     | `{ max: 200 }`    |
| an entry is not an object                                 | `profileAreas[i]`           | `invalid_value` | `{}`              |
| a key that is not in `AREA_KEYS`                          | `profileAreas[i].<key>`     | `unknown_key`   | `{}`              |
| `field` is absent or has not the form of a field ID       | `profileAreas[i].field`     | `invalid_value` | `{}`              |
| `districts` or `subdivisions` is absent or not a list     | `profileAreas[i].<list>`    | `invalid_value` | `{}`              |
| a list with more than 200 entries (no error for an entry) | `profileAreas[i].<list>`    | `too_large`     | `{ max: 200 }`    |
| an entry of a list is not a text                          | `profileAreas[i].<list>[j]` | `invalid_value` | `{}`              |
| a code that is in the same list before                    | `profileAreas[i].<list>[j]` | `duplicate`     | `{}`              |
| the 2 lists are valid lists and both are empty            | `profileAreas[i]`           | `empty_area`    | `{}`              |
| the field is not in `form.fields`                         | `profileAreas[i].field`     | `unknown_field` | `{ field: <id> }` |
| the field has a valid type that is not `yes_no`           | `profileAreas[i].field`     | `not_yes_no`    | `{}`              |
| the field is the field of an entry before                 | `profileAreas[i].field`     | `duplicate`     | `{}`              |

Rules of the check: use `asList(node, path, errors, 0, MAX_LIST)`, `asObject`, `leaf.checkKeys`, `leaf.fieldId` and `lookup` of the existing code. 1 fault gives 1 error: an entry with a duplicate field gets no second check of that field; a list with a fault gives no `empty_area`. A code is any JSON text (P1). The reference pass reads the list with `listAt(root, 'profileAreas', MAX_LIST)`, so a list that is too long gives no second error.

- [ ] **Step 1: Make the fixture and the test support.** Create `packages/drives/test/fixtures/efr_test/v1.json` and `packages/drives/test/support/efr.ts` as "The fixture drive `efr_test`" says.

- [ ] **Step 2: Write the failing tests of the parser** in `packages/rules/test/profile-areas.unit.test.ts`. Use the smallest valid configuration of `packages/rules/test/support/fixtures.ts` with 1 yes_no field `hill_area` added. 1 test for each row of the error table (name `R1-87 P1 <fault>`), each with `expect(result).toStrictEqual({ ok: false, errors: [{ path, code, params }] })`. Also:
  - `R1-87 P1 a configuration with profileAreas is frozen`: `result.ok` is `true`, `result.config.profileAreas` equals the input list, and `Object.isFrozen(result.config.profileAreas?.[0]?.subdivisions)` is `true`.
  - `R1-87 P1 a configuration with no profileAreas has no key`: `Object.hasOwn(result.config, 'profileAreas')` is `false`.

- [ ] **Step 3: Write the failing tests of the file** in `packages/drives/test/profile-areas-file.unit.test.ts`. Each test loads `efrBytes(edit)` with `loadDriveConfig(bytes, EFR_PATH)` (no option in this task). "Only this error" is `expect(result).toStrictEqual({ ok: false, errors: [<the error>] })`.
  - `TC-R1-87-22`: the fixture gives `ok: true`; `result.rules.profileAreas` equals `[{ field: 'hill_area', districts: [], subdivisions: ['55', '56', '58', '68'] }]`; it is frozen.
  - `TC-R1-87-27` (`it.each` on `pick_list` with the options `Y` and `N`, `text`, `date`, `number`; the rule `bengali_required` is removed): only `{ path: 'rules.profileAreas[0].field', code: 'not_yes_no', params: {} }`.
  - `TC-R1-87-28`: `field: 'hill_areas'` gives only `{ path: 'rules.profileAreas[0].field', code: 'unknown_field', params: { field: 'hill_areas' } }`.
  - `TC-R1-87-30`: 2 entries with `field: 'hill_area'` give only `{ path: 'rules.profileAreas[1].field', code: 'duplicate', params: {} }`.
  - `TC-R1-87-31`: `districts: []` and `subdivisions: []` give only `{ path: 'rules.profileAreas[0]', code: 'empty_area', params: {} }`.
  - `TC-R1-87-32`: `{ districts: [], subdivisions: ['55'] }` and `{ districts: ['8'], subdivisions: [] }` both give `ok: true`.
  - `TC-R1-87-33`: `subdivisions: ['55', '56', '55']` gives only `{ path: 'rules.profileAreas[0].subdivisions[2]', code: 'duplicate', params: {} }`.
  - `TC-R1-87-34`: (a) `subdivisions` with the 68 subdivision codes of `masterCodes()` gives `ok: true`; (b) a list with 201 different texts gives only `{ path: 'rules.profileAreas[0].subdivisions', code: 'too_large', params: { max: 200 } }`.
  - `TC-R1-87-35`: 201 entries (each with its own yes_no field `area_<n>` that the test adds to the form) give only `{ path: 'rules.profileAreas', code: 'too_large', params: { max: 200 } }`.
  - `TC-R1-87-36`: the key `note: 'hill'` gives only `{ path: 'rules.profileAreas[0].note', code: 'unknown_key', params: {} }`; a key `rules.profileArea` next to `rules.profileAreas` gives only `{ path: 'rules.profileArea', code: 'unknown_key', params: {} }`.
  - `TC-R1-87-37` (`it.each`): `profileAreas: {}`, `profileAreas: ['hill_area']`, an entry without `subdivisions`, `subdivisions: [55]`, `field: 7` give only `invalid_value` at `rules.profileAreas`, `rules.profileAreas[0]`, `rules.profileAreas[0].subdivisions`, `rules.profileAreas[0].subdivisions[0]`, `rules.profileAreas[0].field`.
  - `TC-R1-87-38`: `profileAreas: []` gives `ok: true`; the fixture with the key `profileAreas` removed (and the rule removed) gives `ok: true`. (The `driveValuesOf` part of this case is in Task 5.)

- [ ] **Step 4: Write the failing tests of the engine** in `packages/drives/test/profile-areas-engine.unit.test.ts`. Load the fixture with `loadDriveConfig`; call `evaluateCandidate(rules, 'c1', values)` of `@prb/drives`. The base values are `{ birth_date: '2000-06-15', gender: 'M', category: 'G', domicile_state: '36' }`.
  - `TC-R1-87-16`: with `hill_area: true, bengali: false`: `failedRules` is `[]`, `overall` is `'eligible'`, and `rules` has no entry `bengali_required`.
  - `TC-R1-87-17`: with `hill_area: false, bengali: false`: the rule `bengali_required` has the outcome `does_not_meet` and `overall` is `'not_eligible'`; with `bengali: true`: the outcome `meets` and `overall` `'eligible'`.
  - `TC-R1-87-19`: with `bengali: false` and no key `hill_area`: the rule `bengali_required` has the outcome `unknown`; `overall` is `'unknown'`.
  - `TC-R1-87-21`: the fixture with the document `{ id: 'hill_certificate', label: {...}, requiredIf: { op: 'is_true', field: 'hill_area' } }`: with `hill_area: true` `requiredDocuments` is `['hill_certificate']`; with `hill_area: false` it is `[]`.

- [ ] **Step 5: Run the tests and see them fail.**

  Run: `pnpm --filter @prb/rules exec vitest run test/profile-areas.unit.test.ts`, then `pnpm turbo run build --filter=@prb/rules && pnpm --filter @prb/drives exec vitest run test/profile-areas-file.unit.test.ts test/profile-areas-engine.unit.test.ts`
  Expected: FAIL. Each load gives `{ path: 'rules.profileAreas', code: 'unknown_key' }` (the parser tests: `profileAreas`, `unknown_key`).

- [ ] **Step 6: Commit the red tests.** `test(red): TC-R1-87-16, -17, -19, -21, -22, -27, -28, -30 to -38`

- [ ] **Step 7: Write the code.** Add `ProfileArea` and `RuleConfig.profileAreas` to `types.ts` and export `ProfileArea` from `index.ts`. Add `'profileAreas'` to `ROOT_KEYS`, `AREA_KEYS`, and `checkProfileAreas` (structure) in `schema.ts`. Add `checkProfileAreaFields` (field, type, duplicate field) in `references.ts`. When `root.profileAreas` is `undefined`, both functions return at once.

- [ ] **Step 8: Run the tests and see them pass.**

  Run: `pnpm --filter @prb/rules exec vitest run test/profile-areas.unit.test.ts test/schema.unit.test.ts test/references.unit.test.ts`, then `pnpm turbo run build --filter=@prb/rules && pnpm --filter @prb/drives exec vitest run test/profile-areas-file.unit.test.ts test/profile-areas-engine.unit.test.ts`
  Expected: PASS.

- [ ] **Step 9: Run all tests of `@prb/rules` (coverage 95 %) and commit.**

  Run: `pnpm --filter @prb/rules test`
  Expected: PASS, line coverage 95 % or more. Also run `pnpm --filter @prb/rules exec vitest run --config vitest.vectors.config.ts` (the vectors of the browser suite must not change).
  Commit: `feat(rules): optional profileAreas list in the drive rules (R1-87)`

---

### Task 2: `@prb/drives`: reserved fields, edit window, master-code check

**Owns:** TC-R1-87-23 to -26, -29, -39, -40, -41, -43 (guard). **Depends on:** Task 1.

**Files:**

- Create: `packages/drives/src/profile-areas.ts`
- Modify: `packages/drives/src/loader.ts`, `runner.ts`, `index.ts`
- Test: create `packages/drives/test/profile-areas-loader.unit.test.ts`, `packages/drives/test/profile-areas-existing.unit.test.ts`

**Interfaces:**

```ts
// packages/drives/src/profile-areas.ts (no Node import, no database)
/** The district and subdivision codes of the masters. A code that is not active is in the set. */
export interface AreaCodes {
  districts: ReadonlySet<string>;
  subdivisions: ReadonlySet<string>;
}
/** The form fields that have another source: the values of PROFILE_FIELDS and the keys of
 *  NO_CLAIM_VALUES of @prb/eligibility (a test of that package compares them). */
export const AREA_RESERVED_FIELDS: readonly string[] = [
  'gender',
  'category',
  'domicile_state',
  'ews',
  'service_group',
  'nco',
  'msp',
  'departmental',
];
/** The field IDs of `rules.profileAreas`, in order. */
export function areaFieldsOf(rules: RuleConfig): string[];
/**
 * `unknown_code` for each code of `rules.profileAreas` that is not in `codes`. The path has the
 * prefix `rules.`; params `{ value }` when the text has 64 UTF-16 units or less, else `{}`. The
 * compare is exact text: no trim, no number form, no name. Pure. Never throws.
 */
export function checkAreaCodes(rules: RuleConfig, codes: AreaCodes): RuleError[];

// packages/drives/src/loader.ts
export interface LoadOptions {
  /** With the set, each code of `profileAreas` must be in it. With no set, no code is checked. */
  areaCodes?: AreaCodes;
}
export function loadDriveConfig(
  bytes: Uint8Array,
  filePath: string,
  options?: LoadOptions,
): DriveConfigResult;
export function loadDriveConfigText(text: string, options?: LoadOptions): DriveConfigResult;

// packages/drives/src/runner.ts
export interface DriveFiles {
  // ... the keys of today
  /** Passed to loadDriveConfig. */
  areaCodes?: AreaCodes;
}
```

`index.ts` exports `AREA_RESERVED_FIELDS`, `areaFieldsOf`, `checkAreaCodes` and the types `AreaCodes`, `LoadOptions`.

The new checks of `checkRules` in `loader.ts`:

1. **Reserved field** (on the raw `rules` object, as `checkSectionIds`, so it also runs when the parser gives errors; skip it when `profileAreas` is not a list of 200 entries or less): an entry whose `field` is a text of `AREA_RESERVED_FIELDS`, or the text of `rules.age.birthDateField`, gives `{ path: 'rules.profileAreas[i].field', code: 'reserved_id', params: { id: <field> } }`.
2. **Edit window** (in `checkEditFields`, after the `identity_field` branch): an entry of `editWindow.fields` that is in `areaFieldsOf(rules)` gives `{ path: 'editWindow.fields[n]', code: 'from_profile', params: {} }`. The entry is not added to `listed`.
3. **Master codes** (only when the parser accepts the rules and `options.areaCodes` is given): add each error of `checkAreaCodes(config, options.areaCodes)`.

- [ ] **Step 1: Write the failing tests** in `packages/drives/test/profile-areas-loader.unit.test.ts`. `CODES = masterCodes()` of the test support. "Only this error" is a `toStrictEqual` on the whole result.
  - `TC-R1-87-23`: `subdivisions: ['55', '999']` with `{ areaCodes: CODES }` gives only `{ path: 'rules.profileAreas[0].subdivisions[1]', code: 'unknown_code', params: { value: '999' } }`.
  - `TC-R1-87-24`: `districts: ['24']` gives only `{ path: 'rules.profileAreas[0].districts[0]', code: 'unknown_code', params: { value: '24' } }`.
  - `TC-R1-87-25`: `districts: ['55'], subdivisions: []` gives `unknown_code` at `rules.profileAreas[0].districts[0]`; `subdivisions: ['427']` gives `unknown_code` at `rules.profileAreas[0].subdivisions[0]`.
  - `TC-R1-87-26` (`it.each` on `'Darjeeling'`, `'দার্জিলিং'`, `' 55'`, `'055'`, `'55 '`): `subdivisions: [text]` gives only `unknown_code` at `rules.profileAreas[0].subdivisions[0]` with `params: { value: text }`.
  - `TC-R1-87-29` (`it.each` on `ews`, `gender`, `category`, `domicile_state`, `birth_date`, `nco`; the test adds a yes_no field `ews` or `nco` when the fixture has none): the error list contains `{ path: 'rules.profileAreas[0].field', code: 'reserved_id', params: { id: <field> } }`. For `gender`, `category`, `domicile_state` and `birth_date` the list also contains `not_yes_no` at the same path.
  - `TC-R1-87-39`: the fixture with `editWindow` (copy the key of `drives/wbp_cons_2024/v1.json`) and `fields: ['bengali', 'hill_area']` gives only `{ path: 'editWindow.fields[1]', code: 'from_profile', params: {} }`.
  - `TC-R1-87-40`: `loadDriveConfigText(canonicalText of the file of TC-R1-87-23, { areaCodes: CODES })` gives the same error list as TC-R1-87-23. (Make the canonical text with `canonicalText(JSON.parse(text))` of `@prb/drives`.)
  - `TC-R1-87-41`: `subdivisions: ["55' or '1'='1"]` and `districts: ['EXEC sp_x']` give exactly 2 errors: `unknown_code` at `rules.profileAreas[0].districts[0]` with `params: { value: 'EXEC sp_x' }` and at `rules.profileAreas[0].subdivisions[0]` with `params: { value: "55' or '1'='1" }`. A code of 65 characters gives `unknown_code` with `params: {}`. Assert also that `packages/drives/package.json` has no dependency `kysely`, `pg`, `@prb/db` (the check makes no database call).
  - `R1-87 P3 with no areaCodes the loader checks no code`: `subdivisions: ['999']` with no option gives `ok: true`.
  - `R1-87 P3 checkAreaCodes gives [] for a configuration with no profileAreas`.
  - `R1-87 P3 runDrive passes areaCodes to the loader`: `runDrive({ ..., config: efrBytes(with '999'), areaCodes: CODES })` has the status `invalid_config` and the error of TC-R1-87-23.

- [ ] **Step 2: Write the guard test** in `packages/drives/test/profile-areas-existing.unit.test.ts`:
  - `TC-R1-87-43 each committed drive gives its report file with the master codes` (guard): for each file `drives/<code>/v<n>.json` (read the folder list; 7 files today), `runDrive({ configPath, config, candidates, openPoints, areaCodes: masterCodes() })` then `reportText(report)` equals the text of `v<n>.report.json`, byte for byte. Use the helpers of `test/acceptance/committed.ts` and `test/report.test.ts` for the file names.

- [ ] **Step 3: Run the tests and see them fail.**

  Run: `pnpm --filter @prb/drives exec vitest run test/profile-areas-loader.unit.test.ts test/profile-areas-existing.unit.test.ts`
  Expected: FAIL. TC-R1-87-23 to -26, -40, -41: the result is `ok: true` (no code check). TC-R1-87-29: no `reserved_id`. TC-R1-87-39: `ok: true`. `checkAreaCodes` is not exported. TC-R1-87-43 passes (guard).

- [ ] **Step 4: Commit the red tests.** `test(red): TC-R1-87-23 to -26, -29, -39, -40, -41, -43`

- [ ] **Step 5: Write the code** as "Interfaces" says. `loadText(text, fileName, options)` gets the options from both load functions and gives them to `checkRules`.

- [ ] **Step 6: Run the tests and see them pass.**

  Run: `pnpm --filter @prb/drives exec vitest run test/profile-areas-loader.unit.test.ts test/profile-areas-existing.unit.test.ts test/profile-areas-file.unit.test.ts test/loader.unit.test.ts test/edit-window.unit.test.ts`
  Expected: PASS.

- [ ] **Step 7: Run all tests of `@prb/drives` (coverage 95 %) and commit.**

  Run: `pnpm --filter @prb/drives test`, then `pnpm --filter @prb/repo-tests exec vitest run src/drives-boundaries.test.ts src/drives-browser.test.ts`
  Expected: PASS.
  Commit: `feat(drives): reserved area fields, edit window guard and master-code check (R1-87)`

---

### Task 3: `@prb/profile`: the read of the district and subdivision masters

**Owns:** no test case (planner decision P4). **Depends on:** nothing. **Parallel with:** Task 1.

**Files:**

- Modify: `packages/profile/src/masters/store.ts`, `packages/profile/src/index.ts`
- Test: create `packages/profile/test/area-masters.test.ts` (integration, real PostgreSQL; follow the world of the existing masters tests of the package)

**Interfaces:**

```ts
// packages/profile/src/masters/store.ts
export interface AreaMasters {
  districts: MasterItem[];
  subdivisions: MasterItem[];
}
/**
 * Each district and each subdivision of the masters, active or not, ordered by code. 2 fixed
 * statements with no parameter. `db`: prb_central as prb_app or as the migration login.
 */
export async function listAreaMasters(db: Kysely<unknown>): Promise<AreaMasters>;
```

- [ ] **Step 1: Write the failing tests** in `packages/profile/test/area-masters.test.ts`, with the masters fixture `M0` of the package loaded:
  - `R1-87 P4 listAreaMasters gives each district and each subdivision with the 2 names`: the codes equal the codes of the fixture file, in the order of code units; each item has exactly the keys `code`, `nameEn`, `nameBn`.
  - `R1-87 P4 a row that is not active is in the list` (lead decision L3): load the fixture again with 1 subdivision `"active": false`; the code is still in `subdivisions`.
  - `R1-87 P4 the login prb_app can read the lists`: the call with the `prb_app` pool gives the same lists.
  - `R1-87 P4 the read writes no row`: the counts of `audit_event` and `audit_change` are the same before and after.

- [ ] **Step 2: Run the test and see it fail.**

  Run: `pnpm --filter @prb/profile exec vitest run test/area-masters.test.ts`
  Expected: FAIL: `listAreaMasters` is not exported.

- [ ] **Step 3: Commit the red tests.** `test(red): R1-87 P4 listAreaMasters`

- [ ] **Step 4: Write the code.** 2 statements: `select code, name_en, name_bn from district order by code` and the same for `subdivision`. Export the function and the type from `index.ts`.

- [ ] **Step 5: Run the tests and see them pass.**

  Run: `pnpm --filter @prb/profile exec vitest run test/area-masters.test.ts`, then `pnpm --filter @prb/repo-tests exec vitest run src/profile-boundaries.test.ts`
  Expected: PASS.

- [ ] **Step 6: Commit.** `feat(profile): listAreaMasters reads the district and subdivision masters (R1-87)`

---

### Task 4: `@prb/drive-config`: `check` with the masters file, `record` with the master tables

**Owns:** TC-R1-87-42. **Depends on:** Tasks 2 and 3.

**Files:**

- Modify: `packages/drive-config/package.json` (dependency `"@prb/profile": "workspace:*"`), `src/files.ts`, `src/check-command.ts`, `src/record.ts`
- Test: create `packages/drive-config/test/check-areas.unit.test.ts`, `packages/drive-config/test/record-areas.test.ts`; modify the existing tests that call `runCheck` only if a call breaks (list each one in the PR body)

**Interfaces:**

```ts
// packages/drive-config/src/files.ts
/** The file `masters/v1.json` of the repository. */
export const DEFAULT_MASTERS_FILE: string; // fileURLToPath(new URL('../../../masters/v1.json', import.meta.url))
/**
 * The district and subdivision codes of a masters file (parseMastersFile of @prb/profile; rows
 * that are not active are in the sets). `null`: the file is missing or the loader refuses it.
 */
export async function readAreaCodes(file: string): Promise<AreaCodes | null>;

// packages/drive-config/src/check-command.ts
export async function runCheck(
  file: string,
  root: string,
  io: CliIo,
  mastersFile: string = DEFAULT_MASTERS_FILE,
): Promise<number>;
```

`runCheck`: read the codes with `readAreaCodes(mastersFile)`. Give `runDrive` the key `areaCodes`: the codes, or 2 empty sets when the result is `null` (then each code of the drive file is unknown: the check fails closed). When the result is `null` and the report has an error with the code `unknown_code`, write the line `masters_file_missing` to `io.err` before the report. A drive file with no `profileAreas` gives the same output and the same exit code as before, with or without a masters file.

`record.ts`, in `recordOn`, directly after the login check of step 3 and before the lock of step 4 (so a refused file makes no drive database and no row):

```ts
// Step 3b (R1-87 P3): each code of rules.profileAreas is a row of the master tables.
const masters = await listAreaMasters(db as unknown as Kysely<unknown>);
const checked = loadDriveConfigText(record.content, {
  areaCodes: {
    districts: new Set(masters.districts.map((row) => row.code)),
    subdivisions: new Set(masters.subdivisions.map((row) => row.code)),
  },
});
if (!checked.ok) {
  return refuse('invalid_config', { errors: checked.errors });
}
```

`failureLines` of `record-command.ts` already prints the errors of `invalid_config` as `<path>: <code>`. The line has no value of the file.

- [ ] **Step 1: Write the failing tests of `check`** in `packages/drive-config/test/check-areas.unit.test.ts`. Make a drives root in a temporary folder with `efr_test/v1.json` (copy the fixture of Task 1) and a candidate file with 1 candidate (the base values of Task 1 Step 4 with `hill_area: true, bengali: false`, expected `{ overall: 'eligible' }`, `gapFields: []`). Use `recordIo()` of `test/support/cli.ts`.
  - `TC-R1-87-42`: a temporary masters file (a copy of `masters/v1.json` without the subdivision `68` and without its police stations): `runCheck(file, root, io, mastersFile)` gives the exit code `2`; the output has the line `rules.profileAreas[0].subdivisions[3]: unknown_code` (use the line form that `reportText` gives for an error) and no other error line. With `DEFAULT_MASTERS_FILE` (the default) the same drive gives the exit code `0`. Then: `readFileSync` of each file under `packages/drives/src` and `packages/drive-config/src` has no text `'68'` or `"68"` (the codes come from the masters file, not from a list in the code).
  - `R1-87 P3 a missing masters file fails closed`: a path that does not exist gives the exit code `2`, the stderr line `masters_file_missing` and `unknown_code` for each of the 4 codes.
  - `R1-87 P3 a drive with no profileAreas does not need the masters file` (guard): `runCheck` of `drives/wbp_cons_2024/v2.json` with a path that does not exist gives the exit code `0` and the same stdout as with the default file.

- [ ] **Step 2: Write the failing tests of `record`** in `packages/drive-config/test/record-areas.test.ts` (integration; use `test/support/world.ts`, `test/support/record.ts` and `tree`). Seed the master tables with `loadMasters` of `@prb/profile` and a small masters text (the active state `IN-WB`, the district `8`, the subdivisions `55` and `57`, 1 police station for each). The drive of the tree is the exam 32 copy of `tree([{ code: 't_area_2024', edit }])`, where `edit` adds the field `{ id: 'hill_area', section: <the first section>, type: 'yes_no', required: false, label }` and `rules.profileAreas`.
  - `R1-87 P3 record refuses a code that is not in the master tables`: `profileAreas: [{ field: 'hill_area', districts: [], subdivisions: ['55', '999'] }]`: exit code `1`; stderr is exactly `['rules.profileAreas[0].subdivisions[1]: unknown_code']`; no row in `drive_database` and `drive_config_version` for the code; no database `prb_drive_t_area_2024`; no new `audit_event` row.
  - `R1-87 P3 record accepts known codes and writes the audit row` (design §14): `subdivisions: ['55']`: exit code `0`; 1 row in `drive_config_version`; 1 `audit_event` row with the action `drive_config.recorded` and `newValue.contentHash` equal to the hash of the version.
  - `R1-87 P3 a code that is not active is a known code` (L3): make the subdivision `55` not active with a second `loadMasters`; the record of `subdivisions: ['55']` gives the exit code `0`.
  - `R1-87 P3 the output of a refused record has no secret and no SQL text`: `expectSafeOutput(run, secrets)`.

- [ ] **Step 3: Run the tests and see them fail.**

  Run: `pnpm turbo run build --filter=@prb/drives --filter=@prb/profile`, then `pnpm --filter @prb/drive-config exec vitest run test/check-areas.unit.test.ts`, then `pnpm --filter @prb/drive-config exec vitest run test/record-areas.test.ts`
  Expected: FAIL. TC-R1-87-42: the exit code is `0` (no code check). The first record test: the exit code is `0` and the version is recorded.

- [ ] **Step 4: Commit the red tests.** `test(red): TC-R1-87-42, R1-87 P3 record and check`

- [ ] **Step 5: Write the code** as "Interfaces" says. Run `pnpm install` after the change of `package.json` (the lockfile gets the workspace link only).

- [ ] **Step 6: Run the tests and see them pass.**

  Run: `pnpm --filter @prb/drive-config exec vitest run test/check-areas.unit.test.ts test/check.unit.test.ts test/check-v2.test.ts`, then `pnpm --filter @prb/drive-config exec vitest run test/record-areas.test.ts test/record.test.ts test/record-refused.test.ts`
  Expected: PASS.

- [ ] **Step 7: Run the boundary tests and commit.**

  Run: `pnpm --filter @prb/repo-tests exec vitest run src/drives-boundaries.test.ts src/build-order.test.ts src/profile-boundaries.test.ts`
  Expected: PASS. If `build-order.test.ts` or a Dockerfile test names the dependencies of `@prb/drive-config`, add `@prb/profile` there in the same commit and list the changed test in the PR body.
  Commit: `feat(drive-config): check and record refuse an unknown master code of profileAreas (R1-87)`

---

### Task 5: The value from the profile: facts, mapping, current profile and snapshot

**Owns:** TC-R1-87-01 to -15, -18, -20, -38 (the `driveValuesOf` part), -44, -45, -51, -53 to -67. **Depends on:** Task 2.

**Files:**

- Modify: `packages/eligibility/src/mapping.ts`, `item.ts`, `index.ts`
- Modify (the 2 new facts at each place that makes a `ProfileFacts` or a `ProfileInput`): `apps/api/src/drives/profile-input.ts`, `apps/api/src/application/application-draft.service.ts` (`profileFactsOf`), `apps/api/src/application/snapshot.ts` (`snapshotFactsOf`), `packages/documents/src/jobs/pdf-job.ts`, `packages/documents/src/test-support/seed.ts`, `packages/documents/src/test-support/legacy-seed.ts`
- Modify (existing tests, only the 2 new keys with the value `null` in each `ProfileFacts` or `ProfileInput` literal): `packages/eligibility/test/{mapping,precheck,item,category-label,pending}.unit.test.ts`, `packages/application/test/{profile-values,uploads,view}.unit.test.ts`, `apps/api/test/d5-drafts.test.ts`, `apps/portal/test/{apply-check,category-strip}.test.ts`
- Test: create `packages/eligibility/test/support/areas.ts`, `packages/eligibility/test/areas-mapping.unit.test.ts`, `packages/eligibility/test/areas-precheck.unit.test.ts`, `packages/eligibility/test/areas-existing.unit.test.ts`, `packages/application/test/areas-profile-values.unit.test.ts`, `packages/repo-tests/src/profile-areas-source.test.ts`, `apps/api/test/area-world.ts`, `apps/api/test/area-draft.test.ts`, `apps/api/test/area-submit.test.ts`, `apps/api/test/area-submitted.test.ts`, `apps/api/test/area-race.test.ts`, `apps/api/test/area-session.test.ts`, `apps/api/test/area-submitted-facts.unit.test.ts`

**Interfaces:**

```ts
// packages/eligibility/src/mapping.ts
/** The 6 profile values that the rules of a drive can read. No other profile value comes in. */
export interface ProfileFacts {
  dateOfBirth: string;
  gender: string;
  category: string;
  permanentStateCode: string;
  /** The master code of the district of the permanent address. null: an address in another
   *  state, or no code. */
  permanentDistrictCode: string | null;
  /** The master code of the subdivision of the police station of the permanent address. null as
   *  above. Never the code of the police station. */
  permanentSubdivisionCode: string | null;
}
/** Key order: ..., ews, the keys of NO_CLAIM_VALUES, then the area fields in the order of
 *  rules.profileAreas (planner decision P2). */
export function driveValuesOf(profile: ProfileFacts, rules: RuleConfig): DriveValues[]; // no new parameter

// packages/eligibility/src/item.ts
export interface ProfileInput {
  // ... the keys of today
  permanentDistrictCode: string | null;
  permanentSubdivisionCode: string | null;
}
```

`index.ts` of `@prb/eligibility` also exports `areaFieldsOf` (from `@prb/drives`), so `@prb/application` gets it from 1 place.

`driveValuesOf`: after the loop of `NO_CLAIM_VALUES`, for each entry of `rules.profileAreas ?? []` whose field is a `yes_no` field of the form, put the value of P2 into `tail` (no key for the result of step 3). `mapping.ts` has no master code and no field ID of a drive file.

The other places (exact values):

- `buildDriveItem` (`item.ts`): give `precheckDrive` the 2 keys of `profile`.
- `profileOf` (`profile-input.ts`): `permanentDistrictCode: view.address?.permanent.district?.code ?? null` and `permanentSubdivisionCode: view.address?.permanent.subdivision?.code ?? null`. The value and the snapshot come from the same `view` (TC-R1-87-64).
- `profileFactsOf` (`application-draft.service.ts`): copy the 2 keys of the input.
- `snapshotFactsOf` (`snapshot.ts`): `snapshot.address?.permanent.district?.code ?? null` and `snapshot.address?.permanent.subdivision?.code ?? null`. The `active` flag of the snapshot row is not read (L3).
- `pdf-job.ts`: the 2 keys from `snapshot.data.address?.permanent`, as `snapshotFactsOf`.
- `seed.ts`, `legacy-seed.ts`: the 2 keys from the profile of the seed when it has an address, else `null`.

The edit (`application-edit.service.ts`), the read of a submitted application (`submittedOf`) and the double submit (`submittedView`) already call `snapshotFactsOf`; they need no other change. Confirm it with the tests TC-R1-87-60 to -62.

**The world of the item** (`apps/api/test/area-world.ts`; it uses `useFilesWorld` of `files-world.ts` and the helpers of `submit-world.ts`):

```ts
export const EFR = 't_efr_2024';
/** M0 plus the master rows of the fixture table: districts 1, 8, 22; subdivisions 6, 55, 56, 57,
 *  58, 68; police stations 55 (-> 6), 427 (-> 55), 434 (-> 56), 433 (-> 57), 443 (-> 58), 468
 *  (-> 68, a made-up station for Mirik). nameBn: 55 'দার্জিলিং', 58 'কালিম্পং'; the other rows have
 *  nameBn equal to nameEn. Loaded with w.loadFile before each test. */
export async function seedAreaMasters(w: ProfileWorld): Promise<void>;
/** The drive t_efr_2024: testDrive(w, EFR, edit) where edit replaces `rules`, `ageReferenceDate`,
 *  `esahaj`, `previewChecklist` and `editWindow` of the copy with the values of the fixture file
 *  packages/drives/test/fixtures/efr_test/v1.json, then sets rules.version to 't_efr_2024.v1'. */
export async function efrDrive(w: ProfileWorld, edit?: (config: JsonObject) => void): Promise<void>;
/** The permanent address of a profile of the fixture table. */
export const ADDR_HILL: AddressBody; // IN-WB, district 8, police station 427
export const ADDR_PLAIN: AddressBody; // IN-WB, district 8, police station 433
export const ADDR_OTHER: AddressBody; // IN-AS, districtName 'Darjeeling', policeStationName 'Darjeeling'
/** An account with the date of birth 2000-06-15, male, UR, and the 4 profile sections with the
 *  address. `null`: the address section is not saved (P-NOADDR). */
export async function areaCand(
  w: ProfileWorld,
  c: ApiApp,
  address: AddressBody | null,
): Promise<Cand>;
/** Saves the section `personal` with { bengali }, uploads the photo and the signature. */
export async function fillEfr(
  c: ApiApp,
  cand: Cand,
  bengali: boolean,
): Promise<{ version: number }>;
/** PUT /candidate/v1/profile/address with the current profile version. */
export async function moveAddress(
  w: ProfileWorld,
  cand: Cand,
  address: AddressBody,
): Promise<request.Response>;
```

- [ ] **Step 1: Add the 2 keys to the existing test literals.** In the test files of "Files" (existing tests), each `ProfileFacts` and `ProfileInput` literal gets `permanentDistrictCode: null, permanentSubdivisionCode: null`. No assertion changes. (These files do not compile after Step 9 without the keys. List them in the PR body as changed existing tests.)

- [ ] **Step 2: Write the failing unit tests of the mapping** in `packages/eligibility/test/areas-mapping.unit.test.ts`. `efr(edit?)` of `test/support/areas.ts` loads the fixture file with `loadDriveConfigText`; the facts are the table of "The fixture drive `efr_test`".
  - `TC-R1-87-01`: `driveValuesOf(P_HILL, rules)` equals `[{ birth_date: '2000-06-15', gender: 'M', category: 'G', domicile_state: '36', hill_area: true }]` (`toStrictEqual`), and `Object.keys` of the set without `hill_area` equals the keys of `driveValuesOf(P_HILL, efr without profileAreas and without the rule)`.
  - `TC-R1-87-02` (`it.each` on `P_KURS`, `P_KALIM`, `P_MIRIK`): `hill_area` is `true`.
  - `TC-R1-87-03`: `P_PLAIN` gives `hill_area: false`.
  - `TC-R1-87-04`: with `districts: ['8', '22'], subdivisions: []`: `P_PLAIN` `true`, `P_KALIM` `true`, `P_PS55` `false`.
  - `TC-R1-87-05`: with `districts: ['22'], subdivisions: ['55']`: `P_HILL` `true`, `P_KALIM` `true`, `P_KURS` `false`.
  - `TC-R1-87-06`: `P_OTHER` gives `hill_area: false` (`Object.hasOwn` is `true`) and `domicile_state: '10'`.
  - `TC-R1-87-07`: `P_NOADDR` gives a set with no own key `hill_area`; the set equals `driveValuesOf(P_HILL, rules)[0]` without `hill_area`.
  - `TC-R1-87-08`: `ProfileFacts` has no name key: `Object.keys(P_OTHER)` equals the 6 keys of P2; `driveValuesOf` gives `hill_area: false` for 3 other-state facts (the free name texts `Darjeeling`, `darjeeling ` and `দার্জিলিং` of the profile have no place in the facts). Also: with `subdivisions: ['55']` and facts `{ ...P_OTHER, permanentSubdivisionCode: '55' }` the value is `false` (another state is always `false`).
  - `TC-R1-87-09`: `P_PS55` gives `hill_area: false` (the police station code `55` is not a fact; the subdivision code is `6`).
  - `TC-R1-87-10`: `ProfileFacts` has no `active` key; `P_HILL` gives `true`. (The snapshot part is in Step 5.)
  - `TC-R1-87-11`: file A `subdivisions: ['55']` gives `P_PLAIN` `false`; file B `subdivisions: ['57']` gives `P_PLAIN` `true`.
  - `TC-R1-87-12`: 2 areas, `hill_area` (`subdivisions: ['55']`) and `border_area` (a new yes_no field, `districts: ['7']`): `P_HILL` gives `hill_area: true`, `border_area: false`; `Object.keys` of the set ends with `['hill_area', 'border_area']`.
  - `TC-R1-87-13`: the category options `A` and `B` and no `O`, facts `{ ...P_HILL, category: 'OBC' }`: 2 sets with `category` `A` and `B`; `hill_area` is `true` in both.
  - `TC-R1-87-38`: `profileAreas: []` and no key `profileAreas` (both without the rule): no set has the key `hill_area`.
  - `R1-87 P5 AREA_RESERVED_FIELDS has the profile fields and the claim fields`: `[...AREA_RESERVED_FIELDS].sort()` equals `[...Object.values(PROFILE_FIELDS), ...Object.keys(NO_CLAIM_VALUES)].sort()`.
  - `R1-87 P2 an area whose field is not a yes_no field of the form gives no key` (a hand-made `RuleConfig` object; the parser refuses such a file).

- [ ] **Step 3: Write the failing unit tests of the precheck** in `packages/eligibility/test/areas-precheck.unit.test.ts`:
  - `TC-R1-87-14`: `precheckDrive(rules, P_HILL)`: `rules` has no row `bengali_required`; the row `age` has the outcome `meets`; `overall` is `'eligible'`; `onlinePaise` is `0`.
  - `TC-R1-87-15`: `P_PLAIN`: the row `bengali_required` is `{ ruleId: 'bengali_required', outcome: 'unknown', reason: 'depends_on_form', bandId: null }`; `overall` is `'unknown'`.
  - `TC-R1-87-18`: `P_OTHER`: the same row as TC-R1-87-15.
  - `TC-R1-87-20`: `precheckDrive(rules, P_PLAIN)` equals the result of TC-R1-87-15, and a spy on `evaluateCandidate` of `@prb/drives` (`vi.mock` with the real function) shows that no call has `hill_area: true`.
  - `R1-87 P2 the precheck of facts with no codes gives unknown`: `P_NOADDR` gives `bengali_required` `unknown` `depends_on_form`.

- [ ] **Step 4: Write the guard tests of the existing drives.**
  - `packages/eligibility/test/areas-existing.unit.test.ts`, `TC-R1-87-44` (guard; `describe.each` on each file `drives/<code>/v<n>.json`): for `P_HILL`, `P_PLAIN`, `P_OTHER`, `driveValuesOf` and `precheckDrive` give the same result (`toStrictEqual`) as for the same facts with the 2 codes `null`; no set has a key of an area (`rules.profileAreas` is `undefined`).
  - `packages/application/test/areas-profile-values.unit.test.ts`:
    - `TC-R1-87-45` (guard): `profileFormValues(P_HILL, rules of drives/wbp_cons_2024/v2.json).fromProfile` equals `['birth_date', 'gender', 'domicile_state', 'ews']`.
    - `R1-87 P6 profileFormValues has the area field after the keys of R1-14`: for `efr_test` and `P_HILL`, `values.hill_area` is `true` and `fromProfile` equals `['birth_date', 'gender', 'category', 'domicile_state', 'hill_area']`.
    - `TC-R1-87-65` (unit part): v1 = the fixture without `bengali`, `hill_area`, the rule and `profileAreas`; v2 = the fixture with `subdivisions: ['55']`. The stored values of a v1 application of `P_HILL` are `{ birth_date, gender, category, domicile_state }`. `effectiveValues(v2, stored, profileFormValues(P_HILL, v2))` gives `effective.hill_area === true`, and `result.overall` is not `'not_eligible'`. With `profileFormValues(P_PLAIN, v2)` (the current profile after the move) `effective.hill_area` is `false`: the caller must use the facts of the snapshot.
  - `packages/repo-tests/src/profile-areas-source.test.ts`, `TC-R1-87-11 (repo)` (guard): no file under `packages/eligibility/src`, `packages/application/src`, `apps/api/src` has the text `'55'`, `"55"`, `'56'`, `"56"`, `'58'`, `"58"`, `'68'`, `"68"`, `hill_area` or `bengali`.

- [ ] **Step 5: Write the failing integration tests** (real PostgreSQL and Redis; `beforeEach`: `seedAreaMasters`, `efrDrive`, the clock `T1`).

  `apps/api/test/area-submitted-facts.unit.test.ts`:
  - `TC-R1-87-10 (snapshot)`: `snapshotFactsOf` of a snapshot whose `address.permanent.subdivision` is `{ code: '55', ..., active: false }` gives `permanentSubdivisionCode: '55'` and `permanentDistrictCode: '8'`.
  - `R1-87 P2 a snapshot with no address gives null` (`snapshotFactsOf` gives `null`, as before) and `a snapshot of another state gives 2 null codes`.

  `apps/api/test/area-draft.test.ts`:
  - `TC-R1-87-51`: P-HILL, `GET /candidate/v1/drives`: `200`; the item `t_efr_2024` has `eligibility.overall` `'eligible'`, no rule `bengali_required`, `canStart` `true`, `fee` `{ onlinePaise: 0 }`.
  - `TC-R1-87-53` (guard): P-NOADDR: `eligibility.overall` `'profile_incomplete'`, `missingSections` contains `'address'`, `rules` `[]`, `canStart` `false`; the item equals (`toStrictEqual`, without `driveCode`, `version`, `names`) the item of the same drive seeded a second time as `t_efr0_2024` without `profileAreas` and without the rule.
  - `TC-R1-87-54`: P-OTHER: the rule `bengali_required` has `outcome` `'unknown'`, `reason` `'depends_on_form'`; `canStart` `true`.
  - `TC-R1-87-55`: P-HILL, `POST .../t_efr_2024/application`: `201`; `view.values.hill_area` is `true`; `view.fromProfile` equals `['birth_date', 'gender', 'category', 'domicile_state', 'hill_area']`. The `audit_event` row `application.draft_started` of the drive database has `new_value.values.hill_area === true`; `JSON.stringify(new_value)` has no `"55"` and no `"8"`, and no key named `district` or `subdivision`.
  - `TC-R1-87-56`: draft of P-HILL, `PUT .../sections/personal` with `{ version, values: { hill_area: false } }` (use `saveSection`): `422` with the issues `[{ path: 'values.hill_area', fieldId: 'hill_area', code: 'from_profile', params: {} }]`; the draft row is equal before and after; no `audit_event` row `application.draft_saved`.
  - `TC-R1-87-63`: draft of P-PLAIN (`view.values.hill_area` `false`); `moveAddress(ADDR_HILL)`; `POST .../application` again: `200`, `created: false`, `view.values.hill_area` `true`; the drive database has 1 `audit_event` row `application.draft_started`.

  `apps/api/test/area-submit.test.ts`:
  - `TC-R1-87-57`: P-HILL, `fillEfr(bengali: false)`, `submit`: `200` with the submitted view; the stored field values of the application row (`formValuesOf` of the row, or the flat columns that `driveRows` gives) have `hill_area: true` and `bengali: false`; exactly 1 `audit_event` row `application.submitted`.
  - `TC-R1-87-58`: P-PLAIN, `fillEfr(bengali: false)`, `submit`: `409` `not_eligible` with `lists.rules` equal to `['bengali_required']`; no application row; no `audit_event` row `application.submitted`.
  - `TC-R1-87-59`: draft of P-HILL with `bengali: false`; keep the digest `d1` (`digestOf`); `moveAddress(ADDR_PLAIN)`; `GET .../application` has `values.hill_area` `false`; `submit` with `checklistDigest: d1` gives `409` `profile_changed`; `submit` with the new digest gives `409` `not_eligible` with `lists.rules` `['bengali_required']`.

  `apps/api/test/area-submitted.test.ts`:
  - `TC-R1-87-60`: submitted application of P-HILL (`bengali: false`); the stored snapshot has `address.permanent.subdivision.code === '55'`. `moveAddress(ADDR_PLAIN)` gives `200`, and `prb_central` has 1 new `audit_event` row `profile.address_update` (the same keys as in the R1-12 tests). Then `GET .../application`: `values.hill_area` is `true` and `profile.address.permanent.subdivision.code` is `'55'`. Then the application PDF: run the PDF job of the world of `pdf-world.ts` and read the view model of the job (or the text of the PDF with the helper of the existing PDF tests): the value of `hill_area` is `Yes` and the permanent address is the old address. The application row is equal before and after the profile change (same `edit_count`, same columns).
  - `TC-R1-87-61`: the drive seeded with `efrDrive(w, edit)` where `edit` adds the text field `{ id: 'nickname', section: 'personal', type: 'text', maxLength: 40, required: false, label }` and an `editWindow` with `fields: ['nickname']` (dates as `E_OPEN` to `E_LAST` of `edit-world.ts`). Submitted application of P-HILL; `moveAddress(ADDR_PLAIN)`; the clock at `E_MID`; `POST .../application/edit` with both OTP tokens (the helpers `requestCodes`, `body` of `edit-world.ts`) and `changes: { nickname: 'Tenzing' }`: `200`. The `audit_event` row of the edit has `old_value` and `new_value` with the key `nickname` only. The application row still has `hill_area` `true`.
  - `TC-R1-87-62`: submitted application of P-HILL; `moveAddress(ADDR_PLAIN)`; `submit` again with the first body: `200` with the submitted view; `values.hill_area` is `true`; 1 application row; 1 `audit_event` row `application.submitted`.

  `apps/api/test/area-race.test.ts`:
  - `TC-R1-87-64`: 20 rounds. Each round: a new account P-HILL with a draft that is ready (`fillEfr(bengali: false)`), then `Promise.all([moveAddress(ADDR_PLAIN), submit(...)])`. Each submit status is `200` or `409` (code `profile_changed` or `not_eligible`). For each `200`: read the application row; `hill_area` is `true` exactly when the stored snapshot has `address.permanent.subdivision.code` in `['55', '56', '58', '68']` (here: `'55'`), else `false`. Follow the pattern of `d5-submit-race.test.ts`.

  `apps/api/test/area-session.test.ts`:
  - `TC-R1-87-66` (guard): with no cookie, with a wrong cookie and with an expired session, `GET /candidate/v1/drives`, `POST .../t_efr_2024/application` and `PUT .../sections/personal` each give `401` with the code `unauthorized`; the body text has no `bengali_required`, no `Darjeeling` and no `hill_area`. (Candidate endpoints have a session check and no other permission.)
  - `TC-R1-87-67`: P-PLAIN: the body of `GET /candidate/v1/drives?subdivision=55&hill_area=true` equals the body of `GET /candidate/v1/drives`; `POST .../application` with the header `X-Forwarded-For: 1.2.3.4` and the body `{}` gives a view with `values.hill_area === false`.

- [ ] **Step 6: Run the unit tests and see them fail.**

  Run: `pnpm turbo run build --filter=@prb/drives`, then `pnpm --filter @prb/eligibility exec vitest run test/areas-mapping.unit.test.ts test/areas-precheck.unit.test.ts test/areas-existing.unit.test.ts`, then `pnpm --filter @prb/application exec vitest run test/areas-profile-values.unit.test.ts`
  Expected: FAIL. The mapping tests: the sets have no key `hill_area` (TC-R1-87-07 and -38 pass). TC-R1-87-14: `overall` is `'unknown'`. `R1-87 P6` and TC-R1-87-65: `values.hill_area` is `undefined`. The guards TC-R1-87-44 and -45 pass. A type error for the 2 unknown keys of `ProfileFacts` is the expected failure of `typecheck`; vitest runs the files.

- [ ] **Step 7: Run the integration tests and see them fail.**

  Run (one at a time): `pnpm --filter api exec vitest run test/area-draft.test.ts`, `test/area-submit.test.ts`, `test/area-submitted.test.ts`, `test/area-race.test.ts`, `test/area-session.test.ts`, `test/area-submitted-facts.unit.test.ts`
  Expected: FAIL. TC-R1-87-51: `overall` is `'unknown'` and the rule `bengali_required` is in the list. TC-R1-87-55: `view.values` has no `hill_area`. TC-R1-87-56: the save gives `200`. TC-R1-87-57: `409 not_eligible`. TC-R1-87-60 to -62: no `hill_area` value. The guards TC-R1-87-53 and -66 pass.

- [ ] **Step 8: Commit the red tests.** `test(red): TC-R1-87-01 to -15, -18, -20, -38, -44, -45, -51, -53 to -67`

- [ ] **Step 9: Write the code** as "Interfaces" says: `mapping.ts`, `item.ts`, `index.ts`, then each other place of the list. Then run `pnpm typecheck` at the root: the compiler must find no other place that makes a `ProfileFacts` or a `ProfileInput`.

- [ ] **Step 10: Run the tests and see them pass.**

  Run: `pnpm --filter @prb/eligibility test`, then `pnpm turbo run build --filter=@prb/eligibility` and `pnpm --filter @prb/application exec vitest run test/areas-profile-values.unit.test.ts test/profile-values.unit.test.ts`, then the 6 API files of Step 7 one at a time, then `pnpm --filter api exec vitest run test/drive-list.test.ts test/submit.test.ts test/edit-save.test.ts test/d5-drafts.test.ts`, then `pnpm --filter @prb/repo-tests exec vitest run src/profile-areas-source.test.ts src/drive-list-source.test.ts src/application-draft-source.test.ts`
  Expected: PASS. `@prb/eligibility` has line coverage of 95 % or more.

- [ ] **Step 11: Commit.** `feat: the drive rules read the permanent district and subdivision of the profile (R1-87)`

---

### Task 6: `@prb/application`: an area field never comes from a body

**Owns:** TC-R1-87-50. **Depends on:** Task 5. **Parallel with:** Task 7.

**Files:**

- Modify: `packages/application/src/check.ts`, `packages/application/src/merge.ts`
- Test: create `packages/application/test/areas-merge.unit.test.ts`

**Interfaces:** no signature changes. `check.ts` and `merge.ts` import `areaFieldsOf` from `@prb/eligibility`.

- `checkSection`: `const fromProfile = new Set([...profile.fromProfile, ...areaFieldsOf(rules)])`. A body key of the set gives `from_profile`.
- `mergeWithResult`: for a field of the section that is an area field, the value is `ownValue(profile.values, field.id)`, never the answer of the body.
- `settle`: before the profile values go on top, remove from `kept` each area field for which `profile.values` has no own key (so an old stored value does not stay when the profile gives none).

- [ ] **Step 1: Write the failing tests** in `packages/application/test/areas-merge.unit.test.ts` (the fixture `efr_test`; `EMPTY = { values: {}, fromProfile: [], allowedOptions: {} }`):
  - `TC-R1-87-50`: `checkSection(rules, 'personal', { hill_area: true }, {}, EMPTY).issues` equals `[{ path: 'values.hill_area', fieldId: 'hill_area', code: 'from_profile', params: {} }]`; `stored` and `effective` have no key `hill_area`.
  - `R1-87 P6 the merge does not take an area value from the answers`: `mergeSection(rules, 'personal', { hill_area: true, bengali: false }, {}, EMPTY).stored` equals `{ bengali: false }`.
  - `R1-87 P6 a stored area value with no profile value is removed`: `effectiveValues(rules, { hill_area: true, bengali: false }, EMPTY)`: `effective` has no key `hill_area`, and the rule `bengali_required` is in `result.unknownRules`.
  - `R1-87 P6 the profile value wins over a stored value`: stored `{ hill_area: true }`, profile `profileFormValues(P_PLAIN, rules)`: `effective.hill_area` is `false`.
  - `R1-87 P6 a drive with no profileAreas has the results of today` (guard): `checkSection` of a `wbp_cons_2024` v1 section with the values of `test/check.unit.test.ts` gives the same result object as before (copy 1 existing assertion).

- [ ] **Step 2: Run the test and see it fail.**

  Run: `pnpm --filter @prb/application exec vitest run test/areas-merge.unit.test.ts`
  Expected: FAIL. TC-R1-87-50: `issues` is `[]` and `stored.hill_area` is `true`.

- [ ] **Step 3: Commit the red tests.** `test(red): TC-R1-87-50`

- [ ] **Step 4: Write the code** as "Interfaces" says.

- [ ] **Step 5: Run the tests and see them pass.**

  Run: `pnpm --filter @prb/application test`
  Expected: PASS, line coverage 95 % or more.

- [ ] **Step 6: Commit.** `feat(application): an area field is never taken from a body (R1-87)`

---

### Task 7: Rule text with the master names

**Owns:** TC-R1-87-46 to -49. **Depends on:** Task 5. **Parallel with:** Task 6.

**Files:**

- Modify: `packages/eligibility/src/templates.ts`, `texts.ts`, `item.ts`, `index.ts`; `packages/application/src/view.ts`
- Test: create `packages/eligibility/test/areas-texts.unit.test.ts`, `packages/application/test/areas-view.unit.test.ts`

**Interfaces:**

```ts
// packages/eligibility/src/templates.ts
export type TemplateKey =
  /* the keys of today */ 'area_in' | 'area_not_in' | 'area_districts' | 'area_subdivisions';
// the 4 texts of each language are in planner decision P8

// packages/eligibility/src/texts.ts
/** The master names of the districts and the subdivisions, by code. */
export interface AreaNames {
  districts: ReadonlyMap<string, LocalText>;
  subdivisions: ReadonlyMap<string, LocalText>;
}
export type RuleTextCause = /* the causes of today */ 'unknown_area';
/** Throws RuleTextError. A rule with an area condition needs `areaNames` with each code. */
export function ruleText(rules: RuleConfig, ruleId: string, areaNames?: AreaNames): LocalText;

// packages/eligibility/src/item.ts
export function buildDriveItem(
  drive: { facts: DriveFacts; rules: RuleConfig },
  profile: ProfileInput,
  window: DriveWindow,
  onTextError?: (ruleId: string) => void,
  areaNames?: AreaNames,
): DriveListItem;

// packages/application/src/view.ts: buildDraftView(input) gets the optional key
//   areaNames?: AreaNames;   // passed to ruleText
```

`index.ts` of `@prb/eligibility` exports the type `AreaNames`. `RuleWriter` gets `areaNames` in its constructor and a private method `areaText(area: ProfileArea, inside: boolean): string`. The cases of `text()` are in P8. A map is used, not an object, so a code such as `constructor` finds no name.

- [ ] **Step 1: Write the failing tests** in `packages/eligibility/test/areas-texts.unit.test.ts`. `NAMES`: the subdivisions `55` `{ en: 'Darjeeling', bn: 'দার্জিলিং' }`, `56` `{ en: 'Kurseong Sub-Division', bn: 'Kurseong Sub-Division' }`, `58` `{ en: 'Kalimpong Sub-Division', bn: 'কালিম্পং' }`, `68` `{ en: 'Mirik', bn: 'Mirik' }`; the districts `8` `{ en: 'Darjeeling', bn: 'Darjeeling' }`, `22` `{ en: 'Kalimpong', bn: 'Kalimpong' }`.
  - `TC-R1-87-46`: `ruleText(rules, 'bengali_required', NAMES).en` equals `'If Permanent address is not in the subdivision Darjeeling or Kurseong Sub-Division or Kalimpong Sub-Division or Mirik, then Can read and write Bengali is Yes'`. It does not match `/\b(55|56|58|68)\b/`. It does not contain `hill_area` and does not contain `Permanent address in a hill area`.
  - `TC-R1-87-47` (Review Focus line 4): `.bn` contains `'দার্জিলিং বা Kurseong Sub-Division বা কালিম্পং বা Mirik'`; `.bn.normalize('NFC') === .bn`; `.bn` does not match `/[0-9০-৯]/`.
  - `TC-R1-87-48`: with `districts: ['8', '22'], subdivisions: []`: `.en` contains `'the district Darjeeling or Kalimpong'`, does not contain `subdivision`, and does not match `/\b(8|22)\b/`.
  - `R1-87 P8 the district part comes before the subdivision part`: with `districts: ['22'], subdivisions: ['55']`: `.en` contains `'the district Kalimpong or the subdivision Darjeeling'`.
  - `R1-87 P8 is_true on an area field gives area_in`: a rule with `check: { op: 'is_true', field: 'hill_area' }` gives `'Permanent address is in the subdivision Darjeeling or ...'`. The same for `eq true`; `eq false` and `ne true` give `area_not_in`.
  - `R1-87 P9 a missing name throws unknown_area`: `NAMES` without `68`, and no `areaNames`, both throw `RuleTextError` with `cause` `'unknown_area'` and `ruleId` `'bengali_required'`; the message has no code of the list.
  - `TC-R1-87-49`: `buildDriveItem(drive, input of P_PLAIN, 'open', onTextError, NAMES without 68)`: the rule row `bengali_required` has the text `{ en: 'A rule of this advertisement', bn: 'এই বিজ্ঞপ্তির একটি শর্ত' }`; `onTextError` has exactly 1 call, with exactly 1 argument `'bengali_required'`.
  - `R1-87 P9 buildDriveItem gives the text with the names`: with `NAMES` the row has the text of TC-R1-87-46 and `onTextError` has no call.
  - `R1-87 P8 the new templates are in both languages and in NFC`; `R1-87 P8 no existing template changed` (guard; compare the 24 old keys with a copy of their texts in the test).

  In `packages/application/test/areas-view.unit.test.ts`:
  - `R1-87 P9 buildDraftView gives the rule text with the names`: the draft view of `efr_test` for `P_PLAIN` with `areaNames: NAMES` has the text of TC-R1-87-46 for the rule `bengali_required`; with no `areaNames` it has the generic text and `onTextError` has 1 call with `'bengali_required'`.

- [ ] **Step 2: Run the tests and see them fail.**

  Run: `pnpm --filter @prb/eligibility exec vitest run test/areas-texts.unit.test.ts`, then `pnpm --filter @prb/application exec vitest run test/areas-view.unit.test.ts`
  Expected: FAIL. TC-R1-87-46: the text is `If not (Permanent address in a hill area is Yes), then Can read and write Bengali is Yes`. TC-R1-87-49: the row has that text and `onTextError` has no call.

- [ ] **Step 3: Commit the red tests.** `test(red): TC-R1-87-46 to -49`

- [ ] **Step 4: Write the code** as "Interfaces" and P8 say.

- [ ] **Step 5: Run the tests and see them pass.**

  Run: `pnpm --filter @prb/eligibility test`, then `pnpm turbo run build --filter=@prb/eligibility && pnpm --filter @prb/application test`
  Expected: PASS, line coverage 95 % or more in both packages. `test/texts.unit.test.ts` and `test/item.unit.test.ts` pass with no change.

- [ ] **Step 6: Commit.** `feat(eligibility): rule text names the districts and subdivisions of an area (R1-87)`

---

### Task 8: API: the names on the drive list and in the draft view; logs and audit

**Owns:** TC-R1-87-52, -68, -69. **Depends on:** Tasks 3 and 7.

**Files:**

- Create: `apps/api/src/drives/area-names.ts`
- Modify: `apps/api/src/drives/drive-list.service.ts`, `apps/api/src/application/application-draft.service.ts`
- Test: create `apps/api/test/area-names.test.ts`, `apps/api/test/area-logs.test.ts`, `apps/api/test/area-audit.test.ts`, `packages/repo-tests/src/profile-areas-migrations.test.ts`

**Interfaces:**

```ts
// apps/api/src/drives/area-names.ts (no SQL text, no import of kysely: TC-R1-13-31)
import type { AreaNames } from '@prb/eligibility';
import type { RuleConfig } from '@prb/rules';
import type { AccountRuntime } from '../account/account.runtime.js';

/** Reads the names at the first call that needs them; 1 read of the masters for 1 request. */
export interface AreaNameReader {
  /** undefined: the rules have no profileAreas (no read). */
  namesFor(rules: RuleConfig): Promise<AreaNames | undefined>;
}
/** `db`: prb_central as prb_app. Uses listAreaMasters of @prb/profile. */
export function areaNameReader(db: AccountRuntime['db']): AreaNameReader;
```

- `DriveListService.list`: make 1 reader before the loop. For each drive, `const areaNames = await reader.namesFor(read.rules)` inside the `try` of the item, and give it to `buildDriveItem` as the 5th argument. An error of the read leaves out that drive with the existing line `drive_item_failed`. The line `drive_rule_text_missing` does not change (`driveCode`, `ruleId`, `requestId`).
- `ApplicationDraftService.viewOf`: `areaNames: await areaNameReader(this.runtime.db).namesFor(drive.rules)` in the input of `buildDraftView`.
- No new log line. No log line gets a new key.

- [ ] **Step 1: Write the failing tests** in `apps/api/test/area-names.test.ts` (the world of Task 5):
  - `TC-R1-87-52`: P-PLAIN, `GET /candidate/v1/drives`: `200`; the rule `bengali_required` of `t_efr_2024` has `outcome` `'unknown'`, `reason` `'depends_on_form'`, `text.en` equal to the text of TC-R1-87-46, `text.bn` that contains `'দার্জিলিং বা Kurseong Sub-Division বা কালিম্পং বা Mirik'`; `text.en` and `text.bn` do not match `/\b(55|56|58|68)\b/`; `canStart` is `true`.
  - `R1-87 P9 the draft view has the rule text with the names`: the draft of P-PLAIN (`POST .../application`) has the same `text` for the rule `bengali_required` in `view.eligibility.rules`.
  - `R1-87 P9 a master name that is missing gives the generic text`: seed the version with a code that the master tables do not have (`seedVersion` does not check the codes): `subdivisions: ['55', '999']`. The rule has the text `A rule of this advertisement`; the log has 1 line `drive_rule_text_missing` with exactly the keys of today and no code.
  - `R1-87 P4 a list with no area drive does not read the masters`: with only the 4 drives of `drives/` published, a spy on the SQL log of the test world (or `vi.spyOn` on `listAreaMasters` through the module) shows no read of `subdivision`. If the world has no such helper, assert it in a unit test of `areaNameReader` with a fake `db` that throws on each query.

- [ ] **Step 2: Write the guard tests.**
  - `apps/api/test/area-logs.test.ts`, `TC-R1-87-68` (guard): capture the log of the app (the helper `logValues` of `profile-world.ts` or the capture of `submit-logs.test.ts`). For P-HILL and P-OTHER run: the drive list, the draft start, a section save, the submit, and a refused body `{ hill_area: false }`. No log line contains `"55"`, `"8"` as a JSON value, `427`, `Darjeeling`, or a key `hill_area`. The lines `application_draft_started` and the submit lines have exactly the keys that the tests of R1-14 and R1-16 name (`event`, `accountId`, `driveCode`, `requestId`, and the keys of pino).
  - `apps/api/test/area-audit.test.ts`, `TC-R1-87-69` (guard): for P-HILL, the draft start, the submit and `moveAddress` each write their `audit_event` row (`application.draft_started`, `application.submitted` in the drive database; `profile.address_update` in `prb_central`) and the `audit_change` rows of the same transaction (the same `tx_id` as the event; use the helper of the existing audit tests). The hash chain check of `@prb/audit` passes for `prb_central` and for the drive database.
  - `packages/repo-tests/src/profile-areas-migrations.test.ts`, `TC-R1-87-69 (repo)` (guard): the file lists of `packages/db/migrations/central` and `packages/db/migrations/drive` have no file whose name contains `area` or `r1_87`, and the highest numbers are the numbers of `main` at the time of the plan (read them in the task and write them into the test as constants).

- [ ] **Step 3: Run the tests and see them fail.**

  Run (one at a time): `pnpm --filter api exec vitest run test/area-names.test.ts`, `test/area-logs.test.ts`, `test/area-audit.test.ts`; then `pnpm --filter @prb/repo-tests exec vitest run src/profile-areas-migrations.test.ts`
  Expected: `area-names.test.ts` FAIL: TC-R1-87-52 has the text `A rule of this advertisement` (and the log has a line `drive_rule_text_missing`). The guard `area-audit.test.ts` and the repo test pass. `area-logs.test.ts` passes (guard).

- [ ] **Step 4: Commit the red tests.** `test(red): TC-R1-87-52, -68, -69`

- [ ] **Step 5: Write the code** as "Interfaces" says.

- [ ] **Step 6: Run the tests and see them pass.**

  Run: the 3 API files of Step 3 one at a time, then `pnpm --filter api exec vitest run test/drive-list.test.ts test/drive-list-rules.test.ts test/drive-list-item-failure.test.ts`, then `pnpm --filter @prb/repo-tests exec vitest run src/drive-list-source.test.ts src/drives-boundaries.test.ts`
  Expected: PASS.

- [ ] **Step 7: Commit.** `feat(api): the drive list and the draft view show an area rule with the master names (R1-87)`

---

### Task 9: Portal: end-to-end tests

**Owns:** TC-R1-87-70, -71, -72. **Depends on:** Task 8.

**Files:**

- Test: create `apps/portal/e2e/profile/drives/area-world.ts`, `apps/portal/e2e/profile/drives/area.spec.ts`
- No product file. The form already shows each field of `view.fromProfile` with `ProfileValue` (a read-only field with no `name`), and the drive card shows `text[lang]` of the API. If a test fails for a product reason, write the smallest repair after the failing test and say so in the PR body.

`area-world.ts`: follow `zero-fee-world.ts` and `submit-world.ts` of the same folder. It seeds the master rows of Task 5 on top of `M0`, records the drive `t_efr_2024` from the fixture file, and makes the candidates P-HILL and P-PLAIN with `fullProfile` and the address of the fixture table.

- [ ] **Step 1: Write the tests** in `area.spec.ts`:
  - `TC-R1-87-70`: P-HILL with a draft; open `/drives/t_efr_2024/apply` (the section `personal`). The element `#hill_area` shows the label `Permanent address in a hill area` and the value `Yes`. The group of the profile values shows the hint `From your profile.` and the link `Edit profile`. `page.locator('[name="hill_area"]')` has the count `0`; `#hill_area` has no `input`. The field `Can read and write Bengali` is a radio group with 2 radios (`getByRole('radio')`).
  - `TC-R1-87-71` (Review Focus line 4): P-PLAIN; open the drive list in English: the card of `t_efr_2024` contains `Darjeeling`, `Kurseong Sub-Division`, `Kalimpong Sub-Division`, `Mirik`; switch to Bengali: the card contains `দার্জিলিং` and `কালিম্পং`; in both languages the text of the card does not match `/\b(55|56|58|68)\b/` and `/[৫৬][৫৬৮]/`. Run the Bengali screenshot check of the R1-14 e2e tests (`apply-bengali.spec.ts`: the font is Noto Sans Bengali and no glyph is a missing-glyph box) on the card.
  - `TC-R1-87-72`: P-HILL with a submitted application (`submitByRequest`); change the permanent address on the profile page to the police station `433` (the form steps of `address-form.spec.ts`); open "My applications", then the submitted application: it shows `Permanent address in a hill area` with `Yes` and the old permanent address (the police station name of `427`); the profile page shows the new police station.

- [ ] **Step 2: Run the tests.**

  Run: `pnpm turbo run build --filter=portal`, then `cd apps/portal && npx playwright test --project=profile e2e/profile/drives/area.spec.ts`
  Expected: PASS (the product code of Tasks 5 to 8 is in place; these tests are guards of the portal). A failure is a defect: stop, keep the failing test, repair, run again.

- [ ] **Step 3: Run the accessibility check of the changed screens.**

  Run: `cd apps/portal && npx playwright test --project=profile e2e/profile/drives/apply-a11y.spec.ts e2e/profile/drives/list.spec.ts`
  Expected: PASS.

- [ ] **Step 4: Commit.** `test: TC-R1-87-70, -71, -72 portal e2e for the area field (R1-87)`. Name these 3 tests in the PR body as TDD gaps (no product code of the portal changes).

---

### Task 10: Guards, documents, coverage, full run

**Owns:** TC-R1-87-43 (the hash part). **Depends on:** all tasks.

**Files:**

- Modify: `packages/repo-tests/src/drives-unchanged.test.ts` (1 new `describe`), `README.md`, `docs/superpowers/plans/items/R1-87-profile-address-rules.test-cases.md` (the edits of "Changes to the test-case file")

- [ ] **Step 1: Write the guard test.** In `drives-unchanged.test.ts` add `describe('TC-R1-87-43 the files of drives/ do not change', ...)` with 1 test `TC-R1-87-43 no file of drives/ is added or edited`: `driveFiles()` equals `PATHS`, has the length `22`, and each hash equals `ALL_HASHES[file]`. Change no hash.

  Run: `pnpm --filter @prb/repo-tests exec vitest run src/drives-unchanged.test.ts`
  Expected: PASS (guard). If the count is not `22` because `main` moved, merge `main` first and use its values.

- [ ] **Step 2: Update `README.md`.** Find the section of the drive file format (search `previewChecklist`) and the sections of `drive-config check` and `drive-config record`. Add:
  - the key `rules.profileAreas`: the 3 keys of an entry, the value rule of P2 in 4 lines, the limit `200`, the error codes of Tasks 1 and 2, and the rule "the field is a yes/no field that the candidate cannot answer and that cannot be in `editWindow.fields`";
  - `drive-config check` reads the codes from `masters/v1.json` of the repository and makes no database call;
  - `drive-config record` checks the codes against the master tables of `prb_central` and refuses the file with `rules.profileAreas[i].<list>[j]: unknown_code`; load the masters before the record.

  Run: `pnpm --filter @prb/repo-tests exec vitest run src/readme-masters.test.ts` and `pnpm format:check`
  Expected: PASS.

- [ ] **Step 3: Edit the test-case file** as "Changes to the test-case file" says. Change no `Then` behaviour.

- [ ] **Step 4: Check that each test case has a test.**

  Run: `for n in $(seq -w 1 72); do grep -rqE "TC-R1-87-$n\b" packages apps --include='*.ts' --exclude-dir=node_modules --exclude-dir=dist || echo "missing TC-R1-87-$n"; done`
  Expected: no output.

- [ ] **Step 5: Run the static checks and the full run.**

  Run: `pnpm lint && pnpm typecheck && pnpm format:check`, then `pnpm test` at the root (1 time), then the e2e project `profile` of the portal.
  Expected: PASS. Line coverage: `@prb/rules`, `@prb/drives`, `@prb/eligibility`, `@prb/application` 95 % or more; `@prb/profile`, `@prb/drive-config` 80 % or more. `git diff --stat main -- drives/ .github/workflows/ci.yml packages/db/migrations` is empty.

- [ ] **Step 6: Commit.** `docs: profileAreas in the drive file format; TC-R1-87-43 guard (R1-87)`

- [ ] **Step 7: Give the lead the lists for the PR body:** the TDD gaps (the guard tests: TC-R1-87-43, -44, -45, -53, -66, -68, -69, -70, -71, -72, TC-R1-87-11 (repo), and the `R1-87 P...` guards), the changed existing tests (Task 5 Step 1; Task 4 if a call of `runCheck` or a build-order list changed), the test-case edits (old -> new), the 4 Bengali draft texts of P8, and the open questions below.

---

## Test case index

| Test cases                             | Task                                       |
| -------------------------------------- | ------------------------------------------ |
| TC-R1-87-01 to -13                     | 5                                          |
| TC-R1-87-14, -15, -18, -20             | 5                                          |
| TC-R1-87-16, -17, -19, -21             | 1                                          |
| TC-R1-87-22, -27, -28, -30 to -38      | 1 (-38 also 5)                             |
| TC-R1-87-23 to -26, -29, -39, -40, -41 | 2                                          |
| TC-R1-87-42                            | 4                                          |
| TC-R1-87-43                            | 2 and 10                                   |
| TC-R1-87-44, -45                       | 5                                          |
| TC-R1-87-46 to -49                     | 7                                          |
| TC-R1-87-50                            | 6                                          |
| TC-R1-87-51, -53 to -64, -66, -67      | 5                                          |
| TC-R1-87-52, -68, -69                  | 8                                          |
| TC-R1-87-65                            | 5 (unit part); the integration part is DC1 |
| TC-R1-87-70 to -72                     | 9                                          |

## Open questions for the owner (the lead puts them in the PR body)

1. **Which subdivisions are "hill areas" for EFR?** The drive file holds the list. Options: (a) the 4 subdivisions `55` Darjeeling, `56` Kurseong Sub-Division, `68` Mirik (district Darjeeling) and `58` Kalimpong Sub-Division (district Kalimpong); (b) the 2 districts `8` and `22` (this includes the Siliguri subdivision `57`, which is in the plains); (c) another list from the Board. Recommendation: (a), until the final rules name the areas.
2. **Result when the profile has no subdivision.** Options: (a) another state gives "not in the list" (`false`), and a West Bengal address with no code gives `unknown` (the submit refuses until the profile is correct); (b) each missing value gives `false`. Recommendation: (a) (P2). It cannot give a wrong exemption and it does not guess.
3. **Is the district alone enough for other drives?** The format accepts a district list, a subdivision list, or both. Recommendation: keep both; a drive that needs only districts writes `subdivisions: []`.
4. **Wording of the card text** (P8): the words "the district" and "the subdivision" before the names, and the 4 Bengali drafts. Options: (a) as P8; (b) names only. Recommendation: (a): the district and the subdivision `Darjeeling` have the same name.
5. **Master names in Bengali.** `masters/v1.json` has `nameBn` equal to `nameEn` for each district and subdivision, so the Bengali card shows English names until the Board gives the Bengali names. No change in this item.
6. **Masters of `record`.** `record` refuses a drive file when the master tables of the target database do not have a code. Recommendation: accept; the runbook says "load the masters before the record".

## Design conflicts

**DC1. Design §8.4, corrigendum point 2: "The system checks all drafts and all submitted applications against the new version."** (test case TC-R1-87-65)

- **Decision of the design:** a corrigendum re-checks each submitted application against the new version.
- **Problem:** on `main` the re-check reads the applications through the port `ApplicationSource` (`packages/drive-config/src/publish/types.ts`). The API has only `NO_APPLICATIONS` (`apps/api/src/drive-publish/application-source.ts`): no code reads the applications of a drive database for the re-check. So no test can run TC-R1-87-65 through the system, and no task of this item can own its integration form. The gap is not special to R1-87: when a new version adds a field that the profile fills (an area field, or `ews`), the stored values of an application have no value for it, and the port must add the profile values of the snapshot for the new version.
- **Proposal:** (a) R1-87 keeps the unit part of TC-R1-87-65 (Task 5): `effectiveValues(new rules, stored values, profileFormValues(snapshotFactsOf(snapshot), new rules))` gives the area value of the snapshot, not of the current profile. (b) The item that builds the real application port (a new roadmap row, or the row that the lead names) takes the integration form of TC-R1-87-65 and must make the values of each application in this way. Recommendation: (a) and (b). R1-87 changes no decision of the design.

No other conflict. Lead decisions L1 to L8 hold with no change.
