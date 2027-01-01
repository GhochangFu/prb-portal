# R1-168: no notice for a new version of the advertisement

This file is written in ASD-STE100 Simplified Technical English.

**Owner decision (2027-01-01).** The list "Notices" of the home page must not say "A new version of the
advertisement is published". It must say "Applications are open". The link opens the newest version.

**Change.** The notice type `version` and its text are removed. An open drive has the notice "Applications
are open" with the opening date, and "The last date is near" in the last 7 days. A drive that is not open
yet has no notice. The public data keeps `newVersionAt`, and the advertisement page does not change.

**Test cases.** TC-R1-168-01 (new), TC-R1-97-21, TC-R1-97-22 and TC-R1-132-01 (changed).
