# R1-165: "Other state" in the district table of the dashboard

This file is written in ASD-STE100 Simplified Technical English.

**Problem (owner question, 2027-01-01).** The table "Applications by district" showed "Not given" for
candidates who gave their district. The district is mandatory for each candidate. A candidate of West
Bengal selects it from the list, and the application has its code. A candidate of another state types
the name, because the list has only the districts of West Bengal. Then the application has no district
code, and the dashboard counts only the codes.

**Change (owner answer, 2027-01-01).** This row now has the label "Other state". Typed names are not
counted one by one, because 1 district can have different spellings. The other tables still show "Not
given" for an empty value. No count, route, job or stored value changes.

**Test cases.**

- TC-R1-165-01 (`apps/console/test/dashboard-view.test.ts`): the label of each kind of value.
- `apps/console/e2e/admin/dashboard.spec.ts`: the row in the table of the page.
