# R1-164: the application number and the marks of the drives of 2026

This file is written in ASD-STE100 Simplified Technical English.

**Problem.** The 3 recruitments of 2026 (EFR Rifleman, Constable, Constable Women) open in January 2027. Two parts of the code did not fit them:

1. The application number took its year from `opensAt`. The numbers would start with `ER27`, `WC27`
   and `WW27`. The owner decided on `ER26`, `WC26` and `WW26`.
2. These drives have 1 list, `horizontal`, in place of the fields `service_group`, `msp` and `nco`.
   The application record and the PDF read only the old fields. The columns `is_ex_serviceman`,
   `is_home_guard` and `is_msp` were always false, and the watermark always had the letter `N`.

**Change.**

- `driveYearOf` reads `ageReferenceDate`. It is 1 January 2026 in the 3 drives. The drives of 2023
  and 2024 keep their year, because both dates have the same year there. The warning of the drive
  editor for 2 drives with the same start of the number uses the same date (`listDriveAgeDates`).
- `serviceGroupOf` (`@prb/eligibility`) gives the service group: the field `service_group`, or the
  code that agrees with `horizontal`: `exsm` gives `E`, `hgnvf` gives `H`. The record and the
  watermark use it. `horizontal` = `msp` gives `is_msp`.
- Home Guard and NVF are 1 category in these drives, so both give `is_home_guard` and `H`.

No stored row, route, message or migration changes. A stored number stays the same.

**Test cases.**

- TC-R1-16-06 and TC-R1-164-01 (`packages/application/test/number.unit.test.ts`): the year.
- TC-R1-164-02 (`packages/application/test/record.unit.test.ts`): the columns.
- TC-R1-164-03 (`packages/documents/test/legacy-model.unit.test.ts`): the watermark.
- TC-R1-164-04 (`packages/eligibility/test/standard-fields.unit.test.ts`): `serviceGroupOf`.
- TC-R1-108-46 (`apps/api/test/drive-draft-check.test.ts`, `packages/drive-config/test/draft-store.test.ts`):
  the warning and the age dates.
