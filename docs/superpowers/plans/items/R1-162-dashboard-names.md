# R1-162: the dashboard shows names in place of codes

This file is written in ASD-STE100 Simplified Technical English.

**Problem (owner, 2027-01-01).** The lists of the dashboard show the codes of the statistics: `G`,
`O`, `C` and `T` for the category, `M` for the gender and `8` for the district.

**Change.** The route `GET /admin/v1/dashboard/drives/:driveCode/statistics` adds `name` to an item
when its code has a name:

- category, gender and post: the English label of the option in the published configuration of the
  drive (`category`, `gender`, `post_option`). So each drive has its own correct words.
- district: the English name in the master table, also for a district that is not active.

A code with no name stays as it is. The order of the lists and the audit events do not change. When the names cannot be read, the figures show with the codes and the log has 1 line
`dashboard_names_error`.

**EWS (owner answer, 2027-01-01: "Add the EWS row").** The form of a drive stores an EWS candidate as
the category UR (code `G`) with the answer "EWS: yes" in `extra_fields`. The job `drive-statistics`
now counts such an application as the category `EWS`, not as UR. The sum stays the same. The
application, the form, the PDF and the rules do not change. There is no migration: the next run of
the job (1 minute) writes the new groups.

**Test cases.**

- TC-R1-162-01, -02 (`apps/api/test/dashboard-names.unit.test.ts`): known and unknown codes; a drive
  with no readable configuration.
- TC-R1-162-03 (`apps/console/test/dashboard-view.test.ts`): the text of a value.
- TC-R1-162-04 (`apps/console/test/dashboard-figures.test.tsx`): the tables show the names.
- TC-R1-162-05, -06 (`apps/api/test/dashboard-routes.test.ts`): the answer of the route with the
  database; an error of the names leaves the codes.
- TC-R1-162-07 (`packages/summary/test/statistics.test.ts`): only UR with the answer yes counts as EWS.
